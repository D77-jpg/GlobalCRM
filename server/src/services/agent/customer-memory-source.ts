import { createHash } from 'node:crypto';
import { Types, type ClientSession } from 'mongoose';
import { ChannelMessage, CustomerWorkbenchItem, FollowUp } from '../../models';
import { MailMessage } from '../../models/MailMessage';
import type { AuthUser } from '../../types/express';
import { requireProjectId } from '../../utils/access';
import { ApiError } from '../../utils/ApiError';
import { getCustomerByIdOrThrow } from '../customer.service';
import { getConversationOrThrow } from '../channels.service';
import { privateMailScope } from './mail-access';
import type { MemorySourceKind } from './customer-memory-types';

export interface CustomerMemorySource { kind: MemorySourceKind; id: string; title: string; text: string; fingerprint: string; updatedAt: Date;
  reviewAccess: 'customer_scope' | 'private_source_owner';
  context: { attribution: 'verified_internal_note' | 'inbound_message' | 'internal_followup_record'; method?: string; result?: string; at?: string } }
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Source access is shared by extraction, proposal, approval and every later
 * read. A project manager never acquires an employee's private mailbox here. */
export async function readCustomerMemorySource(customerId: string, kind: MemorySourceKind, id: string,
  actor: AuthUser, session?: ClientSession): Promise<CustomerMemorySource> {
  const customer = await getCustomerByIdOrThrow(customerId, actor);
  if (customer.archivedAt) throw ApiError.conflict('请先恢复已归档客户');
  if (!actor.organizationId) throw ApiError.notFound();
  const scope = { organizationId: new Types.ObjectId(actor.organizationId), projectId: requireProjectId(actor), customerId: customer._id, _id: id };
  if (kind === 'workbench') {
    const item = await CustomerWorkbenchItem.findOne({ ...scope, status: 'resolved' }).session(session ?? null).lean();
    if (!item?.resultNote) throw ApiError.notFound('已核对来源不存在或无权访问');
    // Preserve fingerprints of previously approved workbench memories.
    return { kind, id: String(item._id), title: item.title, text: item.resultNote, updatedAt: item.updatedAt, reviewAccess: 'customer_scope', context: { attribution: 'verified_internal_note' },
      fingerprint: hash([item.updatedAt, item.status, item.resultNote, item.title]) };
  }
  if (kind === 'mail') {
    const mail = await MailMessage.findOne({ ...scope, deleted: { $ne: true }, ...privateMailScope(actor) }).session(session ?? null).lean();
    if (!mail?.text?.trim()) throw ApiError.notFound('可核对的来信原文不存在或无权访问');
    return { kind, id: String(mail._id), title: mail.subject || '来信', text: mail.text, updatedAt: mail.updatedAt,
      reviewAccess: mail.visibility === 'project_shared' ? 'customer_scope' : 'private_source_owner',
      context: { attribution: 'inbound_message', method: 'email', at: mail.sentAt.toISOString() },
      fingerprint: hash([kind, mail._id, mail.customerId, mail.updatedAt, mail.sentAt, mail.from, mail.subject, mail.text, mail.visibility, mail.mailboxUserId]) };
  }
  if (kind === 'channel') {
    const message = await ChannelMessage.findOne({ ...scope, direction: 'inbound', deliveryStatus: { $in: ['received', 'logged_manual'] } }).session(session ?? null).lean();
    if (!message?.text?.trim()) throw ApiError.notFound('渠道来信不存在或无权访问');
    const conversation = await getConversationOrThrow(String(message.conversationId), actor);
    if (conversation.status === 'archived' || String(conversation.customerId) !== customerId.toLowerCase()) throw ApiError.notFound();
    const original = message.sourceMailId ? await readCustomerMemorySource(customerId, 'mail', String(message.sourceMailId), actor, session) : undefined;
    return { kind, id: String(message._id), title: conversation.contactName, text: message.text, updatedAt: message.updatedAt,
      reviewAccess: original?.reviewAccess ?? 'customer_scope',
      context: { attribution: 'inbound_message', method: message.channel, at: message.sentAt.toISOString() },
      fingerprint: hash([kind, message._id, message.customerId, message.updatedAt, message.text, message.sentAt,
        conversation._id, conversation.customerId, conversation.ownerId, conversation.status, message.sourceMailId, message.channel, original?.fingerprint]) };
  }
  const followup = await FollowUp.findOne(scope).select('+channelMessageId').session(session ?? null).lean();
  if (!followup) throw ApiError.notFound('跟进记录不存在或无权访问');
  const original = followup.channelMessageId ? await readCustomerMemorySource(customerId, 'channel', String(followup.channelMessageId), actor, session) : undefined;
  return { kind, id: String(followup._id), title: '跟进记录', text: followup.content, updatedAt: followup.updatedAt,
    reviewAccess: original?.reviewAccess ?? 'customer_scope',
    context: { attribution: 'internal_followup_record', method: followup.method, result: followup.result, at: followup.followUpAt.toISOString() },
    fingerprint: hash([kind, followup._id, followup.customerId, followup.updatedAt, followup.content, followup.followUpAt, followup.result, followup.method, followup.channelMessageId, original?.fingerprint]) };
}
