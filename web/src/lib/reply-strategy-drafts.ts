import type { BusinessReplySet, BusinessReplyStrategy, ReplyStrategyKey } from '@/types/reply-strategies';

export interface ReplyDraft { subject: string; body: string; zh: string; revision: number }
export type ReplyDrafts = Partial<Record<ReplyStrategyKey, ReplyDraft>>;

export function initialReplyDrafts(result: BusinessReplySet): ReplyDrafts {
  return Object.fromEntries(result.strategies.map(row => [row.key, { subject: row.subject, body: row.bodyText, zh: '', revision: 0 }]));
}

export function editReplyDraft(drafts: ReplyDrafts, key: ReplyStrategyKey, patch: Partial<Pick<ReplyDraft, 'subject' | 'body'>>): ReplyDrafts {
  const old = drafts[key];
  return old ? { ...drafts, [key]: { ...old, ...patch, zh: '', revision: old.revision + 1 } } : drafts;
}

// A late rewrite/translation must not overwrite newer typing or another option.
export function finishReplyTransform(drafts: ReplyDrafts, key: ReplyStrategyKey, revision: number, patch: Partial<Pick<ReplyDraft, 'body' | 'zh'>>): ReplyDrafts {
  const old = drafts[key];
  if (!old || old.revision !== revision) return drafts;
  return { ...drafts, [key]: { ...old, ...patch, revision: old.revision + 1 } };
}

export function replyWasEdited(row: BusinessReplyStrategy, draft?: ReplyDraft): boolean {
  return !!draft && (draft.subject !== row.subject || draft.body !== row.bodyText);
}

export function replyRequestSlot(actorId: string, projectId: string, mailId: string, customerId: string): string {
  return `reply-strategies:v1:${JSON.stringify([actorId, projectId, mailId, customerId])}`;
}

export function assertReplySource(result: BusinessReplySet, mailId: string, customerId: string): void {
  if (result.source.kind !== 'mail' || result.source.id !== mailId || result.source.customerId !== customerId) {
    throw new Error('REPLY_SOURCE_CHANGED');
  }
}

export interface ReplySource {
  status: 'new' | 'pending' | 'running' | 'ready' | 'failed' | 'stale';
  preview?: { fingerprint: string; source: { customerId?: string } };
}
export interface ReplyTransport {
  get<T>(path: string, signal: AbortSignal): Promise<T>;
  post<T>(path: string, data: unknown, signal: AbortSignal): Promise<T>;
}

// Deliberately no retry around a model POST. Unknown outcomes are read by the
// original request key, even after a refresh or a lost connection.
export async function prepareReplyStrategies(input: {
  mailId: string; customerId: string; requestKey: string; signal: AbortSignal;
  transport: ReplyTransport; beforeGenerate: () => void;
}): Promise<BusinessReplySet | null> {
  const { mailId, customerId, signal, transport } = input;
  const path = `/inbox/specifications/mail/${encodeURIComponent(mailId)}`;
  let source = await transport.get<ReplySource>(path, signal);
  signal.throwIfAborted();
  if (['new', 'failed', 'stale'].includes(source.status)) {
    source = await transport.post<ReplySource>(path, {}, signal);
    signal.throwIfAborted();
  }
  if (source.status !== 'ready' || !source.preview) return null;
  if (source.preview.source.customerId !== customerId) throw new Error('REPLY_SOURCE_CHANGED');
  input.beforeGenerate();
  const result = await transport.post<BusinessReplySet>(`/inbox/reply-strategies/mail/${encodeURIComponent(mailId)}`,
    { fingerprint: source.preview.fingerprint, requestKey: input.requestKey }, signal);
  signal.throwIfAborted();
  assertReplySource(result, mailId, customerId);
  return result;
}
