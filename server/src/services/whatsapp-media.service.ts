import { createHash, randomUUID } from 'node:crypto';
import env from '../config/env';
import { ChannelConfig, ChannelMessage, Project, type ChannelMessageDocument } from '../models';
import { runWithTenant } from '../models/tenant-context';
import { decryptChannelCredential } from './credential-crypto';
import { putObject } from './storage.service';

// Only Meta's authenticated Graph API and its attachment origin receive the configured bearer.
const graph = 'https://graph.facebook.com/v21.0';
const mediaOrigin = 'https://lookaside.fbsbx.com';
const maxAttempts = 5;
export const whatsAppMediaTransport = { request: fetch };

export function whatsAppObjectKey(project: string, message: string, sha256: string): string {
  return `channel-media/${project}/${message}/${sha256}`;
}

function digest(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (/^[a-f0-9]{64}$/i.test(value)) return value.toLowerCase();
  if (/^[a-z0-9+/]{43}=$/i.test(value)) return Buffer.from(value, 'base64').toString('hex');
}

async function boundedBytes(response: Response, limit: number): Promise<Buffer> {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw new Error('MEDIA_UNAVAILABLE');
  }
  const reader = response.body.getReader();
  try {
    const parts: Buffer[] = [];
    let size = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) return Buffer.concat(parts, size);
      size += part.value.byteLength;
      if (size > limit) { await reader.cancel(); throw new Error('MEDIA_REJECTED'); }
      parts.push(Buffer.from(part.value));
    }
  } finally { reader.releaseLock(); }
}

function supportedMime(bytes: Buffer, mime: string): boolean {
  switch (mime) {
    case 'application/pdf': return bytes.subarray(0, 5).toString() === '%PDF-';
    case 'image/jpeg': return bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
    case 'image/png': return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    case 'image/webp': return bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP';
    case 'audio/ogg': return bytes.subarray(0, 4).toString() === 'OggS';
    case 'audio/mpeg': return bytes.subarray(0, 3).toString() === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0);
    default: return false;
  }
}

async function retrieveMedia(job: ChannelMessageDocument) {
  const media = job.media!;
  const cfg = await ChannelConfig.findOne({ projectId: job.projectId, whatsappEnabled: true, phoneNumberId: media.phoneNumberId });
  if (!cfg?.accessTokenEncrypted || !/^\d{4,32}$/.test(media.id)) throw new Error('MEDIA_UNAVAILABLE');
  const token = decryptChannelCredential(cfg.accessTokenEncrypted);
  const meta = new URL(`${graph}/${media.id}`);
  meta.searchParams.set('phone_number_id', media.phoneNumberId);
  const request = (url: URL) => whatsAppMediaTransport.request(url, { redirect: 'error',
    headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12000) });
  const details = JSON.parse((await boundedBytes(await request(meta), 8192)).toString()) as {
    url?: string; file_size?: number; mime_type?: string; sha256?: string;
  };
  const expected = digest(details.sha256);
  const fromWebhook = digest(media.sha256);
  const mime = details.mime_type?.split(';')[0].trim().toLowerCase();
  const size = Number(details.file_size);
  if (!details.url || !expected || (media.sha256 && fromWebhook !== expected) || !mime
    || !Number.isSafeInteger(size) || size <= 0 || size > env.MAX_ATTACHMENT_SIZE) throw new Error('MEDIA_REJECTED');
  const target = new URL(details.url);
  if (target.origin !== mediaOrigin || target.username || target.password || target.hash) throw new Error('MEDIA_REJECTED');
  const bytes = await boundedBytes(await request(target), size);
  if (bytes.length !== size || createHash('sha256').update(bytes).digest('hex') !== expected || !supportedMime(bytes, mime)) {
    throw new Error('MEDIA_REJECTED');
  }
  return { bytes, mime, sha256: expected };
}

export async function tickWhatsAppMedia(): Promise<void> {
  const now = new Date();
  const due = { channel: 'whatsapp', 'media.nextAttemptAt': { $lte: now }, $or: [
    { 'media.status': 'pending' }, { 'media.status': 'running', 'media.leaseUntil': { $lte: now } },
  ] };
  const candidate = await runWithTenant({ bypass: true, source: 'whatsapp-media-scheduler' }, () =>
    ChannelMessage.findOne(due).select('_id projectId').sort({ 'media.nextAttemptAt': 1 }).lean());
  if (!candidate) return;
  const project = await runWithTenant({ bypass: true, source: 'whatsapp-media-scheduler' }, () =>
    Project.findById(candidate.projectId).select('organizationId status').lean());
  if (!project?.organizationId || project.status !== 'active') {
    await runWithTenant({ bypass: true, source: 'whatsapp-media-scheduler' }, () => ChannelMessage.updateOne(
      { ...due, _id: candidate._id, projectId: candidate.projectId },
      { $set: { 'media.status': 'failed' }, $unset: { 'media.nextAttemptAt': 1, 'media.lease': 1, 'media.leaseUntil': 1 } },
    ));
    return;
  }
  return runWithTenant({ organizationId: String(project.organizationId), source: 'whatsapp-media-worker' }, async () => {
    const lease = randomUUID();
    const scope = { _id: candidate._id, projectId: candidate.projectId };
    const job = await ChannelMessage.findOneAndUpdate({ ...scope, ...due }, {
      $set: { 'media.status': 'running', 'media.lease': lease, 'media.leaseUntil': new Date(Date.now() + 60000) },
      $inc: { 'media.attempts': 1 },
    }, { new: true });
    if (!job?.media) return;
    const fence = () => ({ ...scope, 'media.status': 'running', 'media.lease': lease, 'media.leaseUntil': { $gt: new Date() } });
    const clear = { 'media.lease': 1, 'media.leaseUntil': 1 };
    try {
      if (job.media.attempts > maxAttempts) throw new Error('MEDIA_REJECTED');
      const { bytes, mime, sha256 } = await retrieveMedia(job);
      if (!await ChannelMessage.exists(fence())) return;
      await putObject(whatsAppObjectKey(String(job.projectId), job.id, sha256), bytes, mime);
      await ChannelMessage.updateOne(fence(), {
        $set: { 'media.status': 'stored', 'media.mimeType': mime, 'media.size': bytes.length, 'media.sha256': sha256 },
        $unset: { ...clear, 'media.nextAttemptAt': 1 },
      });
    } catch (error) {
      const retry = (error as Error).message !== 'MEDIA_REJECTED' && job.media.attempts < maxAttempts;
      await ChannelMessage.updateOne(fence(), {
        $set: { 'media.status': retry ? 'pending' : 'failed', ...(retry ? {
          'media.nextAttemptAt': new Date(Date.now() + 2000 * 2 ** job.media.attempts),
        } : {}) },
        $unset: { ...clear, ...(!retry ? { 'media.nextAttemptAt': 1 } : {}) },
      });
    }
  });
}

let running = false;
export async function runWhatsAppMedia(): Promise<void> {
  if (running) return;
  running = true;
  try { await tickWhatsAppMedia(); } finally { running = false; }
}
