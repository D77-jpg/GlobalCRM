import { createHash } from 'node:crypto';
import { Types, type ClientSession } from 'mongoose';
import { Customer, DevelopmentLetter, AgentCustomerAnalysis, FollowUp, Quotation } from '../models';
import { SalesWorkTask, type ISalesWorkTask, type SalesWorkTaskDocument, type SalesWorkEvent } from '../models/SalesWorkTask';
import { OutreachAutomationConfig, OutreachAutomationDay, OutreachAutomationEnrollment } from '../models/OutreachAutomation';
import { lockOutreachDay, outreachDayLimit, refreshOutreachDayReview } from './outreach-daily-roster';
import { dayIn } from './outreach-timezone';
import { customerScope, requireProjectId } from '../utils/access';
import { ApiError } from '../utils/ApiError';
import { escapeRegExp } from '../utils/text';
import type { AuthUser } from '../types/express';
import type { SalesWorkList, UpdateSalesWork } from '../validators/sales-work.validator';

const LIMIT = 20;
const DAILY_PRECISION_TARGET = 15;
const PRECISION_COOLDOWN_DAYS = 7;
const active = { $in: ['pending', 'in_progress'] };
const taskScope = (actor: AuthUser) => ({ projectId: requireProjectId(actor), assignedTo: new Types.ObjectId(actor.id) });
const ownedCustomerScope = (actor: AuthUser) => ({ ...customerScope(actor), ownerId: new Types.ObjectId(actor.id), archivedAt: { $exists: false } });
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

const TERMINAL_STATUSES = ['won', 'lost'];
const HIGH_INTENT_STATUSES = new Set(['replied', 'interested', 'quoting', 'negotiating']);
const GENERIC_MAILBOX_PREFIXES = new Set([
  'info', 'sales', 'contact', 'hello', 'support', 'admin', 'office', 'service',
  'enquiries', 'enquiry', 'inquiry', 'marketing', 'team', 'general', 'mail', 'help', 'cs', 'order', 'orders',
]);

export type SalesWorkCoopMission = 'cross_channel' | 'gatekeeper' | 'closing' | 'bespoke';

export function isGenericMailbox(email?: string): boolean {
  const trimmed = (email ?? '').trim().toLowerCase();
  const at = trimmed.indexOf('@');
  if (at <= 0) return false;
  return GENERIC_MAILBOX_PREFIXES.has(trimmed.slice(0, at));
}

export function classifyCoopMission(params: {
  status?: string;
  email?: string;
  hasLetters: boolean;
  quotationsCount: number;
  sourceKind?: string;
  reviewRequired?: boolean;
}): SalesWorkCoopMission {
  if (
    HIGH_INTENT_STATUSES.has(params.status ?? '') ||
    params.quotationsCount > 0 ||
    params.reviewRequired
  ) {
    return 'closing';
  }
  if (!params.email?.trim() || isGenericMailbox(params.email)) {
    return 'gatekeeper';
  }
  if (params.hasLetters || params.status === 'contacted' || params.sourceKind === 'automation') {
    return 'cross_channel';
  }
  return 'bespoke';
}

function buildCoopGuidance(params: {
  mission: SalesWorkCoopMission;
  isGenericEmail: boolean;
  email?: string;
  automationLetters: { status: string; step: number | null }[];
  totalLetters: number;
  quotationsCount: number;
  reviewRequired: boolean;
}): { autoSummary: string; humanGuidance: string } {
  const latestAuto = params.automationLetters[0];
  const autoSummary = params.reviewRequired
    ? '自动开发触发需人工复核异常，已暂缓自动发送，等待人工接管判断。'
    : latestAuto
      ? `自动开发已推进至第 ${latestAuto.step ?? 1} 封（当前状态：${latestAuto.status === 'sent' || latestAuto.status === 'opened' ? '已发出' : latestAuto.status === 'draft' ? '草稿待审' : latestAuto.status}），系统持续按节奏跟进。`
      : params.totalLetters > 0
        ? `系统已有 ${params.totalLetters} 封往来/开发邮件记录，无需重复发送同类冷邮件。`
        : !params.email?.trim()
          ? '自动开发受阻：缺少主邮箱，无法启动邮件触达。'
          : params.isGenericEmail
            ? '自动开发受限：当前仅为公共泛邮箱（易被前台过滤），急需人工补齐真决策人。'
            : '尚未进入自动邮件序列，适合人工先行建立高潜差异化触达或核实后交回自动跟进。';

  if (params.mission === 'closing') {
    return {
      autoSummary,
      humanGuidance:
        params.quotationsCount > 0
          ? `买家已有 ${params.quotationsCount} 份关联报价，人工直接推进阶梯报价确认、寄样与交期条款。`
          : '买家已有高意向或复核信号，不要再用通用模板，人工直接切入核价、寄样或商务确认。',
    };
  }
  if (params.mission === 'gatekeeper') {
    return {
      autoSummary,
      humanGuidance: !params.email?.trim()
        ? '先用官网补查或 LinkedIn 挖出真实采购/品牌负责人，直接在本卡补录姓名、职位、邮箱或 WhatsApp 回写主档。'
        : '当前只有公共泛邮箱，去官网 About / LinkedIn 找出真实采购负责人并回写本卡，打破看门人过滤。',
    };
  }
  if (params.mission === 'cross_channel') {
    return {
      autoSummary,
      humanGuidance: '绝不重复再写一遍普通冷邮件！直接用下方 WhatsApp / LinkedIn / 30 秒电话破冰短句把邮件从收件箱捞出来。',
    };
  }
  return {
    autoSummary,
    humanGuidance: '高潜买手：结合官网主打款准备同款工艺实拍、小单试销或样品包筹码，再决定是否交由自动序列配套跟进。',
  };
}

function gradeRank(grade?: string): number {
  const g = (grade ?? '').trim().toUpperCase();
  if (g.startsWith('A')) return 3;
  if (g.startsWith('B')) return 2;
  if (g.startsWith('C')) return 1;
  return 0;
}

function statusRank(status?: string): number {
  if (status === 'quoting' || status === 'negotiating') return 4;
  if (status === 'replied' || status === 'interested') return 3;
  if (status === 'contacted') return 2;
  if (status === 'pending') return 1;
  return 0;
}

function precisionTitle(customer: { email?: string; status?: string }): string {
  if (HIGH_INTENT_STATUSES.has(customer.status ?? '')) return '高意向人工接管 · 临门一脚促单';
  if (!customer.email?.trim() || isGenericMailbox(customer.email)) return '破看门人 · 挖真实采购决策人';
  if (customer.status === 'contacted') return '跨渠道破冰 · 社媒/电话捞邮件';
  return '高潜大客 · 准备差异化筹码';
}

function precisionReason(customer: { email?: string; grade?: string; status?: string; industry?: string }): string {
  const parts: string[] = [];
  if (customer.grade?.trim()) parts.push(`${customer.grade.trim()} 级重点客户`);
  if (HIGH_INTENT_STATUSES.has(customer.status ?? '')) {
    parts.push('高意向阶段，人工优先推进报价/寄样成单');
  } else if (!customer.email?.trim()) {
    parts.push('缺主邮箱导致自动开发受阻，需人工补齐决策人');
  } else if (isGenericMailbox(customer.email)) {
    parts.push('仅公共泛邮箱，需人工挖真采购负责人');
  } else if (customer.status === 'contacted') {
    parts.push('已有邮件触达，适合人工走 WhatsApp/LinkedIn 跨渠道补刀');
  } else {
    parts.push('高潜买手，适合人工准备实物/样品差异化切入');
  }
  if (customer.industry?.trim()) parts.push(`行业：${customer.industry.trim()}`);
  return `人机协同 15 卡 · ${parts.join(' · ')}`;
}

function shiftDay(dayStr: string, offsetDays: number): string {
  const ms = Date.parse(`${dayStr}T00:00:00Z`) + offsetDays * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

async function calendar(actor: AuthUser, day?: string) {
  const config = await OutreachAutomationConfig.findOne({
    projectId: requireProjectId(actor),
    userId: new Types.ObjectId(actor.id),
  }).lean();
  const timezone = config?.timezone ?? 'Asia/Shanghai';
  const selectedDay = day ?? dayIn(timezone);
  const roster = config
    ? await OutreachAutomationDay.findOne({
        projectId: config.projectId,
        campaignId: config._id,
        day: selectedDay,
        rosterLockedAt: { $exists: true },
      })
        .select('rosterLimit')
        .lean()
    : null;
  return {
    config,
    timezone,
    day: selectedDay,
    today: dayIn(timezone),
    target: roster?.rosterLimit ?? (config ? outreachDayLimit(config) : DAILY_PRECISION_TARGET),
  };
}

function taskDto(doc: ISalesWorkTask & { _id: Types.ObjectId }, history = false) {
  return {
    id: String(doc._id),
    customerId: String(doc.customerId),
    assignedTo: String(doc.assignedTo),
    sourceKind: doc.sourceKind,
    title: doc.title,
    reason: doc.reason,
    originDay: doc.originDay,
    plannedDay: doc.plannedDay,
    timezone: doc.timezone,
    status: doc.status,
    version: doc.version,
    checks: doc.checks,
    note: doc.note,
    nextAction: doc.nextAction,
    nextDay: doc.nextDay ?? null,
    analysisId: doc.analysisId ? String(doc.analysisId) : null,
    completedAt: doc.completedAt ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    ...(history
      ? {
          history: doc.history.map(({ at, by, action, day, note, checks, nextAction, nextDay }) => ({
            at,
            by: String(by),
            action,
            day,
            note,
            checks,
            nextAction: nextAction ?? '',
            nextDay: nextDay ?? null,
          })),
        }
      : {}),
  };
}

async function taskOrThrow(id: string, actor: AuthUser, session?: ClientSession) {
  const query = SalesWorkTask.findOne({ _id: id, ...taskScope(actor) });
  if (session) query.session(session);
  const task = await query;
  if (!task) throw ApiError.notFound('工作安排不存在或无权访问');
  const customer = await Customer.findOne({ _id: task.customerId, ...ownedCustomerScope(actor) }).session(session ?? null);
  if (!customer) throw ApiError.notFound('客户已转交、归档或无权访问');
  return { task, customer };
}

function event(actor: AuthUser, action: SalesWorkEvent['action'], day: string, note = ''): SalesWorkEvent {
  return { at: new Date(), by: new Types.ObjectId(actor.id), action, day, note, checks: [] };
}

/**
 * Prepare today's daily precision roster:
 * 1) Always sync the frozen automatic outreach daily roster first (automation + manual paired).
 * 2) If fewer than dailyTarget (default 15) tasks exist for today, deterministically backfill
 *    up to 15 cards from the salesperson's owned, non-archived high-potential customers.
 * Preparation is idempotent and never sends any email.
 */
export async function prepareSalesWork(actor: AuthUser, requestedDay?: string) {
  const context = await calendar(actor, requestedDay);
  if (context.day !== context.today) throw ApiError.badRequest('只能同步今天的自动开发安排');
  const config = context.config;
  let prepared = 0;

  // Step 1: Sync frozen automatic outreach roster (unchanged semantics).
  if (config) {
    const roster = await lockOutreachDay(config);
    if (roster) {
      const scope = {
        projectId: config.projectId,
        campaignId: config._id,
        userId: new Types.ObjectId(actor.id),
        _id: { $in: roster.enrollmentIds },
      };
      const enrolled = await OutreachAutomationEnrollment.find(scope).select('_id customerId').lean();
      const customers = await Customer.find({
        ...ownedCustomerScope(actor),
        _id: { $in: enrolled.map((e) => e.customerId) },
      })
        .select('_id')
        .lean();
      const allowed = new Set(customers.map((c) => String(c._id)));
      const selected = new Set(enrolled.map((e) => String(e.customerId)));
      for (const customerId of selected) {
        if (!allowed.has(customerId)) continue;
        const sourceKey = `automation:${config._id}:${context.day}:${customerId}`;
        const pred = { ...taskScope(actor), sourceKey };
        try {
          const result = await SalesWorkTask.updateOne(
            pred,
            {
              $setOnInsert: {
                ...pred,
                customerId: new Types.ObjectId(customerId),
                campaignId: config._id,
                sourceKind: 'automation',
                title: '研究客户并准备针对性开发',
                reason: '自动开发今日已安排此客户，人工补充客户研究、切入点与下一步。',
                originDay: context.day,
                plannedDay: context.day,
                timezone: context.timezone,
                status: 'pending',
                version: 0,
                checks: [],
                note: '',
                nextAction: '',
                history: [event(actor, 'arranged', context.day)],
                createdAt: new Date(),
                updatedAt: new Date(),
              },
            },
            { upsert: true, runValidators: true, timestamps: false },
          );
          prepared += result.upsertedCount;
        } catch (error) {
          if ((error as { code?: number }).code !== 11000) throw error;
        }
      }
    }
  }

  // Step 2: Backfill up to dailyTarget (default 15) from owned high-potential customers.
  const dailyTarget = Math.max(context.target ?? DAILY_PRECISION_TARGET, DAILY_PRECISION_TARGET);
  const ownedIds = await Customer.distinct('_id', ownedCustomerScope(actor));
  if (!ownedIds.length) return { prepared, day: context.day, timezone: context.timezone };

  const baseScope = { ...taskScope(actor), customerId: { $in: ownedIds } };
  const todayTasks = await SalesWorkTask.find({
    ...baseScope,
    $or: [{ plannedDay: context.day }, { originDay: context.day }],
  })
    .select('customerId')
    .lean();

  const todayCustomerIds = new Set(todayTasks.map((t) => String(t.customerId)));
  const needed = dailyTarget - todayCustomerIds.size;
  if (needed <= 0) return { prepared, day: context.day, timezone: context.timezone };

  const cooldownStart = shiftDay(context.day, -PRECISION_COOLDOWN_DAYS);
  const [openTasks, recentPrecisionTasks] = await Promise.all([
    SalesWorkTask.find({ ...baseScope, status: active }).select('customerId').lean(),
    SalesWorkTask.find({
      ...baseScope,
      sourceKind: 'precision',
      originDay: { $gte: cooldownStart, $lt: context.day },
    })
      .select('customerId')
      .lean(),
  ]);

  const excludedIds = new Set<string>([
    ...todayCustomerIds,
    ...openTasks.map((t) => String(t.customerId)),
  ]);
  const recentPrecisionIds = new Set(recentPrecisionTasks.map((t) => String(t.customerId)));

  const candidates = await Customer.find({
    ...ownedCustomerScope(actor),
    _id: { $nin: [...excludedIds].map((id) => new Types.ObjectId(id)) },
    status: { $nin: TERMINAL_STATUSES },
  })
    .select('_id name company email grade status lastContactAt createdAt industry country interestedProducts')
    .lean();

  candidates.sort((a, b) => {
    const aRecent = recentPrecisionIds.has(String(a._id)) ? 1 : 0;
    const bRecent = recentPrecisionIds.has(String(b._id)) ? 1 : 0;
    if (aRecent !== bRecent) return aRecent - bRecent;

    const aEmail = a.email?.trim() ? 1 : 0;
    const bEmail = b.email?.trim() ? 1 : 0;
    if (aEmail !== bEmail) return bEmail - aEmail;

    const sDiff = statusRank(b.status) - statusRank(a.status);
    if (sDiff !== 0) return sDiff;

    const gDiff = gradeRank(b.grade) - gradeRank(a.grade);
    if (gDiff !== 0) return gDiff;

    const aLast = a.lastContactAt ? new Date(a.lastContactAt).getTime() : 0;
    const bLast = b.lastContactAt ? new Date(b.lastContactAt).getTime() : 0;
    if (aLast !== bLast) return aLast - bLast;

    return String(a._id).localeCompare(String(b._id));
  });

  const picks = candidates.slice(0, needed);
  for (const customer of picks) {
    const customerId = String(customer._id);
    const sourceKey = `precision:${context.day}:${customerId}`;
    const pred = { ...taskScope(actor), sourceKey };
    try {
      const result = await SalesWorkTask.updateOne(
        pred,
        {
          $setOnInsert: {
            ...pred,
            customerId: customer._id,
            sourceKind: 'precision',
            title: precisionTitle(customer),
            reason: precisionReason(customer),
            originDay: context.day,
            plannedDay: context.day,
            timezone: context.timezone,
            status: 'pending',
            version: 0,
            checks: [],
            note: '',
            nextAction: '',
            history: [event(actor, 'arranged', context.day)],
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        },
        { upsert: true, runValidators: true, timestamps: false },
      );
      prepared += result.upsertedCount;
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
  }

  return { prepared, day: context.day, timezone: context.timezone };
}

async function reviewCustomers(actor: AuthUser, tasks: Pick<ISalesWorkTask, 'campaignId' | 'originDay'>[]) {
  const campaigns = [...new Set(tasks.flatMap((t) => (t.campaignId ? [String(t.campaignId)] : [])))];
  if (!campaigns.length) return new Set<string>();
  const configs = await OutreachAutomationConfig.find({
    projectId: requireProjectId(actor),
    userId: actor.id,
    _id: { $in: campaigns },
  }).lean();
  for (const config of configs) await refreshOutreachDayReview(config);
  const days = await OutreachAutomationDay.find({
    projectId: requireProjectId(actor),
    $or: tasks.filter((t) => t.campaignId).map((t) => ({ campaignId: t.campaignId, day: t.originDay })),
  }).lean();
  const rows = await OutreachAutomationEnrollment.find({
    projectId: requireProjectId(actor),
    userId: actor.id,
    campaignId: { $in: campaigns },
    _id: { $in: days.flatMap((d) => d.reviewEnrollmentIds) },
  })
    .select('_id customerId')
    .lean();
  const people = new Map(rows.map((r) => [String(r._id), String(r.customerId)]));
  return new Set(days.flatMap((d) => d.reviewEnrollmentIds.map((id) => `${d.campaignId}:${d.day}:${people.get(String(id))}`)));
}
const needsReview = (held: Set<string>, task: Pick<ISalesWorkTask, 'campaignId' | 'originDay' | 'customerId'>) =>
  held.has(`${task.campaignId}:${task.originDay}:${task.customerId}`);

export async function listSalesWork(actor: AuthUser, input: SalesWorkList) {
  const context = await calendar(actor, input.day);
  const visible = await Customer.distinct('_id', ownedCustomerScope(actor));
  const base = { ...taskScope(actor), customerId: { $in: visible } };
  // A deferral changes the due day, not membership in the original daily cohort.
  const today = { ...base, $or: [{ plannedDay: context.day }, { originDay: context.day }] };
  const overdue = { ...base, plannedDay: { $lt: context.day }, status: active };
  const [totalToday, pending, inProgress, completed, overdueCount] = await Promise.all([
    SalesWorkTask.countDocuments(today),
    SalesWorkTask.countDocuments({ ...today, status: 'pending' }),
    SalesWorkTask.countDocuments({ ...today, status: 'in_progress' }),
    SalesWorkTask.countDocuments({ ...today, status: 'completed' }),
    SalesWorkTask.countDocuments(overdue),
  ]);
  const query: Record<string, unknown> =
    input.view === 'overdue'
      ? overdue
      : input.view === 'completed'
        ? { ...base, completedDay: context.day, status: 'completed' }
        : input.view === 'history'
          ? { ...base, $or: [{ plannedDay: { $lte: context.day } }, { originDay: { $lte: context.day } }] }
          : { ...today };
  if (input.search) {
    const pattern = new RegExp(escapeRegExp(input.search), 'i');
    const matches = await Customer.distinct('_id', { ...ownedCustomerScope(actor), $or: [{ name: pattern }, { company: pattern }] });
    query.$and = [{ $or: [{ title: pattern }, { customerId: { $in: matches } }] }];
  }
  const [rows, total] = await Promise.all([
    SalesWorkTask.find(query).sort({ plannedDay: 1, createdAt: 1, _id: 1 }).skip((input.page - 1) * LIMIT).limit(LIMIT).lean(),
    SalesWorkTask.countDocuments(query),
  ]);
  const rowCustomerIds = rows.map((r) => r.customerId);
  const projectId = requireProjectId(actor);
  const [people, held, letterCustomerIds, quoteCustomerIds] = await Promise.all([
    Customer.find({ ...ownedCustomerScope(actor), _id: { $in: rowCustomerIds } })
      .select('name company country industry grade status email timezone')
      .lean(),
    rows.length ? reviewCustomers(actor, rows) : Promise.resolve(new Set<string>()),
    rowCustomerIds.length
      ? DevelopmentLetter.distinct('customerId', { projectId, customerId: { $in: rowCustomerIds } })
      : Promise.resolve([]),
    rowCustomerIds.length
      ? Quotation.distinct('customerId', { projectId, customerId: { $in: rowCustomerIds } })
      : Promise.resolve([]),
  ]);
  const names = new Map(people.map((c) => [String(c._id), c]));
  const hasLettersSet = new Set(letterCustomerIds.map((id) => String(id)));
  const hasQuotesSet = new Set(quoteCustomerIds.map((id) => String(id)));
  return {
    day: context.day,
    timezone: context.timezone,
    target: context.target,
    items: rows.map((r) => {
      const c = names.get(String(r.customerId));
      const rev = needsReview(held, r);
      const cid = String(r.customerId);
      const mission = classifyCoopMission({
        status: c?.status,
        email: c?.email,
        hasLetters: hasLettersSet.has(cid),
        quotationsCount: hasQuotesSet.has(cid) ? 1 : 0,
        sourceKind: r.sourceKind,
        reviewRequired: rev,
      });
      return {
        ...taskDto(r),
        reviewRequired: rev,
        customer: {
          name: c?.name ?? '',
          company: c?.company ?? '',
          country: c?.country ?? '',
          industry: c?.industry ?? '',
          grade: c?.grade ?? '',
          status: c?.status ?? 'pending',
          hasEmail: Boolean(c?.email?.trim()),
          isGenericEmail: isGenericMailbox(c?.email),
          mission,
          timezone: c?.timezone ?? '',
        },
      };
    }),
    total,
    page: input.page,
    limit: LIMIT,
    stats: { total: totalToday, pending, inProgress, completed, overdue: overdueCount },
  };
}

export async function getSalesWork(id: string, actor: AuthUser) {
  const { task, customer } = await taskOrThrow(id, actor);
  const [held, letters, recentFollowUps, quotations, latestAnalysis] = await Promise.all([
    reviewCustomers(actor, [task]),
    DevelopmentLetter.find({ projectId: task.projectId, customerId: task.customerId })
      .sort({ createdAt: -1 })
      .limit(8)
      .select('_id status sentAt scheduledAt createdAt outreachStep channel subject automationCampaignId')
      .lean(),
    FollowUp.find({ projectId: task.projectId, customerId: task.customerId })
      .sort({ followUpAt: -1, createdAt: -1 })
      .limit(5)
      .select('_id method result content followUpAt nextFollowUpAt')
      .lean(),
    Quotation.find({ projectId: task.projectId, customerId: task.customerId })
      .sort({ createdAt: -1 })
      .limit(5)
      .select('_id quotationNo status totalAmount currency createdAt')
      .lean(),
    task.analysisId
      ? AgentCustomerAnalysis.findOne({
          _id: task.analysisId,
          projectId: task.projectId,
          userId: new Types.ObjectId(actor.id),
          customerId: task.customerId,
        }).lean()
      : AgentCustomerAnalysis.findOne({
          projectId: task.projectId,
          userId: new Types.ObjectId(actor.id),
          customerId: task.customerId,
        })
          .sort({ createdAt: -1 })
          .lean(),
  ]);

  const automationLetters = task.campaignId
    ? letters.filter((l) => String(l.automationCampaignId ?? '') === String(task.campaignId))
    : letters.filter((l) => Boolean(l.automationCampaignId));

  const reviewRequired = needsReview(held, task);
  const isGenericEmail = isGenericMailbox(customer.email);
  const mission = classifyCoopMission({
    status: customer.status,
    email: customer.email,
    hasLetters: letters.length > 0,
    quotationsCount: quotations.length,
    sourceKind: task.sourceKind,
    reviewRequired,
  });
  const coop = buildCoopGuidance({
    mission,
    isGenericEmail,
    email: customer.email,
    automationLetters: automationLetters.map((l) => ({ status: l.status, step: l.outreachStep ?? null })),
    totalLetters: letters.length,
    quotationsCount: quotations.length,
    reviewRequired,
  });

  return {
    task: { ...taskDto(task, true), reviewRequired },
    customer: {
      id: customer.id,
      name: customer.name,
      company: customer.company ?? '',
      email: customer.email ?? '',
      isGenericEmail,
      mission,
      coop,
      phone: customer.phone ?? '',
      title: customer.title ?? '',
      website: customer.website ?? '',
      industry: customer.industry ?? '',
      country: customer.country ?? '',
      timezone: customer.timezone ?? '',
      grade: customer.grade ?? '',
      whatsapp: customer.whatsapp ?? '',
      linkedin: customer.linkedin ?? '',
      interestedProducts: customer.interestedProducts ?? '',
      expectedQuantity: customer.expectedQuantity ?? '',
      targetPrice: customer.targetPrice ?? '',
      moq: customer.moq ?? '',
      requirementNotes: customer.requirementNotes ?? '',
      notes: customer.notes ?? '',
      alternateContacts: (customer.alternateContacts ?? []).slice(0, 5).map((c) => ({
        name: c.name ?? '',
        email: c.email,
        title: c.title ?? '',
        roleCategory: c.roleCategory ?? 'other',
      })),
      lastContactAt: customer.lastContactAt ?? null,
      status: customer.status,
      quotations: quotations.map((q) => ({
        id: String(q._id),
        quotationNo: q.quotationNo,
        status: q.status,
        totalAmount: q.totalAmount,
        currency: q.currency,
        createdAt: q.createdAt,
      })),
      recentLetters: letters.map((l) => ({
        id: String(l._id),
        subject: l.subject ?? '',
        status: l.status,
        at: l.sentAt ?? l.scheduledAt ?? l.createdAt,
        step: l.outreachStep ?? null,
        channel: l.channel,
        isAutomation: Boolean(l.automationCampaignId),
      })),
      recentFollowUps: recentFollowUps.map((f) => ({
        id: String(f._id),
        method: f.method,
        result: f.result,
        content: f.content,
        followUpAt: f.followUpAt,
        nextFollowUpAt: f.nextFollowUpAt ?? null,
      })),
      latestAnalysis: latestAnalysis
        ? {
            id: String(latestAnalysis._id),
            createdAt: latestAnalysis.createdAt,
            outreachStep: latestAnalysis.outreachStep ?? null,
            facts: latestAnalysis.facts.slice(0, 5).map((f) => ({ text: f.text })),
            gaps: latestAnalysis.gaps.slice(0, 5).map((g) => ({ text: g.text })),
            recommendations: latestAnalysis.recommendations.slice(0, 5).map((r) => ({ text: r.text })),
            emailDraft: latestAnalysis.emailDraft
              ? { subject: latestAnalysis.emailDraft.subject, bodyText: latestAnalysis.emailDraft.bodyText }
              : null,
          }
        : null,
    },
    automation: automationLetters.map((l) => ({
      id: String(l._id),
      status: l.status,
      at: l.sentAt ?? l.scheduledAt ?? l.createdAt,
      step: l.outreachStep ?? null,
      channel: l.channel,
    })),
  };
}

/** Complete and create the next dated task atomically. Research never simulates contact. */
export async function updateSalesWork(id: string, input: UpdateSalesWork, actor: AuthUser) {
  const initial = await taskOrThrow(id, actor);
  const requestHash = hash(input);
  const repeat = initial.task.history.find((h) => h.requestKey === input.requestKey);
  if (repeat) {
    if (repeat.requestHash !== requestHash) throw ApiError.conflict('请求标识已用于其他操作');
    return { task: taskDto(initial.task, true), idempotent: true };
  }
  let result: SalesWorkTaskDocument | undefined;
  let idempotent = false;
  await SalesWorkTask.db.transaction(async (session) => {
    const { task } = await taskOrThrow(id, actor, session);
    const replay = task.history.find((h) => h.requestKey === input.requestKey);
    if (replay) {
      if (replay.requestHash !== requestHash) throw ApiError.conflict('请求标识已用于其他操作');
      result = task;
      idempotent = true;
      return;
    }
    if (task.version !== input.expectedVersion) throw ApiError.conflict('这项任务已被更新，请重新加载后再保存');
    if (task.status === 'completed') throw ApiError.conflict('任务已经完成，不能覆盖原成果');
    const note = input.note ?? task.note;
    const nextAction = input.nextAction ?? task.nextAction;
    const nextDay = input.nextDay === undefined ? task.nextDay : (input.nextDay ?? undefined);
    const today = dayIn(task.timezone);
    if (input.action === 'complete' && !note.trim()) throw ApiError.badRequest('请先记录这轮人工开发的实际成果');
    if (input.action === 'defer' && (!note.trim() || !nextDay || nextDay <= today)) {
      throw ApiError.badRequest('请填写延期原因并选择以后的日期');
    }
    if (input.action === 'complete' && nextDay && (!nextAction.trim() || nextDay <= today)) {
      throw ApiError.badRequest('请填写下一步，并选择以后的日期');
    }
    if (input.analysisId) {
      const analysis = await AgentCustomerAnalysis.findOne({
        _id: input.analysisId,
        projectId: task.projectId,
        userId: new Types.ObjectId(actor.id),
        customerId: task.customerId,
      }).session(session);
      if (!analysis) throw ApiError.notFound('AI 研究结果不存在或不属于当前客户');
      task.analysisId = analysis._id;
    }
    task.note = note;
    task.checks = input.checks ?? task.checks;
    task.nextAction = nextAction;
    task.nextDay = nextDay;
    if (input.action === 'complete') {
      task.status = 'completed';
      task.completedAt = new Date();
      task.completedDay = today;
    } else if (input.action === 'defer') {
      task.plannedDay = nextDay!;
      task.status = 'pending';
      task.nextDay = undefined;
    } else task.status = 'in_progress';
    task.version++;
    task.history.push({
      ...event(actor, input.action, task.plannedDay, note),
      checks: [...task.checks],
      nextAction,
      nextDay,
      requestKey: input.requestKey,
      requestHash,
    });
    await task.save({ session });
    if (input.action === 'complete' && nextDay) {
      await SalesWorkTask.create(
        [
          {
            projectId: task.projectId,
            customerId: task.customerId,
            assignedTo: task.assignedTo,
            sourceKey: `next:${task._id}:${input.expectedVersion}`,
            sourceKind: 'next_step',
            sourceTaskId: task._id,
            campaignId: task.campaignId,
            title: nextAction,
            reason: '来自上一轮人工开发记录的下一步安排。',
            originDay: nextDay,
            plannedDay: nextDay,
            timezone: task.timezone,
            history: [event(actor, 'arranged', nextDay, note)],
          },
        ],
        { session },
      );
    }
    result = task;
  });
  return { task: taskDto(result!, true), idempotent };
}
