import { Router } from 'express';
import { z } from 'zod';
import { Types } from 'mongoose';
import path from 'node:path';
import fs from 'node:fs/promises';
import env from '../config/env';
import { requireAuth } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { asyncHandler } from '../utils/asyncHandler';
import { sendSuccess, buildPaginated } from '../utils/pagination';
import { ApiError } from '../utils/ApiError';
import { customerRefScope, isAdmin, isReadOnly, projectScope } from '../utils/access';
import { MailMessage, MailSyncState } from '../models/MailMessage';
import { PersonalSentMessage } from '../models/PersonalSentMessage';
import { DevelopmentLetter, Customer } from '../models';
import { Prospect } from '../models/Prospect';
import { getCustomerByIdOrThrow } from '../services/customer.service';
import { getObject } from '../services/storage.service';
import { findThread, mailboxKey, personalMailboxKey, relinkMailCustomers, syncInbox, syncPersonalInbox } from '../services/mail-sync.service';
import { sendLetterSchema } from '../validators/letter.validator';
import { sendLetter } from '../services/letter.service';
import type { AuthUser } from '../types/express';
import { safeMailHtml } from '../services/mail-security';
import { trackingSummary } from '../services/mail-tracking.service';
import { getProjectMailConfig, imapConfigured, smtpConfigured } from '../services/project-mail-config.service';
import { getMailAccount } from '../services/mail-account.service';
import { buildMailCustomerPlan, importMailCustomers } from '../services/mail-customer-import.service';
import { listOutreachFollowUps } from '../services/outreach-followup.service';

import { inboundMailboxScope } from '../services/agent/mail-access';
import { claimPersonalMailCustomer } from '../services/mail-customer-claim.service';
import { translateLetter } from '../services/agent/translation.service';
import { retryConfirmedUndeliveredOutreachLetter } from '../services/outreach-automation.service';
import { generateMailSpecBook, getMailSpecBook, listMailSpecBooks } from '../services/attachment-spec-book.service';
const router = Router();
router.use(requireAuth);
const idSchema = z.string().regex(/^[a-fA-F0-9]{24}$/);
const params = z.object({ id: idSchema });
const listQuery = z.object({
  folder: z.enum(['inbox', 'unknown', 'sent', 'tasks']).default('inbox'),
  page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(25),
});
async function withCustomerNames<T extends { customerId?: unknown; prospectId?: unknown }>(items: T[]) {
  const ids = items.map(i => i.customerId).filter(Boolean);
  const customers = await Customer.find({ _id: { $in: ids } }).select('name');
  const names = new Map(customers.map(c => [String(c._id), c.name]));
  // 未转客户的来信挂在线索上：把线索公司名一并带出去
  const prospectIds = items.map(i => i.prospectId).filter(Boolean);
  const prospects = prospectIds.length
    ? await Prospect.find({ _id: { $in: prospectIds } }).select('company name domain').lean()
    : [];
  const prospectNames = new Map(prospects.map(p => [String(p._id), String((p as { company?: string; name?: string; domain?: string }).company
    || (p as { name?: string }).name || (p as { domain?: string }).domain || '')]));
  return items.map(i => ({
    ...i, html: '', text: '', history: undefined,
    customerName: names.get(String(i.customerId)),
    prospectName: i.prospectId ? prospectNames.get(String(i.prospectId)) : undefined,
  }));
}
async function inbound(id: string, actor: AuthUser, includeAttachmentKeys = false) {
  const query = MailMessage.findOne({ deleted: { $ne: true }, _id: id, ...await inboundMailboxScope(actor) });
  if (includeAttachmentKeys) query.select('+attachments.filename');
  const doc = await query;
  if (!doc) throw ApiError.notFound('邮件不存在或无权访问');
  return doc;
}
async function outgoing(id: string, actor: AuthUser, includeBcc = false) {
  const query = DevelopmentLetter.findOne({ _id: id, ...await customerRefScope(actor) });
  if (includeBcc) query.select('+bcc');
  const doc = await query;
  if (!doc) throw ApiError.notFound('邮件不存在或无权访问');
  return doc;
}

function incomingDto(doc: InstanceType<typeof MailMessage>, actor: AuthUser) {
  const raw = doc.toObject();
  return { ...raw, id: String(doc._id), direction: 'inbound', read: doc.readBy.includes(actor.id),
    readBy: undefined, dedupKey: undefined, html: safeMailHtml(doc.html),
    attachments: doc.attachments.map(a => ({ id: String(a._id), name: a.name, mimeType: a.mimeType, size: a.size, blocked: a.blocked })) };
}
function outgoingDto(doc: InstanceType<typeof DevelopmentLetter>, actor?: AuthUser) {
  return { id: String(doc._id), customerId: doc.customerId, direction: 'outbound',
    subject: doc.subject, from: doc.senderAddress || env.MAIL_FROM, to: [doc.recipientEmail], cc: doc.cc ?? [],
    ...(actor && String(doc.sentBy) === actor.id && doc.bcc?.length ? { bcc: doc.bcc } : {}),
    ...(doc.partialDelivery ? { partialDelivery: { accepted: doc.partialDelivery.accepted, rejected: doc.partialDelivery.rejected } } : {}),
    html: safeMailHtml(doc.content), text: doc.contentText, status: doc.status, sentAt: doc.sentAt || doc.createdAt,
    scheduledAt: doc.scheduledAt, nextAttemptAt: doc.nextAttemptAt, attempts: doc.attempts,
    error: doc.error, needsReview: doc.needsReview, channel: doc.channel, history: doc.history,
    tracking: trackingSummary(doc.tracking),
    messageId: doc.messageId, inReplyTo: doc.inReplyTo, references: doc.references,
    threadId: doc.threadId || String(doc._id), attachments: [], read: true };
}

function archiveDto(doc: InstanceType<typeof PersonalSentMessage>) {
  return {
    id: String(doc._id), direction: 'outbound' as const, customerId: doc.customerId,
    subject: doc.subject, from: doc.from, to: doc.to, cc: doc.cc, bcc: doc.bcc,
    html: doc.html, text: doc.text, status: 'sent', sentAt: doc.sentAt,
    messageId: doc.messageId, threadId: doc.threadId, inReplyTo: doc.inReplyTo, read: true,
    source: 'mailbox',
    attachments: doc.attachments.map(att => ({
      id: String(att._id), name: att.name, mimeType: att.mimeType, size: att.size, blocked: '请在原邮箱中查看附件',
    })),
  };
}

async function sentArchiveScope(actor: AuthUser) {
  const { customerId, ...project } = await customerRefScope(actor);
  return {
    ...project,
    mailboxUserId: new Types.ObjectId(actor.id),
    ...(actor.organizationId ? { organizationId: new Types.ObjectId(actor.organizationId) } : {}),
    ...(customerId ? { $or: [{ customerId }, { customerId: null }] } : {}),
  };
}

// 开发信跟进提醒：到期（含今天到期）仍未回复、该发下一封的客户
router.get('/outreach-followups', asyncHandler(async (req, res) => {
  sendSuccess(res, await listOutreachFollowUps(String(req.user!.projectId), req.user!));
}));
// 从邮件建客户：先看方案（dryRun），确认后一次入库
router.get('/mail-customers/plan', asyncHandler(async (req, res) => {
  if (!isAdmin(req.user!)) throw ApiError.forbidden('只有管理员可以从邮件建客户');
  sendSuccess(res, await buildMailCustomerPlan(String(req.user!.projectId)));
}));
router.post('/mail-customers/import', asyncHandler(async (req, res) => {
  if (!isAdmin(req.user!)) throw ApiError.forbidden('只有管理员可以从邮件建客户');
  sendSuccess(res, await importMailCustomers({ projectId: String(req.user!.projectId), actor: req.user! }));
}));
router.post('/relink', asyncHandler(async (req, res) => {
  if (!isAdmin(req.user!)) throw ApiError.forbidden('只有管理员可以补关联客户');
  sendSuccess(res, await relinkMailCustomers({ projectId: String(req.user!.projectId) }));
}));
router.get('/status', asyncHandler(async (req, res) => {
  const projectId = req.user!.projectId!;
  const [config, account] = await Promise.all([getProjectMailConfig(projectId), getMailAccount(projectId, req.user!.id)]);
  const personal = Boolean(account?.imapEnabled);
  const useLegacyProjectInbox = !personal && isAdmin(req.user);
  const stateKey = personal && account?.imapUsername
    ? personalMailboxKey({ projectId, accountId: account.id, username: account.imapUsername, mailbox: 'INBOX',
        protocol: account.inboxProtocol, host: account.imapHost, port: account.imapPort })
    : useLegacyProjectInbox ? await mailboxKey(projectId) : null;
  const state = stateKey ? await MailSyncState.findById(stateKey).select('lastSyncAt lastError skipped failedUids popFailedCount') : null;
  const enabled = personal ? account?.status === 'active' : useLegacyProjectInbox && config.imap.enabled;
  const configured = personal
    ? Boolean(account?.imapHost && account?.imapUsername && account?.credentialSet)
    : useLegacyProjectInbox && imapConfigured(config);
  sendSuccess(res, { enabled: Boolean(enabled), configured, source: personal || !useLegacyProjectInbox ? 'personal' : 'project',
    protocol: personal ? account?.inboxProtocol || 'imap' : 'imap',
    verificationStatus: personal ? account?.imapVerificationStatus : configured ? 'verified' : 'unverified',
    mailboxAddress: personal ? account?.email : undefined,
    smtpConfigured: personal ? account?.verificationStatus === 'verified' : smtpConfigured(config), channel: config.transport,
    lastSyncAt: state?.lastSyncAt, lastError: state?.lastError || (personal ? account?.lastImapVerificationError : undefined),
    skipped: state?.skipped || 0, failedCount: account?.inboxProtocol === 'pop3' ? state?.popFailedCount || 0 : state?.failedUids.length || 0 });
}));
router.post('/sync', asyncHandler(async (req, res) => {
  const projectId = req.user!.projectId!;
  const account = await getMailAccount(projectId, req.user!.id);
  if (account?.imapEnabled) {
    if (account.status !== 'active' || account.imapVerificationStatus !== 'verified') {
      throw ApiError.conflict('个人收件邮箱尚未验证或已停用');
    }
    void syncPersonalInbox(projectId, req.user!.id);
    return sendSuccess(res, { message: '已请求同步当前个人收件邮箱' }, 202);
  }
  if (!isAdmin(req.user)) throw ApiError.notFound();
  const config = await getProjectMailConfig(projectId);
  void syncInbox(projectId);
  sendSuccess(res, { message: config.imap.enabled ? '已请求当前项目后台同步' : '当前项目 IMAP 未启用，请配置后重启' }, 202);
}));
router.get('/', validate({ query: listQuery }), asyncHandler(async (req, res) => {
  const { folder, page, limit } = req.query as unknown as z.infer<typeof listQuery>;
  const scope = await customerRefScope(req.user);
  if (folder === 'unknown' && !isAdmin(req.user)) throw ApiError.notFound();
  if (folder === 'sent') {
    const filter = { ...scope, status: { $in: ['sent', 'opened', 'failed'] } };
    const archive = await sentArchiveScope(req.user!);
    const [docs, nativeTotal, archiveTotal] = await Promise.all([
      DevelopmentLetter.aggregate([
        { $match: filter },
        { $project: { bcc: 0 } },
        { $set: { mailSortAt: '$createdAt' } },
        { $unionWith: { coll: PersonalSentMessage.collection.name, pipeline: [
          { $match: archive }, { $project: { bcc: 0 } }, { $set: { personalArchive: true, mailSortAt: '$sentAt' } },
        ] } },
        { $sort: { mailSortAt: -1, _id: -1 } },
        { $skip: (page - 1) * limit },
        { $limit: limit },
      ]).allowDiskUse(true),
      DevelopmentLetter.countDocuments(filter), PersonalSentMessage.countDocuments(archive),
    ]);
    const items = docs.map(doc => doc.personalArchive
      ? archiveDto(PersonalSentMessage.hydrate(doc)) : outgoingDto(DevelopmentLetter.hydrate(doc)));
    sendSuccess(res, buildPaginated(await withCustomerNames(items), nativeTotal + archiveTotal, page, limit));
    return;
  }
  if (folder === 'tasks') {
    const filter = { ...scope, status: { $in: ['queued', 'scheduled', 'sending', 'retrying', 'cancelled'] } };
    const [docs, total] = await Promise.all([DevelopmentLetter.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit), DevelopmentLetter.countDocuments(filter)]);
    sendSuccess(res, buildPaginated(await withCustomerNames(docs.map(doc => outgoingDto(doc))), total, page, limit));
  } else {
    // 公司共享邮箱的信不进个人收件箱：每个人只看自己邮箱收到的信。
    // 「未关联邮件」例外——管理员要靠它把陌生来信建客户/线索。
    const filter = { deleted: { $ne: true }, ...(folder === 'inbox' ? { visibility: { $ne: 'project_shared' } } : {}), ...await inboundMailboxScope(req.user!), ...(folder === 'unknown' ? { customerId: null } : {}) };
    const [docs, total] = await Promise.all([MailMessage.find({ ...filter, deleted: { $ne: true } }).sort({ sentAt: -1 }).skip((page - 1) * limit).limit(limit), MailMessage.countDocuments(filter)]);
    sendSuccess(res, buildPaginated(await withCustomerNames(docs.map(d => incomingDto(d, req.user!))), total, page, limit));
  }
}));
router.get('/:id', validate({ params, query: z.object({ direction: z.enum(['inbound', 'outbound']).default('inbound') }) }), asyncHandler(async (req, res) => {
  const isOut = req.query.direction === 'outbound';
  const archiveScope = await sentArchiveScope(req.user!);
  const archived = isOut ? await PersonalSentMessage.findOne({ ...archiveScope, _id: req.params.id }).select('+bcc') : null;
  const doc = archived ?? (isOut ? await outgoing(req.params.id, req.user!, true) : await inbound(req.params.id, req.user!));
  const threadId = doc.threadId || String(doc._id);
  const scope = await customerRefScope(req.user);
  // Filter every thread member again, including customer identity, not only the root.
  const filter = { ...scope, customerId: doc.customerId || null, threadId };
  const inboxScope = await inboundMailboxScope(req.user!);
  const [received, sent, personal] = await Promise.all([
    MailMessage.find({
      ...filter, ...inboxScope, customerId: doc.customerId || null, deleted: { $ne: true },
      ...(!doc.customerId && !isAdmin(req.user) ? { mailboxUserId: req.user!.id } : {}),
    }).sort({ sentAt: 1 }).limit(200),
    DevelopmentLetter.find({ ...filter, status: { $ne: 'draft' } }).select('+bcc').sort({ createdAt: 1 }).limit(200),
    PersonalSentMessage.find({ ...archiveScope, customerId: doc.customerId || null, threadId })
      .select('+bcc').sort({ sentAt: 1 }).limit(200),
  ]);
  const mail = archived ? archiveDto(archived) : isOut
    ? outgoingDto(doc as InstanceType<typeof DevelopmentLetter>, req.user!) : incomingDto(doc as InstanceType<typeof MailMessage>, req.user!);
  const thread = [...received.map(d => incomingDto(d, req.user!)), ...sent.map(d => outgoingDto(d, req.user!)), ...personal.map(archiveDto)];
  if (!thread.some(m => m.id === mail.id)) thread.push(mail);
  thread.sort((a, b) => new Date(a.sentAt).getTime() - new Date(b.sentAt).getTime());
  const customer = doc.customerId ? await getCustomerByIdOrThrow(String(doc.customerId), req.user) : null;
  sendSuccess(res, { mail, thread, customer });
}));
function htmlToReadableParagraphs(html?: string): string {
  if (!html) return '';
  return html
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

router.post('/:id/translate', validate({
  params,
  body: z.object({ direction: z.enum(['inbound', 'outbound']).default('inbound') }).default({ direction: 'inbound' }),
}), asyncHandler(async (req, res) => {
  const dir = req.body.direction as 'inbound' | 'outbound';
  let subject = '';
  let plain = '';
  if (dir === 'outbound') {
    const archived = await PersonalSentMessage.findOne({ ...await sentArchiveScope(req.user!), _id: req.params.id });
    if (archived) {
      subject = archived.subject;
      plain = (archived.text && archived.text.trim()) || htmlToReadableParagraphs(archived.html);
    } else {
      const doc = await outgoing(req.params.id, req.user!);
      subject = doc.subject || '';
      plain = (doc.contentText && doc.contentText.trim()) || htmlToReadableParagraphs(doc.content);
    }
    plain = plain.replace(/\n{3,}/g, '\n\n').trim();
  } else {
    const doc = await inbound(req.params.id, req.user!);
    subject = doc.subject || '';
    plain = ((doc.text && doc.text.trim()) || htmlToReadableParagraphs(doc.html)).replace(/\n{3,}/g, '\n\n').trim();
  }
  if (!plain) {
    sendSuccess(res, { subject: subject || undefined, body: '（该邮件暂无可翻译正文）', paragraphs: [] });
    return;
  }
  const translated = await translateLetter({ subject: subject || undefined, body: plain.slice(0, 10000) });
  sendSuccess(res, translated);
}));

router.get('/:id/spec-books', validate({ params }), asyncHandler(async (req, res) => {
  sendSuccess(res, await listMailSpecBooks(req.params.id, req.user!));
}));

router.post('/:id/spec-books', validate({
  params,
  body: z.object({
    attachmentIds: z.array(idSchema).max(6).optional(),
    forceRegenerate: z.boolean().optional(),
  }).default({}),
}), asyncHandler(async (req, res) => {
  const result = await generateMailSpecBook({
    mailId: req.params.id,
    attachmentIds: req.body.attachmentIds,
    forceRegenerate: req.body.forceRegenerate,
  }, req.user!);
  sendSuccess(res, result, 201);
}));

router.get('/:id/spec-books/:specId', validate({
  params: z.object({ id: idSchema, specId: idSchema }),
}), asyncHandler(async (req, res) => {
  const doc = await getMailSpecBook(req.params.id, req.params.specId, req.user!);
  if (req.query.download === '1') {
    const safeName = `${(doc.titleZh || '包装设计明细-中英对照').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80)}.html`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}`);
    res.send(doc.html ?? '');
    return;
  }
  sendSuccess(res, doc);
}));

router.post('/:id/read', validate({ params, body: z.object({ read: z.boolean() }) }), asyncHandler(async (req, res) => {
  const change = req.body.read ? { $addToSet: { readBy: req.user!.id } } : { $pull: { readBy: req.user!.id } };
  const result = await MailMessage.updateOne({
    _id: req.params.id, deleted: { $ne: true }, ...await inboundMailboxScope(req.user!),
  }, change);
  if (!result.matchedCount) throw ApiError.notFound('邮件不存在或无权访问');
  sendSuccess(res, { read: req.body.read });
}));
router.post('/:id/link', validate({ params, body: z.object({ customerId: idSchema }) }), asyncHandler(async (req, res) => {
  const doc = await inbound(req.params.id, req.user!);
  if (isReadOnly(req.user) || (!isAdmin(req.user) && String(doc.mailboxUserId ?? '') !== req.user!.id)) throw ApiError.notFound();
  const customer = await getCustomerByIdOrThrow(req.body.customerId, req.user);
  // Personal inbox mail belongs to its mailbox owner even when still unknown.
  // Linking it to another person's customer would expose private mail through customer scope.
  if (doc.mailboxUserId && String(doc.mailboxUserId) !== String(customer.ownerId)) throw ApiError.notFound('邮件不存在或无权访问');
  if (doc.customerId) throw ApiError.conflict('邮件已关联客户');
  const threadId = await findThread(customer._id, doc.subject, [...doc.references, doc.inReplyTo || ''], doc.from,
    req.user!.projectId, doc.mailAccountId ? String(doc.mailAccountId) : undefined);
  const result = await MailMessage.updateOne({
    _id: doc._id, customerId: null, deleted: { $ne: true }, ...projectScope(req.user),
    mailboxUserId: doc.mailboxUserId ?? null,
  }, { $set: { customerId: customer._id, threadId } });
  if (!result.modifiedCount) throw ApiError.conflict('邮件已关联客户');
  sendSuccess(res, { id: String(doc._id), customerId: String(customer._id) });
}));
router.post('/:id/claim-customer', validate({ params }), asyncHandler(async (req, res) => {
  sendSuccess(res, await claimPersonalMailCustomer(req.params.id, req.user!), 201);
}));
router.post('/:id/reply', validate({ params, body: sendLetterSchema }), asyncHandler(async (req, res) => {
  const doc = await inbound(req.params.id, req.user!);
  if (!doc.customerId) throw ApiError.badRequest('请先关联客户再回复');
  if (doc.mailboxUserId && String(doc.mailboxUserId) !== req.user!.id) {
    throw ApiError.conflict('该邮件属于其他业务员的个人邮箱，请由邮箱所属业务员回复');
  }
  const result = await sendLetter({ ...req.body, customerId: String(doc.customerId), replyToId: String(doc._id), saveAsDraft: false }, req.user);
  sendSuccess(res, result, 201);
}));
router.post('/:id/cancel', validate({ params }), asyncHandler(async (req, res) => {
  await outgoing(req.params.id, req.user!);
  const doc = await DevelopmentLetter.findOneAndUpdate({ _id: req.params.id, ...await customerRefScope(req.user), status: { $in: ['scheduled', 'queued', 'retrying'] } }, {
    $set: { status: 'cancelled', cancelOrigin: 'manual', error: '已手动取消，未发送' },
    $push: { history: { at: new Date(), status: 'cancelled', error: '已手动取消，未发送' } },
  }, { new: true });
  if (!doc) throw ApiError.conflict('任务已开始发送或已结束，无法取消');
  sendSuccess(res, outgoingDto(doc));
}));
router.post('/:id/resolve', validate({ params, body: z.object({ outcome: z.enum(['sent', 'not_sent']) }) }), asyncHandler(async (req, res) => {
  if (!isAdmin(req.user)) throw ApiError.notFound();
  const status = req.body.outcome === 'sent' ? 'sent' : 'failed';
  const pending = await DevelopmentLetter.findOne({ _id: req.params.id, ...projectScope(req.user), status: 'failed', needsReview: true }).select('tracking.prepared');
  const doc = await DevelopmentLetter.findOneAndUpdate({ _id: req.params.id, ...projectScope(req.user), status: 'failed', needsReview: true }, {
    $set: { needsReview: false, status, effectsPending: status === 'sent',
      'tracking.enabled': Boolean(status === 'sent' && pending?.tracking?.prepared),
      ...(status === 'sent' ? { sentAt: new Date() } : {}), error: status === 'sent' ? '' : '管理员已核实未投递，可重新发送' },
    $push: { history: { at: new Date(), status, error: `管理员核实：${req.body.outcome}` } },
  }, { new: true });
  if (!doc) throw ApiError.conflict('任务不处于待核实状态');
  // A confirmed "未发出" development letter must not leave the automated follow-up stuck on a
  // failed row: hand it back to the normal safe flow (resend verified content or prepare a fresh draft).
  const autoFollowUp = status === 'failed'
    ? await retryConfirmedUndeliveredOutreachLetter(String(doc._id)).catch(() => ({ recovered: false, resumed: false }))
    : undefined;
  sendSuccess(res, { ...outgoingDto(doc), ...(autoFollowUp ? { autoFollowUp } : {}) });
}));
router.get('/:id/attachments/:attachmentId', validate({ params: params.extend({ attachmentId: idSchema }) }), asyncHandler(async (req, res) => {
  const doc = await inbound(req.params.id, req.user!, true);
  const att = doc?.attachments.id(new Types.ObjectId(req.params.attachmentId));
  if (!att?.filename || att.blocked || path.basename(att.filename) !== att.filename) throw ApiError.notFound('附件不存在或被安全策略拦截');
  let buffer: Buffer;
  try {
    buffer = await getObject(`mail/${String(doc.projectId)}/${att.filename}`);
  } catch {
    // V2.5 以前附件位于 mail 根目录；只对已通过项目权限校验的记录回退读取。
    try { buffer = await fs.readFile(path.join(env.UPLOAD_DIR, 'mail', att.filename)); } catch { throw ApiError.notFound('附件文件不存在'); }
  }
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="attachment"; filename*=UTF-8''${encodeURIComponent(att.name || 'attachment')}`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(buffer);
}));

export default router;
