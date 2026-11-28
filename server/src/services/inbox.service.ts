import { Types, type PipelineStage } from 'mongoose';
import { DevelopmentLetter, IntegrationInquiry } from '../models';
import { MailMessage } from '../models/MailMessage';
import { PersonalSentMessage } from '../models/PersonalSentMessage';
import { ChannelConversation } from '../models/ChannelConversation';
import { ChannelMessage } from '../models/ChannelMessage';
import type { AuthUser } from '../types/express';
import { ApiError } from '../utils/ApiError';
import { customerRefScope, isProjectManager, requireProjectId } from '../utils/access';
import { escapeRegExp } from '../utils/text';
import { inboundMailboxScope } from './agent/mail-access';
import { channelConversationScope } from './channels.service';
import { inquiryPayload } from './integration-inquiry.service';

export const INBOX_FILTERS = ['all', 'reply', 'unlinked', 'mail', 'channels', 'inquiries', 'drafts'] as const;
type Filter = typeof INBOX_FILTERS[number];
type Source = 'mail' | 'channels' | 'inquiries' | 'drafts';
type InboxEntry = {
  id: string; source: Source; at: string; title: string; summary: string;
  customerId?: string; status?: string; unread?: boolean; href: string;
};
type FeedCursor = Pick<InboxEntry, 'id' | 'source' | 'at'>;
type ScopedFeed = {
  actor: AuthUser;
  scope: { projectId: Types.ObjectId; organizationId: Types.ObjectId };
  filter: Filter;
  search?: string;
  cursor?: FeedCursor;
  limit: number;
};

function decodeCursor(value?: string): FeedCursor | undefined {
  if (!value) return undefined;
  try {
    const data = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as FeedCursor;
    if (!['mail', 'channels', 'inquiries', 'drafts'].includes(data.source) || !Types.ObjectId.isValid(data.id) ||
        !Number.isFinite(Date.parse(data.at))) throw new Error('invalid cursor');
    return data;
  } catch { throw ApiError.badRequest('收件箱游标无效'); }
}

function olderThan(timeField: string, source: Source, cursor?: FeedCursor) {
  if (!cursor) return {};
  const at = new Date(cursor.at);
  if (source === cursor.source) return { $or: [
    { [timeField]: { $lt: at } }, { [timeField]: at, _id: { $lt: new Types.ObjectId(cursor.id) } },
  ] };
  return { [timeField]: source < cursor.source ? { $lte: at } : { $lt: at } };
}

function noSentReply(scope: ScopedFeed['scope'], localField: string, foreignField: 'replyToMailId' | 'requestKey'): PipelineStage[] {
  return [
    { $lookup: {
      from: DevelopmentLetter.collection.name, localField, foreignField, as: 'sentReply',
      pipeline: [{ $match: { ...scope, status: { $in: ['sent', 'opened'] } } }, { $limit: 1 }, { $project: { _id: 1 } }],
    } },
    { $match: { sentReply: { $size: 0 } } },
  ];
}

function noPersonalSentReply(scope: ScopedFeed['scope'], actorId: string): PipelineStage[] {
  return [
    { $lookup: {
      from: PersonalSentMessage.collection.name, localField: 'messageId', foreignField: 'inReplyTo', as: 'personalSentReply',
      let: { account: '$mailAccountId', message: '$messageId', received: '$sentAt', sender: '$from' },
      pipeline: [
        { $match: { ...scope, mailboxUserId: new Types.ObjectId(actorId), $expr: { $and: [
          { $ne: [{ $ifNull: ['$$message', ''] }, ''] },
          { $eq: ['$mailAccountId', '$$account'] },
          { $gte: ['$sentAt', '$$received'] },
          { $in: ['$$sender', { $ifNull: ['$to', []] }] },
        ] } } },
        { $limit: 1 }, { $project: { _id: 1 } },
      ],
    } },
    { $match: { personalSentReply: { $size: 0 } } },
  ];
}

function searchText(fields: string[], search?: string) {
  if (!search) return {};
  const literal = new RegExp(escapeRegExp(search), 'i');
  return { $or: fields.map(field => ({ [field]: literal })) };
}

async function mailEntries(feed: ScopedFeed): Promise<InboxEntry[]> {
  const { actor, scope, filter, search, cursor, limit } = feed;
  const rows = await MailMessage.aggregate<{
    _id: Types.ObjectId; sentAt: Date; subject: string; fromName?: string; from: string; customerId?: Types.ObjectId; readBy: string[];
  }>([
    { $match: { $and: [
      scope, await inboundMailboxScope(actor), olderThan('sentAt', 'mail', cursor),
      { deleted: { $ne: true }, ...(filter === 'unlinked' ? { customerId: null } : {}) },
      searchText(['subject', 'text', 'from', 'fromName'], search),
    ] } },
    { $sort: { sentAt: -1, _id: -1 } },
    ...(filter === 'reply' ? [...noSentReply(scope, '_id', 'replyToMailId'), ...noPersonalSentReply(scope, actor.id)] : []),
    { $limit: limit },
    { $project: { sentAt: 1, subject: 1, fromName: 1, from: 1, customerId: 1, readBy: 1 } },
  ]);
  return rows.map(row => ({
    id: String(row._id), source: 'mail', at: row.sentAt.toISOString(), title: row.subject,
    summary: row.fromName || row.from, customerId: row.customerId ? String(row.customerId) : undefined,
    unread: !(row.readBy ?? []).includes(actor.id), href: '/mail?folder=' + (row.customerId ? 'inbox' : 'unknown') + '&direction=inbound&id=' + row._id,
  }));
}

async function channelEntries(feed: ScopedFeed): Promise<InboxEntry[]> {
  const { actor, scope, filter, search, cursor, limit } = feed;
  const managed = isProjectManager(actor);
  const owner = new Types.ObjectId(actor.id);
  const searchStages: PipelineStage[] = search ? [
    ...(!managed ? [{ $match: { ownerId: owner } }] : []),
    { $lookup: {
      from: ChannelMessage.collection.name, localField: '_id', foreignField: 'conversationId', as: 'matchingMessage',
      pipeline: [{ $match: { ...scope, ...searchText(['text'], search) } }, { $limit: 1 }, { $project: { _id: 1 } }],
    } },
    { $match: { $or: [
      ...(searchText(['contactName', 'contactCompany', 'lastMessagePreview'], search).$or ?? []),
      { 'matchingMessage.0': { $exists: true } },
    ] } },
  ] : [];
  const rows = await ChannelConversation.aggregate<{
    _id: Types.ObjectId; customerId?: Types.ObjectId; ownerId?: Types.ObjectId;
    lastMessageAt: Date; contactName?: string; contactCompany?: string; channel: string; unreadCount: number;
  }>([
    { $match: { $and: [
      scope, await channelConversationScope(actor), olderThan('lastMessageAt', 'channels', cursor),
      { status: { $ne: 'archived' }, lastMessageAt: { $type: 'date' } },
      ...(filter === 'reply' ? [{ lastMessageDirection: 'inbound' }] : []),
      ...(filter === 'unlinked' ? [{ customerId: null }] : []),
    ] } },
    { $sort: { lastMessageAt: -1, _id: -1 } },
    ...searchStages,
    { $limit: limit },
    { $project: { lastMessageAt: 1, ownerId: 1, contactName: 1, contactCompany: 1, channel: 1, unreadCount: 1, customerId: 1 } },
  ]);
  return rows.map(row => {
    const canReadContact = managed || String(row.ownerId ?? '') === actor.id;
    return {
      id: String(row._id), source: 'channels', at: row.lastMessageAt.toISOString(),
      title: canReadContact ? row.contactCompany || row.contactName || '' : '', summary: row.channel,
      customerId: canReadContact && row.customerId ? String(row.customerId) : undefined,
      unread: row.unreadCount > 0, href: '/channels?conversation=' + row._id,
    };
  });
}

async function inquiryEntries(feed: ScopedFeed, accountScope: Record<string, unknown>): Promise<InboxEntry[]> {
  const { actor, scope, filter, search, cursor, limit } = feed;
  const pipeline: PipelineStage[] = [
    { $match: { $and: [accountScope, scope, olderThan('submittedAt', 'inquiries', cursor), { submittedAt: { $type: 'date' } }] } },
    { $sort: { submittedAt: -1, _id: -1 } },
    ...(filter === 'reply' ? [
      { $set: { replyKey: { $concat: ['globalsite_inquiry_', { $toString: '$_id' }] } } } as PipelineStage.Set,
      ...noSentReply(scope, 'replyKey', 'requestKey'),
    ] : []),
    ...(!search ? [{ $limit: limit }] : []),
    { $project: { siteName: 1, submittedAt: 1, customerId: 1, organizationId: 1, readBy: 1, ...(search ? { secret: 1 } : {}) } },
  ];
  const output: InboxEntry[] = [];
  const needle = search?.toLowerCase();
  for await (const row of IntegrationInquiry.aggregate(pipeline).cursor({ batchSize: 100 })) {
    if (needle && !row.siteName?.toLowerCase().includes(needle)) {
      const body = inquiryPayload(row);
      if (![body.message, body.contact.name, body.contact.company, body.contact.email, ...body.products.map(item => item.name)]
        .some(value => value?.toLowerCase().includes(needle))) continue;
    }
    output.push({
      id: String(row._id), source: 'inquiries', at: row.submittedAt.toISOString(),
      title: row.siteName || '', summary: '', customerId: String(row.customerId),
      unread: !(row.readBy ?? []).map(String).includes(actor.id), href: '/inbox?inquiry=' + row._id + '&customer=' + row.customerId,
    });
    if (output.length === limit) break;
  }
  return output;
}

async function draftEntries(feed: ScopedFeed, accountScope: Record<string, unknown>): Promise<InboxEntry[]> {
  const { actor, scope, search, cursor, limit } = feed;
  const rows = await DevelopmentLetter.find({ $and: [
    scope, accountScope, olderThan('updatedAt', 'drafts', cursor), searchText(['subject', 'contentText'], search),
    { status: { $in: ['draft', 'scheduled', 'queued', 'retrying'] }, $or: [{ sentBy: actor.id }, { mailAccountId: null }] },
  ] }).sort({ updatedAt: -1, _id: -1 }).limit(limit).select('customerId subject status updatedAt scheduledAt').lean();
  return rows.map(row => ({
    id: String(row._id), source: 'drafts', at: row.updatedAt.toISOString(), title: row.subject,
    summary: '', status: row.status, customerId: String(row.customerId),
    href: row.status === 'draft' ? '/customers/' + row.customerId + '?knowledgeDraft=' + row._id : '/mail?folder=tasks&direction=outbound&id=' + row._id,
  }));
}

export async function listInbox(actor: AuthUser, query: { filter: Filter; search?: string; cursor?: string; limit: number }) {
  if (!actor.organizationId || !Types.ObjectId.isValid(actor.organizationId)) throw ApiError.forbidden();
  const feed: ScopedFeed = {
    actor, scope: { projectId: requireProjectId(actor), organizationId: new Types.ObjectId(actor.organizationId) },
    filter: query.filter, search: query.search, cursor: decodeCursor(query.cursor), limit: query.limit + 1,
  };
  const mode = query.filter;
  const sources = new Set<Source>(mode === 'all' ? ['mail', 'channels', 'inquiries', 'drafts']
    : mode === 'reply' ? ['mail', 'channels', 'inquiries'] : mode === 'unlinked' ? ['mail', 'channels'] : [mode]);
  const accountScope = sources.has('inquiries') || sources.has('drafts') ? await customerRefScope(actor) : {};
  const results = await Promise.all([
    sources.has('mail') ? mailEntries(feed) : [],
    sources.has('channels') ? channelEntries(feed) : [],
    sources.has('inquiries') ? inquiryEntries(feed, accountScope) : [],
    sources.has('drafts') ? draftEntries(feed, accountScope) : [],
  ]);
  const sorted = results.flat().sort((a, b) => b.at.localeCompare(a.at) || b.source.localeCompare(a.source) || b.id.localeCompare(a.id));
  const items = sorted.slice(0, query.limit);
  const last = items.at(-1);
  return {
    items, nextCursor: last && sorted.length > items.length
      ? Buffer.from(JSON.stringify({ id: last.id, at: last.at, source: last.source })).toString('base64url') : null,
  };
}
