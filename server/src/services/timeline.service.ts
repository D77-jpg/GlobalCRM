/**
 * 客户活动时间线业务逻辑
 * ------------------------------------------------------------------
 * 时间线把「一个客户身上发生过的重要事情」按时间倒序聚合成一条流：
 *   客户创建 → 发送开发信 → 状态变化 → 跟进 → 修改下一次跟进时间 → 再次发送 …
 *
 * 数据来源分两类：
 *   1) 可从既有集合派生：Customer.createdAt、DevelopmentLetter、FollowUp —— 直接读取，不重复落库；
 *   2) 无法事后还原的字段改动：状态变化、下一次跟进时间变化 —— 由 recordCustomerChanges 增量写入 CustomerEvent。
 *
 * 目标是让销售打开客户详情就能快速判断：
 *   之前发生过什么 / 最近一次联系是什么时候（lastContactAt）/ 下一步要做什么（nextFollowUpAt + 状态）。
 */
import path from 'node:path';
import fs from 'node:fs/promises';
import env from '../config/env';
import { getObject } from './storage.service';
import {privateMailScope} from './agent/mail-access';
import { Types } from 'mongoose';
import { ChannelConversation, ChannelMessage, Customer, CustomerEvent, DevelopmentLetter, FollowUp, Quotation, type OmnichannelType } from '../models';
import type {
  CustomerEventType,
  CustomerStatus,
  FollowUpMethod,
  FollowUpResult,
  LetterStatus,
  MailChannel,
  QuotationCurrency,
  QuotationStatus,
} from '../constants';
import { ApiError } from '../utils/ApiError';
import { projectScope, customerScope, isProjectManager, salesCustomerScope } from '../utils/access';
import { createLogger } from '../config/logger';
import { channelFollowUpContent } from '../utils/channel-followup';
import type { AuthUser } from '../types/express';

import { MailMessage } from '../models/MailMessage';
const logger = createLogger('timeline-service');

/** 时间线事件类型（含从其它集合派生的 created / letter / followup / quotation） */
export type TimelineEventType = 'created' | 'letter' | 'mail_received' | 'mail_opened' | 'mail_clicked' | 'followup' | 'quotation' | 'status_changed' | 'followup_scheduled' | 'owner_changed' | 'channel_message';

export interface TimelineEvent {
  /** 前端渲染用的稳定 key */
  id: string;
  type: TimelineEventType;
  /** 事件发生时间（排序依据） */
  at: Date;
  /** type=letter 时的开发信摘要 */
  letter?: { id: string; subject: string; status: LetterStatus; channel: MailChannel };
  mail?: { id: string; subject: string; from: string; attachmentCount?: number };
  channelMessage?: { conversationId: string; channel: OmnichannelType; direction: 'inbound' | 'outbound'; text: string; attachmentCount: number };
  interaction?: { letterId: string; subject: string; count: number; lastAt?: Date; url?: string };
  /** type=followup 时的跟进记录摘要 */
  followUp?: {
    id: string;
    method: FollowUpMethod;
    result: FollowUpResult;
    content: string;
    nextFollowUpAt?: Date | null;
  };
  /** type=quotation 时的报价单摘要 */
  quotation?: {
    id: string;
    quotationNo: string;
    title: string;
    status: QuotationStatus;
    totalAmount: number;
    currency: QuotationCurrency;
  };
  /** type=status_changed 时的状态变化 */
  statusChange?: {
    from?: CustomerStatus;
    to?: CustomerStatus;
    /** 客户回复导致本次状态变化时，关联到具体来信及对应开发信阶段 */
    replyMail?: {
      id: string;
      subject: string;
      from: string;
      sentAt: Date;
      sourceLabel: string;
      attachmentCount?: number;
    };
  };
  /** type=followup_scheduled 时变更后的下一次跟进时间（null 表示被清除） */
  nextFollowUpAt?: Date | null;
  /** type=owner_changed 时的负责人转交摘要 */
  ownerChange?: {
    fromOwnerId?: string;
    fromOwnerName?: string;
    toOwnerId?: string;
    toOwnerName?: string;
    note?: string;
  };
}

export interface CustomerTimeline {
  items: TimelineEvent[];
  /** 最近一次「联系」：已发送的开发信 或 跟进记录 里最新的时间 */
  lastContactAt: Date | null;
}

/* ---------------- lean() 结果的最小结构（避免 mongoose 泛型在字段访问上报错） ---------------- */
interface LetterRow {
  _id: Types.ObjectId;
  subject: string;
  status: LetterStatus;
  channel: MailChannel;
  sentAt?: Date | null;
  createdAt: Date;
  threadId?: string;
  messageId?: string;
  outreachStep?: number;
  tracking?: {
    openedAt?: Date | null;
    openCount?: number;
    lastOpenedAt?: Date | null;
    clickedAt?: Date | null;
    clickCount?: number;
    lastClickedAt?: Date | null;
    links?: { originalUrl: string; clickCount?: number }[];
  };
}
interface FollowUpRow {
  _id: Types.ObjectId;
  method: FollowUpMethod;
  result: FollowUpResult;
  content: string;
  followUpAt: Date;
  nextFollowUpAt?: Date | null;
  channelMessageId?: Types.ObjectId;
  createdBy?: Types.ObjectId;
}
interface ReceivedMailRow {
  _id: Types.ObjectId;
  subject: string;
  from: string;
  sentAt: Date;
  threadId?: string;
  inReplyTo?: string;
  messageId?: string;
  attachments?: { _id?: Types.ObjectId; blocked?: string }[];
}
interface EventRow {
  _id: Types.ObjectId;
  type: CustomerEventType;
  at: Date;
  fromStatus?: CustomerStatus;
  toStatus?: CustomerStatus;
  nextFollowUpAt?: Date | null;
  fromOwnerId?: Types.ObjectId;
  toOwnerId?: Types.ObjectId;
  fromOwnerName?: string;
  toOwnerName?: string;
  note?: string;
}
interface QuotationRow {
  _id: Types.ObjectId;
  quotationNo: string;
  title: string;
  status: QuotationStatus;
  totalAmount: number;
  currency: QuotationCurrency;
  createdAt: Date;
  updatedAt?: Date;
}

interface CustomerChangeSnapshot {
  status?: CustomerStatus;
  nextFollowUpAt?: Date | null;
}

function followUpTimeValue(value?: Date | null): number | null {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

/**
 * 记录客户字段改动事件（best-effort）。
 * 仅在 status / nextFollowUpAt 真正发生变化时写入；写入失败只告警，绝不阻断主更新流程。
 */
export async function recordCustomerChanges(
  customerId: string,
  before: CustomerChangeSnapshot,
  after: CustomerChangeSnapshot,
  userId?: string,
  projectId?: string,
): Promise<void> {
  try {
    if (!Types.ObjectId.isValid(customerId) || !projectId || !Types.ObjectId.isValid(projectId)) return;
    const oid = new Types.ObjectId(customerId);
    const projectOid = new Types.ObjectId(projectId);
    const now = new Date();
    const createdBy = userId && Types.ObjectId.isValid(userId) ? new Types.ObjectId(userId) : undefined;

    const docs: {
      customerId: Types.ObjectId;
      projectId: Types.ObjectId;
      type: CustomerEventType;
      at: Date;
      fromStatus?: CustomerStatus;
      toStatus?: CustomerStatus;
      nextFollowUpAt?: Date | null;
      createdBy?: Types.ObjectId;
    }[] = [];

    if (before.status && after.status && before.status !== after.status) {
      docs.push({
        customerId: oid,
        projectId: projectOid,
        type: 'status_changed',
        at: now,
        fromStatus: before.status,
        toStatus: after.status,
        createdBy,
      });
    }

    if (followUpTimeValue(before.nextFollowUpAt) !== followUpTimeValue(after.nextFollowUpAt)) {
      docs.push({
        customerId: oid,
        projectId: projectOid,
        type: 'followup_scheduled',
        at: now,
        nextFollowUpAt: after.nextFollowUpAt ?? null,
        createdBy,
      });
    }

    if (docs.length > 0) await CustomerEvent.insertMany(docs);
  } catch (error) {
    logger.warn(`记录客户活动事件失败（已忽略）: customer=${customerId} ${(error as Error).message}`);
  }
}

export interface CustomerReplyAttachment {
  id: string;
  name: string;
  mimeType?: string;
  size?: number;
  blocked?: string;
}

/** 聚合某客户的完整时间线（按时间倒序） */
export interface CustomerReplyMail {
  id: string;
  subject: string;
  from: string;
  fromName?: string;
  to: string[];
  sentAt: Date;
  text: string;
  html: string;
  threadId?: string;
  messageId?: string;
  mailboxUserId?: string;
  read: boolean;
  attachments: CustomerReplyAttachment[];
}

/**
 * 客户详情页的「查看回复邮件」专用读取口。
 *
 * 普通业务员仍只能看自己邮箱里的来信；项目管理员/系统管理员可以查看
 * 该项目下该客户的回复邮件，避免管理员只能看到「已回复」状态却打不开邮件。
 * 只读取已经关联到该客户的入站 MailMessage，不改动邮件中心原有的列表权限。
 */
export async function getCustomerReplyMails(
  customerId: string,
  actor?: AuthUser,
  limit = 5,
): Promise<CustomerReplyMail[]> {
  if (!Types.ObjectId.isValid(customerId)) {
    throw ApiError.badRequest('客户 ID 格式不正确');
  }
  const oid = new Types.ObjectId(customerId);
  const customer = await Customer.findOne({ _id: oid, ...customerScope(actor) }).select('_id').lean();
  if (!customer) {
    throw ApiError.notFound('客户不存在或无权访问');
  }

  const mailScope = !actor
    ? { _id: { $exists: false } }
    : isProjectManager(actor)
      ? {}
      : privateMailScope(actor);
  const mails = await MailMessage.find({
    customerId: oid,
    ...projectScope(actor),
    ...mailScope,
    deleted: { $ne: true },
  })
    .sort({ sentAt: -1 })
    .limit(Math.min(Math.max(limit, 1), 20))
    .lean();

  const seen = new Set<string>();
  return (mails as unknown as Array<Record<string, unknown>>)
    .filter((mail) => {
      // Mail sync can briefly hold the same message under two ids; don't show
      // duplicate reply cards in the customer detail drawer.
      const key = mail.messageId
        ? String(mail.messageId)
        : `${String(mail.threadId || '')}|${String(mail.subject || '')}|${new Date(mail.sentAt as Date).getTime()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((mail) => {
    const to = Array.isArray(mail.to) ? mail.to.map(String) : [];
    const readBy = Array.isArray(mail.readBy) ? mail.readBy.map(String) : [];
    const rawAttachments = Array.isArray(mail.attachments)
      ? (mail.attachments as Array<Record<string, unknown>>)
      : [];
    const attachments: CustomerReplyAttachment[] = rawAttachments.map((att) => ({
      id: String(att._id ?? ''),
      name: String(att.name || 'attachment'),
      ...(att.mimeType ? { mimeType: String(att.mimeType) } : {}),
      ...(typeof att.size === 'number' ? { size: att.size } : {}),
      ...(att.blocked ? { blocked: String(att.blocked) } : {}),
    })).filter((att) => Boolean(att.id));
    return {
      id: String(mail._id),
      subject: String(mail.subject || ''),
      from: String(mail.from || ''),
      fromName: mail.fromName ? String(mail.fromName) : undefined,
      to,
      sentAt: new Date(mail.sentAt as Date),
      text: String(mail.text || ''),
      html: String(mail.html || ''),
      threadId: mail.threadId ? String(mail.threadId) : undefined,
      messageId: mail.messageId ? String(mail.messageId) : undefined,
      mailboxUserId: mail.mailboxUserId ? String(mail.mailboxUserId) : undefined,
      read: actor ? readBy.includes(actor.id) : false,
      attachments,
    };
  });
}

/**
 * 客户详情页回复邮件的附件下载 / 图片预览读取口。
 * 权限范围与 getCustomerReplyMails 完全一致：业务员只读本人邮箱来信，
 * 项目管理员/系统管理员可读取本项目下该客户的来信附件。
 */
export async function getCustomerReplyMailAttachment(
  customerId: string,
  mailId: string,
  attachmentId: string,
  actor?: AuthUser,
): Promise<{ buffer: Buffer; name: string; mimeType: string }> {
  if (!Types.ObjectId.isValid(customerId) || !Types.ObjectId.isValid(mailId) || !Types.ObjectId.isValid(attachmentId)) {
    throw ApiError.badRequest('参数 ID 格式不正确');
  }
  const customerOid = new Types.ObjectId(customerId);
  const customer = await Customer.findOne({ _id: customerOid, ...customerScope(actor) }).select('_id').lean();
  if (!customer) {
    throw ApiError.notFound('客户不存在或无权访问');
  }

  const mailScope = !actor
    ? { _id: { $exists: false } }
    : isProjectManager(actor)
      ? {}
      : privateMailScope(actor);
  const doc = await MailMessage.findOne({
    _id: new Types.ObjectId(mailId),
    customerId: customerOid,
    ...projectScope(actor),
    ...mailScope,
    deleted: { $ne: true },
  }).select('+attachments.filename');
  if (!doc) {
    throw ApiError.notFound('回复邮件不存在或无权访问');
  }
  const att = doc.attachments.id(new Types.ObjectId(attachmentId));
  if (!att?.filename || att.blocked || path.basename(att.filename) !== att.filename) {
    throw ApiError.notFound('附件不存在或被安全策略拦截');
  }
  let buffer: Buffer;
  try {
    buffer = await getObject(`mail/${String(doc.projectId)}/${att.filename}`);
  } catch {
    try {
      buffer = await fs.readFile(path.join(env.UPLOAD_DIR, 'mail', att.filename));
    } catch {
      throw ApiError.notFound('附件文件不存在');
    }
  }
  return {
    buffer,
    name: att.name || 'attachment',
    mimeType: att.mimeType || 'application/octet-stream',
  };
}

export async function getCustomerTimeline(customerId: string, limit = 200, actor?: AuthUser): Promise<CustomerTimeline> {
  if (!Types.ObjectId.isValid(customerId)) {
    throw ApiError.badRequest('客户 ID 格式不正确');
  }
  const oid = new Types.ObjectId(customerId);

  const customer = await Customer.findOne({ _id: oid, ...salesCustomerScope(actor) }).select('_id projectId createdAt ownerId').lean();
  if (!customer) {
    throw ApiError.notFound(`客户不存在或已被删除（id=${customerId}）`);
  }

  const groupAccess = actor?.managedSalesUserIds?.length && String(customer.ownerId) !== actor.id;
  const [letters, followUps, events, quotations, channelIds] = await Promise.all([
    DevelopmentLetter.find({ customerId: oid, ...projectScope(actor), ...(groupAccess ? { mailAccountId: null } : {}) })
      .sort({ createdAt: -1 }).limit(limit).lean(),
    FollowUp.find({ customerId: oid, ...projectScope(actor) }).select('+channelMessageId').sort({ followUpAt: -1 }).limit(limit).lean(),
    CustomerEvent.find({ customerId: oid, ...projectScope(actor) }).sort({ at: -1 }).limit(limit).lean(),
    // 报价单追加在末尾（index 3），不影响上面既有的解构位置
    Quotation.find({ customerId: oid, ...projectScope(actor) }).sort({ updatedAt: -1 }).limit(limit).lean(),
    actor ? ChannelConversation.distinct('_id', { customerId: oid, ...projectScope(actor),
      ...(isProjectManager(actor) ? {} : { ownerId: actor.id }),
    }) : [],
  ]);

  const channelMessages = channelIds.length ? await ChannelMessage.find({ ...projectScope(actor), conversationId: { $in: channelIds },
    deliveryStatus: { $ne: 'failed' },
  }).select('conversationId channel direction text sentAt sourceMailId attachments.name createdBy').sort({ sentAt: -1 }).limit(limit).lean() : [];
  const visibleMessageIds = new Set(channelMessages.map(message => String(message._id)));
  const relatedMailIds = new Set(channelMessages.filter(message => message.sourceMailId).map(message => String(message.sourceMailId)));
  const historicalFollowUps = new Set(channelMessages.filter(message => message.createdBy).map(message =>
    JSON.stringify([message.createdBy, message.sentAt, channelFollowUpContent(message.channel, message.direction, message.text)]),
  ));

  const letterRows = letters as unknown as LetterRow[];
  const followUpRows = followUps as unknown as FollowUpRow[];
  const eventRows = events as unknown as EventRow[];
  const quotationRows = quotations as unknown as QuotationRow[];

  const mailScope = !actor
    ? { _id: { $exists: false } }
    : isProjectManager(actor)
      ? {}
      : privateMailScope(actor);
  const rawReceived = await MailMessage.find({
    customerId: oid,
    ...projectScope(actor),
    ...mailScope,
    deleted: { $ne: true },
  })
    .sort({ sentAt: -1 })
    .limit(limit)
    .select('_id subject from sentAt threadId inReplyTo messageId attachments._id attachments.blocked')
    .lean() as unknown as ReceivedMailRow[];

  // Mail sync occasionally stores the same inbound message under two ids.
  // Keep the timeline and the status-change reply action on one copy only.
  const seenReceivedKeys = new Set<string>();
  const received = rawReceived.filter((mail) => {
    if (relatedMailIds.has(String(mail._id))) return false;
    const key = mail.messageId
      ? String(mail.messageId)
      : `${String(mail.threadId || '')}|${mail.subject || ''}|${new Date(mail.sentAt).getTime()}`;
    if (seenReceivedKeys.has(key)) return false;
    seenReceivedKeys.add(key);
    return true;
  });

  const items: TimelineEvent[] = [];
  const attachedReplyMailIds = new Set<string>();
  const normalizeMessageId = (value?: string): string => String(value || '').replace(/[<>]/g, '').trim().toLowerCase();
  const findSourceLabel = (mail: ReceivedMailRow): string => {
    const inReplyTo = normalizeMessageId(mail.inReplyTo);
    const replyLetter = letterRows
      .filter((letter) => letter.status === 'sent' || letter.status === 'opened')
      .sort((a, b) => (b.outreachStep ?? 0) - (a.outreachStep ?? 0))
      .find((letter) => (
        (mail.threadId && letter.threadId && mail.threadId === letter.threadId)
        || (letter.messageId && inReplyTo.includes(normalizeMessageId(letter.messageId)))
      ));
    if (replyLetter) return `第${replyLetter.outreachStep ?? 1}封开发信`;
    return '后续跟进回复';
  };

  const createdAt = (customer as unknown as { createdAt?: Date }).createdAt;
  if (createdAt) {
    items.push({ id: `created-${customerId}`, type: 'created', at: new Date(createdAt) });
  }

  for (const letter of letterRows) {
    const at = letter.sentAt ? new Date(letter.sentAt) : new Date(letter.createdAt);
    items.push({
      id: `letter-${String(letter._id)}`,
      type: 'letter',
      at,
      letter: {
        id: String(letter._id),
        subject: letter.subject,
        status: letter.status,
        channel: letter.channel,
      },
    });
    if (letter.tracking?.openedAt) {
      items.push({
        id: `mail-opened-${String(letter._id)}`,
        type: 'mail_opened',
        at: new Date(letter.tracking.openedAt),
        interaction: {
          letterId: String(letter._id), subject: letter.subject,
          count: letter.tracking.openCount ?? 1,
          lastAt: letter.tracking.lastOpenedAt ? new Date(letter.tracking.lastOpenedAt) : undefined,
        },
      });
    }
    if (letter.tracking?.clickedAt) {
      const firstClicked = letter.tracking.links?.find((link) => (link.clickCount ?? 0) > 0);
      items.push({
        id: `mail-clicked-${String(letter._id)}`,
        type: 'mail_clicked',
        at: new Date(letter.tracking.clickedAt),
        interaction: {
          letterId: String(letter._id), subject: letter.subject,
          count: letter.tracking.clickCount ?? 1,
          lastAt: letter.tracking.lastClickedAt ? new Date(letter.tracking.lastClickedAt) : undefined,
          url: firstClicked?.originalUrl,
        },
      });
    }
  }

  for (const followUp of followUpRows) {
    if (followUp.channelMessageId && visibleMessageIds.has(String(followUp.channelMessageId))) continue;
    if (!followUp.channelMessageId && followUp.createdBy && historicalFollowUps.has(JSON.stringify([followUp.createdBy, followUp.followUpAt, followUp.content]))) continue;
    items.push({
      id: `followup-${String(followUp._id)}`,
      type: 'followup',
      at: new Date(followUp.followUpAt),
      followUp: {
        id: String(followUp._id),
        method: followUp.method,
        result: followUp.result,
        content: followUp.content,
        nextFollowUpAt: followUp.nextFollowUpAt ? new Date(followUp.nextFollowUpAt) : null,
      },
    });
  }

  for (const message of channelMessages) items.push({
    id: `channel-${message._id}`, type: 'channel_message', at: message.sentAt,
    channelMessage: { conversationId: String(message.conversationId), channel: message.channel, direction: message.direction,
      text: message.text.slice(0, 400), attachmentCount: message.attachments.length },
  });

  // 报价单：从集合派生（不重复落库），锚定 updatedAt 以反映「创建 / 发送 / 状态变化」等最近一次关键动作
  for (const quotation of quotationRows) {
    const at = quotation.updatedAt ? new Date(quotation.updatedAt) : new Date(quotation.createdAt);
    items.push({
      id: `quotation-${String(quotation._id)}`,
      type: 'quotation',
      at,
      quotation: {
        id: String(quotation._id),
        quotationNo: quotation.quotationNo,
        title: quotation.title,
        status: quotation.status,
        totalAmount: quotation.totalAmount,
        currency: quotation.currency,
      },
    });
  }

  for (const event of eventRows) {
    const at = new Date(event.at);
    if (event.type === 'status_changed') {
      let replyMail: {
        id: string;
        subject: string;
        from: string;
        sentAt: Date;
        sourceLabel: string;
        attachmentCount?: number;
      } | undefined;
      if (event.toStatus === 'replied') {
        const eventMs = at.getTime();
        const candidate = received.find((mail) => {
          const sentAt = new Date(mail.sentAt).getTime();
          return sentAt <= eventMs + 5 * 60 * 1000 && sentAt >= eventMs - 7 * 24 * 60 * 60 * 1000;
        });
        if (candidate) {
          const attCount = Array.isArray(candidate.attachments) ? candidate.attachments.length : 0;
          replyMail = {
            id: String(candidate._id),
            subject: candidate.subject,
            from: candidate.from,
            sentAt: new Date(candidate.sentAt),
            sourceLabel: findSourceLabel(candidate),
            ...(attCount > 0 ? { attachmentCount: attCount } : {}),
          };
          attachedReplyMailIds.add(String(candidate._id));
        }
      }
      items.push({
        id: `event-${String(event._id)}`,
        type: 'status_changed',
        at,
        statusChange: { from: event.fromStatus, to: event.toStatus, ...(replyMail ? { replyMail } : {}) },
      });
    } else if (event.type === 'followup_scheduled') {
      items.push({
        id: `event-${String(event._id)}`,
        type: 'followup_scheduled',
        at,
        nextFollowUpAt: event.nextFollowUpAt ? new Date(event.nextFollowUpAt) : null,
      });
    } else if (event.type === 'owner_changed') {
      items.push({
        id: `event-${String(event._id)}`,
        type: 'owner_changed',
        at,
        ownerChange: {
          fromOwnerId: event.fromOwnerId ? String(event.fromOwnerId) : undefined,
          fromOwnerName: event.fromOwnerName,
          toOwnerId: event.toOwnerId ? String(event.toOwnerId) : undefined,
          toOwnerName: event.toOwnerName,
          note: event.note,
        },
      });
    }
  }

  items.sort((a, b) => b.at.getTime() - a.at.getTime());

  for (const mail of received) {
    if (attachedReplyMailIds.has(String(mail._id))) continue;
    const attCount = Array.isArray(mail.attachments) ? mail.attachments.length : 0;
    items.push({
      id: `mail-${mail._id}`,
      type: 'mail_received',
      at: mail.sentAt,
      mail: {
        id: String(mail._id),
        subject: mail.subject,
        from: mail.from,
        ...(attCount > 0 ? { attachmentCount: attCount } : {}),
      },
    });
  }
  items.sort((a, b) => b.at.getTime() - a.at.getTime());

  // 最近一次联系 = 已发送开发信 或 跟进记录 的最新时间
  let lastContactAt: Date | null = null;
  for (const mail of received) if (!lastContactAt || mail.sentAt > lastContactAt) lastContactAt = mail.sentAt;
  for (const letter of letterRows) {
    if (!['sent', 'opened'].includes(letter.status)) continue;
    const at = letter.sentAt ? new Date(letter.sentAt) : new Date(letter.createdAt);
    if (!lastContactAt || at.getTime() > lastContactAt.getTime()) lastContactAt = at;
  }
  for (const followUp of followUpRows) {
    const at = new Date(followUp.followUpAt);
    if (!lastContactAt || at.getTime() > lastContactAt.getTime()) lastContactAt = at;
  }
  for (const message of channelMessages) if (!lastContactAt || message.sentAt > lastContactAt) lastContactAt = message.sentAt;

  return { items: items.slice(0, limit), lastContactAt };
}
