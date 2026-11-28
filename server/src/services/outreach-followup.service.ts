import { trackBackgroundRun } from '../background/in-flight';
/**
 * 开发信三段式跟进
 * ------------------------------------------------------------------
 * 第 1 封开发信发出后，系统按节奏自动排下一次跟进：
 *   - 第 1 封后 3 天没回复 → 提醒发第 2 封
 *   - 第 2 封后 7 天没回复 → 提醒发第 3 封
 *   - 第 3 封后 14 天仍无回复 → 判定弃用（状态已流失 + 标签「三次无回复」）
 *
 * 最近一封开发信后的有效邮件、已归属的渠道入站消息和销售明确记录的回复结果会停止节奏。
 * 一旦有回复，跟进停表（nextFollowUpAt 清空），并取消已经排期但尚未发出的
 * 后续开发信，避免回复后仍然自动发送下一封。
 *
 * 到期提醒本身不需要落库：列表按 nextFollowUpAt 实时算，
 * 同时复用客户主档的「下次跟进」，客户线索池 / 客户管理的跟进视图自动联动。
 */
import mongoose, { type ClientSession, type Types } from 'mongoose';
import { OUTREACH_ABANDON_TAG, OUTREACH_FOLLOWUP_DAYS, OUTREACH_MAX_STEPS, type CustomerStatus, type FollowUpResult } from '../constants';
import { ChannelConversation, ChannelMessage, Customer, CustomerEvent, DevelopmentLetter, FollowUp, type ICustomer } from '../models';
import { MailMessage } from '../models/MailMessage';
import { customerScope } from '../utils/access';
import { createLogger } from '../config/logger';
import type { AuthUser } from '../types/express';
import { freshReplyText } from '../utils/text';
import { detectProtectedMailSignal } from './agent/mail-thread-analysis.service';

const logger = createLogger('outreach-followup');
const DAY = 86_400_000;
/** 后台扫描间隔：10 分钟（弃用判定不要求秒级） */
const SCAN_INTERVAL_MS = 10 * 60 * 1000;
const REPLY_RESULTS: readonly FollowUpResult[] = ['replied', 'interested', 'quoted', 'negotiating', 'won', 'no_need'];
const CUSTOMER_STATE_FIELDS = 'status ownerId outreachStep outreachLastAt nextFollowUpAt outreachRepliedAt outreachAbandonedAt updatedAt';
type OutreachCustomerState = Pick<ICustomer, 'status' | 'ownerId' | 'outreachStep' | 'outreachLastAt' | 'nextFollowUpAt' | 'outreachRepliedAt' | 'outreachAbandonedAt' | 'updatedAt'> & { _id: Types.ObjectId };

function matchingCustomer(projectId: string | Types.ObjectId, customer: OutreachCustomerState) {
  return {
    projectId,
    _id: customer._id,
    status: customer.status,
    ownerId: customer.ownerId ?? null,
    outreachStep: customer.outreachStep,
    outreachLastAt: customer.outreachLastAt ?? null,
    nextFollowUpAt: customer.nextFollowUpAt ?? null,
    outreachRepliedAt: customer.outreachRepliedAt ?? null,
    outreachAbandonedAt: customer.outreachAbandonedAt ?? null,
    updatedAt: customer.updatedAt,
  };
}

export function outreachIntervalDays(step: number): number {
  const index = Math.min(Math.max(Math.trunc(step) || 1, 1), OUTREACH_MAX_STEPS) - 1;
  return OUTREACH_FOLLOWUP_DAYS[index];
}

/** 下一封该发的日期 */
export function outreachDueAt(sentAt: Date, step: number): Date {
  return new Date(sentAt.getTime() + outreachIntervalDays(step) * DAY);
}

const AUTO_REPLY_PATTERN = /\b(?:out of office|automatic reply|auto[- ]?reply|vacation reply|away from (?:the )?office|i am currently out|auto[- ]?response|delivery status notification|undeliverable)\b|自动回复|休假中|外出自动回复|无法投递|退信/i;

/** 判断客户在指定时间之后是否发来真实有效入站邮件（过滤自动回复/OOO 与系统退信）。 */
async function hasInboundMailSince(
  projectId: string | Types.ObjectId,
  customerId: string | Types.ObjectId,
  since: Date,
  session?: ClientSession,
): Promise<boolean> {
  const rows = MailMessage.find({
    projectId,
    customerId,
    deleted: { $ne: true },
    sentAt: { $gt: since },
  }).select('from subject text html').sort({ sentAt: -1 }).session(session ?? null).lean().cursor();
  for await (const row of rows) {
    const body = freshReplyText(row.text, row.html);
    const subj = row.subject ?? '';
    if (AUTO_REPLY_PATTERN.test(subj) || AUTO_REPLY_PATTERN.test(body.slice(0, 300))) continue;
    const signal = detectProtectedMailSignal({ from: row.from, subject: subj, text: body });
    if (signal.classification === 'bounce') continue;
    return true;
  }
  return false;
}

export async function hasOutreachReplySince(
  projectId: string | Types.ObjectId,
  customerId: string | Types.ObjectId,
  since: Date | null | undefined,
  session?: ClientSession,
): Promise<boolean> {
  if (!since) return false;
  if (await hasInboundMailSince(projectId, customerId, since, session)) return true;
  const scope = { projectId, customerId };
  const conversations = await ChannelConversation.distinct('_id', scope).session(session ?? null);
  if (conversations.length && await ChannelMessage.exists({
    ...scope, conversationId: { $in: conversations }, direction: 'inbound', sentAt: { $gt: since },
  }).session(session ?? null)) return true;
  return Boolean(await FollowUp.exists({
    ...scope, followUpAt: { $gt: since }, result: { $in: REPLY_RESULTS }, agentActionKey: { $exists: false },
  }).session(session ?? null));
}

async function hasManualFollowUpPlan(projectId: string | Types.ObjectId, customer: OutreachCustomerState): Promise<boolean> {
  if (!customer.nextFollowUpAt) return false;
  const plan = { projectId, customerId: customer._id, nextFollowUpAt: customer.nextFollowUpAt };
  return Boolean(await FollowUp.exists({ ...plan, agentActionKey: { $exists: false } })
    || await CustomerEvent.exists({ ...plan, type: 'followup_scheduled', createdBy: { $exists: true } }));
}

/**
 * 客户回复后，取消尚未发出的后续开发信任务。
 * draft 保留给业务员查看和修改；queued/scheduled/retrying 已进入发送队列，
 * 必须在到期前取消，避免回复后仍自动发出下一封。
 */
export async function cancelPendingOutreachLetters(
  projectId: string | mongoose.Types.ObjectId,
  customerId: string | mongoose.Types.ObjectId,
  reason = '客户已回复，已停止后续开发信',
  session?: ClientSession,
): Promise<number> {
  const result = await DevelopmentLetter.updateMany(
    {
      projectId,
      customerId,
      status: { $in: ['queued', 'scheduled', 'retrying'] },
      outreachStep: { $gte: 2 },
      // 只取消真正的三封序列后续信；普通的手动定时邮件即使计算出了
      // outreachStep，也不能仅凭这个数字被误取消。
      $or: [
        { inReplyTo: { $exists: true, $ne: '' } },
        { agentOutreachId: { $exists: true, $ne: null } },
        { automationCampaignId: { $exists: true, $ne: null } },
        { automationEnrollmentId: { $exists: true, $ne: null } },
        { agentTaskId: { $exists: true, $ne: null } },
      ],
    },
    {
      $set: { status: 'cancelled', cancelOrigin: 'rule_stop', error: reason },
      $push: { history: { at: new Date(), status: 'cancelled', error: reason } },
    },
    { session },
  );
  return result.modifiedCount ?? 0;
}

/**
 * 开发信真正投出去之后调用：记录第几封，并把「下次跟进」排到节奏上。
 * 已经弃用的客户重新发信时，按新一轮开发处理。
 */
export async function scheduleOutreachFollowUp(letter: {
  projectId: string | mongoose.Types.ObjectId;
  customerId: string | mongoose.Types.ObjectId;
  outreachStep?: number;
  sentAt?: Date | null;
  createdAt?: Date;
}): Promise<boolean> {
  if (!letter.outreachStep) return true;
  const sentAt = letter.sentAt ?? letter.createdAt ?? new Date();
  const customer = await Customer.findOne({ _id: letter.customerId, projectId: letter.projectId })
    .select(`${CUSTOMER_STATE_FIELDS} tags`).lean();
  if (!customer || (customer.outreachLastAt && customer.outreachLastAt > sentAt)) return true;

  // 客户可能在 SMTP 接受后、排下一封前就回复。此时不能再把
  // outreachRepliedAt 清空，也不能重新排下一封。
  const repliedSinceSend = await hasOutreachReplySince(letter.projectId, letter.customerId, sentAt);
  const restarted = Boolean(customer.outreachAbandonedAt) || letter.outreachStep === 1;
  const step = customer.outreachAbandonedAt ? 1 : letter.outreachStep;
  const patch: Record<string, unknown> = {
    outreachStep: step,
    outreachLastAt: sentAt,
    outreachRepliedAt: repliedSinceSend ? new Date() : null,
  };
  if (!await hasManualFollowUpPlan(letter.projectId, customer)) {
    patch.nextFollowUpAt = repliedSinceSend ? null : outreachDueAt(sentAt, step);
  }
  if (repliedSinceSend) {
    if (customer.status === 'pending' || customer.status === 'contacted') patch.status = 'replied';
  }
  if (restarted) patch.outreachStartedAt = sentAt;
  if (customer.outreachAbandonedAt) {
    patch.outreachAbandonedAt = null;
    patch.tags = (customer.tags ?? []).filter((tag) => tag !== OUTREACH_ABANDON_TAG);
    if (customer.status === 'lost') patch.status = 'contacted';
  }
  const saved = await Customer.updateOne(matchingCustomer(letter.projectId, customer), { $set: patch });
  if (saved.matchedCount && repliedSinceSend) await cancelPendingOutreachLetters(letter.projectId, letter.customerId);
  return saved.matchedCount === 1;
}

export interface OutreachSyncResult {
  replied: number;
  abandoned: number;
}

/**
 * 扫一遍推进中的客户：有回复就停表；第三封到期仍无回复就弃用。
 * 幂等，可以随时重复调用（列表接口每次都会先跑一遍）。
 */
export async function syncOutreachFollowUps(
  projectId: string | mongoose.Types.ObjectId,
  now: Date = new Date(),
): Promise<OutreachSyncResult> {
  const customers = await Customer.find({
    projectId,
    outreachStep: { $gte: 1 },
    outreachAbandonedAt: null,
    outreachRepliedAt: null,
    status: { $nin: ['won', 'lost'] },
    outreachLastAt: { $ne: null },
  })
    .select(CUSTOMER_STATE_FIELDS)
    .lean();

  const result: OutreachSyncResult = { replied: 0, abandoned: 0 };
  let canTransact: boolean | undefined;
  for (const customer of customers) {
    const replied = await hasOutreachReplySince(projectId, customer._id, customer.outreachLastAt);
    const eligibleForLoss = customer.status === 'contacted'
      && (customer.outreachStep ?? 0) >= OUTREACH_MAX_STEPS
      && customer.nextFollowUpAt && customer.nextFollowUpAt <= now;
    if (!replied && !eligibleForLoss) continue;
    const manualPlan = await hasManualFollowUpPlan(projectId, customer);
    if (!replied && manualPlan) continue;

    const nextStatus: CustomerStatus = !replied ? 'lost'
      : customer.status === 'pending' || customer.status === 'contacted' ? 'replied' : customer.status;
    const change = replied
      ? { $set: { status: nextStatus, outreachRepliedAt: now, ...(!manualPlan ? { nextFollowUpAt: null } : {}) } }
      : { $set: { status: nextStatus, nextFollowUpAt: null, outreachAbandonedAt: now }, $addToSet: { tags: OUTREACH_ABANDON_TAG } };
    const write = async (session?: ClientSession) => {
      if (!replied && await hasOutreachReplySince(projectId, customer._id, customer.outreachLastAt, session)) return false;
      const saved = await Customer.updateOne(matchingCustomer(projectId, customer), change, { session });
      if (!saved.modifiedCount) return false;
      if (nextStatus !== customer.status) {
        await CustomerEvent.create([{
          projectId, customerId: customer._id, type: 'status_changed', at: now,
          fromStatus: customer.status, toStatus: nextStatus,
        }], { session });
      }
      if (replied) await cancelPendingOutreachLetters(projectId, customer._id, undefined, session);
      return true;
    };
    if (canTransact === undefined) {
      const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
      canTransact = Boolean(hello.setName || hello.msg === 'isdbgrid');
    }
    const saved = canTransact ? await mongoose.connection.transaction(write) : await write();
    if (saved) result[replied ? 'replied' : 'abandoned'] += 1;
  }
  if (result.replied || result.abandoned) {
    logger.info(`开发信跟进同步：回复 ${result.replied} 家，弃用 ${result.abandoned} 家`);
  }
  return result;
}

export interface OutreachFollowUpItem {
  customerId: string;
  name: string;
  company?: string;
  email?: string;
  ownerId?: string;
  status: string;
  /** 已发到第几封 */
  step: number;
  /** 这封该发的是第几封 */
  nextStep: number;
  /** 最近一封开发信的主题与时间，方便写跟进时接着上文 */
  lastSubject?: string;
  lastSentAt?: Date;
  /** 到这一封之后仍无回复就弃用 */
  abandonAfter: number;
  dueAt: Date;
  /** 逾期天数：0 = 今天到期，>0 = 已经逾期几天 */
  overdueDays: number;
}

export interface OutreachFollowUpList {
  items: OutreachFollowUpItem[];
  totals: { due: number; overdue: number; today: number; second: number; third: number; lastChance: number };
  config: { days: number[]; maxSteps: number; abandonTag: string };
}

function endOfDay(now: Date): Date {
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return end;
}

/** 「跟进提醒」列表：到期（含今天到期）且还没回复的开发客户 */
export async function listOutreachFollowUps(
  projectId: string | mongoose.Types.ObjectId,
  actor: AuthUser,
  now: Date = new Date(),
): Promise<OutreachFollowUpList> {
  await syncOutreachFollowUps(projectId, now);

  const rows = await Customer.find({
    projectId,
    outreachStep: { $gte: 1 },
    outreachAbandonedAt: null,
    outreachRepliedAt: null,
    status: { $nin: ['won', 'lost'] },
    nextFollowUpAt: { $ne: null, $lte: endOfDay(now) },
    ...customerScope(actor),
  })
    .select('name company email ownerId status outreachStep nextFollowUpAt')
    .sort({ nextFollowUpAt: 1 })
    .limit(200)
    .lean();

  const ids = rows.map((row) => row._id);
  const letters = ids.length
    ? await DevelopmentLetter.find({ projectId, customerId: { $in: ids }, outreachStep: { $gte: 1 }, status: { $in: ['sent', 'opened'] } })
        .select('customerId subject sentAt outreachStep')
        .sort({ sentAt: -1 })
        .lean()
    : [];
  const latest = new Map<string, { subject?: string; sentAt?: Date }>();
  for (const letter of letters) {
    const key = String(letter.customerId);
    if (!latest.has(key)) latest.set(key, { subject: letter.subject, sentAt: letter.sentAt ?? undefined });
  }

  const items: OutreachFollowUpItem[] = rows.map((row) => {
    const step = Number(row.outreachStep ?? 1);
    const dueAt = new Date(row.nextFollowUpAt as unknown as Date);
    const last = latest.get(String(row._id));
    return {
      customerId: String(row._id),
      name: row.name,
      company: row.company || undefined,
      email: row.email || undefined,
      ownerId: row.ownerId ? String(row.ownerId) : undefined,
      status: row.status,
      step,
      nextStep: Math.min(step + 1, OUTREACH_MAX_STEPS),
      lastSubject: last?.subject,
      lastSentAt: last?.sentAt,
      abandonAfter: step >= OUTREACH_MAX_STEPS ? OUTREACH_FOLLOWUP_DAYS[OUTREACH_MAX_STEPS - 1] : OUTREACH_FOLLOWUP_DAYS[step - 1],
      dueAt,
      overdueDays: Math.max(0, Math.floor((now.getTime() - dueAt.getTime()) / DAY)),
    };
  });

  return {
    items,
    totals: {
      due: items.length,
      overdue: items.filter((item) => item.overdueDays > 0).length,
      today: items.filter((item) => item.overdueDays === 0).length,
      second: items.filter((item) => item.nextStep === 2).length,
      third: items.filter((item) => item.nextStep === 3).length,
      lastChance: items.filter((item) => item.step >= OUTREACH_MAX_STEPS).length,
    },
    config: { days: [...OUTREACH_FOLLOWUP_DAYS], maxSteps: OUTREACH_MAX_STEPS, abandonTag: OUTREACH_ABANDON_TAG },
  };
}

let timer: NodeJS.Timeout | null = null;

/** 后台定时扫描：没人打开页面时也要把该弃用的客户判掉 */
export function startOutreachFollowUpWorker(): void {
  if (timer) return;
  if (process.env.NODE_ENV === 'test' || process.env.NODE_TEST_CONTEXT) return;
  const run = async (): Promise<void> => {
    if (mongoose.connection.readyState !== 1) return;
    const projects = await Customer.distinct('projectId', { outreachStep: { $gte: 1 }, outreachAbandonedAt: null });
    for (const projectId of projects) {
      await syncOutreachFollowUps(String(projectId));
    }
  };
  timer = setInterval(() => {
    void trackBackgroundRun(run).catch((error) => logger.warn('开发信跟进扫描失败：', error instanceof Error ? error.message : String(error)));
  }, SCAN_INTERVAL_MS);
  timer.unref?.();
}

export function stopOutreachFollowUpWorker(): void {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
}
