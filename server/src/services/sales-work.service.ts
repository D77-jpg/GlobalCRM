import { createHash } from 'node:crypto';
import { Types, type ClientSession } from 'mongoose';
import { Customer, DevelopmentLetter, AgentCustomerAnalysis, FollowUp, Product, Project, Quotation } from '../models';
import { createFollowUp } from './followup.service';
import { SalesWorkTask, type ISalesWorkTask, type SalesWorkTaskDocument, type SalesWorkEvent } from '../models/SalesWorkTask';
import { OutreachAutomationConfig, OutreachAutomationDay, OutreachAutomationEnrollment } from '../models/OutreachAutomation';
import { lockOutreachDay, outreachDayLimit, refreshOutreachDayReview } from './outreach-daily-roster';
import { dayIn } from './outreach-timezone';
import { customerScope, requireProjectId } from '../utils/access';
import { ApiError } from '../utils/ApiError';
import { escapeRegExp } from '../utils/text';
import type { AuthUser } from '../types/express';
import type { SalesWorkList, SalesWorkSynergyAction, UpdateSalesWork } from '../validators/sales-work.validator';

const LIMIT = 20;
const DAILY_PRECISION_TARGET = 15;
const PRECISION_COOLDOWN_DAYS = 7;
const AUTO_COOLING_OFF_DAYS = 45;
const CURATED_FOCUS_TAGS = new Set([
  '支持小单试销',
  '环保与品质认证',
  '快速打样',
  '定制印字与工艺',
  '稳定交期',
  '价格敏感/阶梯价',
]);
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
export type SalesWorkVisualTheme = 'packaging' | 'industrial' | 'lifestyle' | 'general';

export interface SalesWorkVisualBackdrop {
  kind: 'product' | 'project' | 'theme';
  theme: SalesWorkVisualTheme;
  variant: number;
  imageUrl?: string;
  productName?: string;
}

function stableVariantIndex(seed: string, modulo = 15): number {
  let acc = 0;
  for (let i = 0; i < seed.length; i += 1) {
    acc = (acc * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return acc % modulo;
}

export function classifyVisualTheme(params: {
  brandKey?: string;
  projectName?: string;
  projectIndustry?: string;
  customerIndustry?: string;
  interestedProducts?: string;
}): SalesWorkVisualTheme {
  const bk = (params.brandKey ?? '').toLowerCase();
  if (bk === 'genesis') return 'packaging';
  if (bk === 'ironhue') return 'industrial';
  if (bk === 'velaturo') return 'lifestyle';

  const haystack = [
    params.interestedProducts,
    params.customerIndustry,
    params.projectIndustry,
    params.projectName,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (/(pack|bag|box|pouch|gift|tote|retail|carton|包装|礼盒|礼袋|帆布|纸袋|购物袋|手提袋)/.test(haystack)) {
    return 'packaging';
  }
  if (/(metal|hardware|cnc|steel|tool|machin|bolt|fastener|industrial|iron|cast|mold|auto\s*part|五金|机械|工业|金属|零件|铸造|模具|精密)/.test(haystack)) {
    return 'industrial';
  }
  if (/(textile|fabric|apparel|fashion|home|ceramic|cosmetic|beauty|furniture|linen|cloth|garment|knit|服装|家居|织物|面料|美妆|饰品|日用|纺织)/.test(haystack)) {
    return 'lifestyle';
  }
  return 'general';
}

function tokenizeMatchText(text?: string): string[] {
  if (!text) return [];
  return text
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fa5]+/)
    .filter((w) => w.length >= 2);
}

export function resolveVisualBackdrop(params: {
  project?: {
    name?: string;
    industry?: string;
    coverImage?: string;
    brandProfile?: { brandKey?: string };
  } | null;
  customer: {
    id?: string;
    industry?: string;
    interestedProducts?: string;
  };
  productsWithImages: { name: string; category?: string; imageUrl?: string }[];
}): SalesWorkVisualBackdrop {
  const theme = classifyVisualTheme({
    brandKey: params.project?.brandProfile?.brandKey,
    projectName: params.project?.name,
    projectIndustry: params.project?.industry,
    customerIndustry: params.customer.industry,
    interestedProducts: params.customer.interestedProducts,
  });
  const seed = `${params.customer.id ?? ''}:${params.customer.interestedProducts ?? ''}:${params.customer.industry ?? ''}`;
  const variant = stableVariantIndex(seed || theme, 15);

  const validProducts = params.productsWithImages.filter(
    (p) => typeof p.imageUrl === 'string' && p.imageUrl.trim().length > 0,
  );
  const buyerTokens = tokenizeMatchText(
    [params.customer.interestedProducts, params.customer.industry].filter(Boolean).join(' '),
  );

  // Tier 1: Exact/keyword-matched real product image from this project's Product catalog
  if (validProducts.length > 0 && buyerTokens.length > 0) {
    let best: (typeof validProducts)[number] | null = null;
    let bestScore = 0;
    for (const p of validProducts) {
      const pText = `${p.name} ${p.category ?? ''}`.toLowerCase();
      let score = 0;
      for (const tok of buyerTokens) {
        if (pText.includes(tok)) score += tok.length >= 4 ? 2 : 1;
      }
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }
    if (best && bestScore > 0) {
      return { kind: 'product', theme, variant, imageUrl: best.imageUrl, productName: best.name };
    }
  }

  // Tier 2: Project's custom uploaded coverImage from Project Settings
  const coverImage = params.project?.coverImage?.trim();
  if (coverImage) {
    return { kind: 'project', theme, variant, imageUrl: coverImage };
  }

  // Tier 2b: Project has active product photos — distribute distinctly across customers
  if (validProducts.length > 0) {
    const picked = validProducts[stableVariantIndex(seed || '0', validProducts.length)];
    return { kind: 'product', theme, variant, imageUrl: picked.imageUrl, productName: picked.name };
  }

  // Tier 3: Industry-matched multi-variant built-in editorial backdrop
  return { kind: 'theme', theme, variant };
}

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

const COUNTRY_TIMEZONE_FALLBACK: Record<string, string> = {
  us: 'America/New_York',
  usa: 'America/New_York',
  'united states': 'America/New_York',
  '美国': 'America/New_York',
  ca: 'America/Toronto',
  canada: 'America/Toronto',
  '加拿大': 'America/Toronto',
  uk: 'Europe/London',
  gb: 'Europe/London',
  'united kingdom': 'Europe/London',
  '英国': 'Europe/London',
  de: 'Europe/Berlin',
  germany: 'Europe/Berlin',
  '德国': 'Europe/Berlin',
  fr: 'Europe/Paris',
  france: 'Europe/Paris',
  '法国': 'Europe/Paris',
  es: 'Europe/Madrid',
  spain: 'Europe/Madrid',
  '西班牙': 'Europe/Madrid',
  it: 'Europe/Rome',
  italy: 'Europe/Rome',
  '意大利': 'Europe/Rome',
  nl: 'Europe/Amsterdam',
  netherlands: 'Europe/Amsterdam',
  '荷兰': 'Europe/Amsterdam',
  se: 'Europe/Stockholm',
  sweden: 'Europe/Stockholm',
  '瑞典': 'Europe/Stockholm',
  ch: 'Europe/Zurich',
  switzerland: 'Europe/Zurich',
  '瑞士': 'Europe/Zurich',
  be: 'Europe/Brussels',
  belgium: 'Europe/Brussels',
  '比利时': 'Europe/Brussels',
  at: 'Europe/Vienna',
  austria: 'Europe/Vienna',
  '奥地利': 'Europe/Vienna',
  pl: 'Europe/Warsaw',
  poland: 'Europe/Warsaw',
  '波兰': 'Europe/Warsaw',
  dk: 'Europe/Copenhagen',
  denmark: 'Europe/Copenhagen',
  '丹麦': 'Europe/Copenhagen',
  no: 'Europe/Oslo',
  norway: 'Europe/Oslo',
  '挪威': 'Europe/Oslo',
  jp: 'Asia/Tokyo',
  japan: 'Asia/Tokyo',
  '日本': 'Asia/Tokyo',
  kr: 'Asia/Seoul',
  'south korea': 'Asia/Seoul',
  '韩国': 'Asia/Seoul',
  au: 'Australia/Sydney',
  australia: 'Australia/Sydney',
  '澳大利亚': 'Australia/Sydney',
  nz: 'Pacific/Auckland',
  'new zealand': 'Pacific/Auckland',
  '新西兰': 'Pacific/Auckland',
  sg: 'Asia/Singapore',
  singapore: 'Asia/Singapore',
  '新加坡': 'Asia/Singapore',
  ae: 'Asia/Dubai',
  uae: 'Asia/Dubai',
  '阿联酋': 'Asia/Dubai',
  sa: 'Asia/Riyadh',
  'saudi arabia': 'Asia/Riyadh',
  '沙特': 'Asia/Riyadh',
  br: 'America/Sao_Paulo',
  brazil: 'America/Sao_Paulo',
  '巴西': 'America/Sao_Paulo',
  mx: 'America/Mexico_City',
  mexico: 'America/Mexico_City',
  '墨西哥': 'America/Mexico_City',
  cl: 'America/Santiago',
  chile: 'America/Santiago',
  '智利': 'America/Santiago',
  cn: 'Asia/Shanghai',
  china: 'Asia/Shanghai',
  '中国': 'Asia/Shanghai',
};

export function buyerLocalClockServer(timezone?: string, country?: string): {
  timezone: string;
  localTime: string;
  isWorkingNow: boolean;
} {
  const direct = (timezone ?? '').trim();
  const byCountry = COUNTRY_TIMEZONE_FALLBACK[(country ?? '').trim().toLowerCase()] ?? '';
  const tz = direct || byCountry;
  if (!tz) return { timezone: '', localTime: '', isWorkingNow: false };
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
    const hourRaw = Number(parts.find((p) => p.type === 'hour')?.value ?? 'NaN');
    const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
    if (Number.isNaN(hourRaw)) return { timezone: tz, localTime: '', isWorkingNow: false };
    const hour = hourRaw === 24 ? 0 : hourRaw;
    const isWeekday = weekday !== 'Sat' && weekday !== 'Sun';
    return {
      timezone: tz,
      localTime: `${String(hour).padStart(2, '0')}:${minute}`,
      isWorkingNow: isWeekday && hour >= 9 && hour < 18,
    };
  } catch {
    return { timezone: tz, localTime: '', isWorkingNow: false };
  }
}

export interface SalesWorkAutoProgress {
  currentStep: number;
  totalSteps: number;
  latestStatus: string;
  daysSinceLast: number | null;
  nextRunAt: Date | null;
  paused: boolean;
  pausedReason: string;
  timingHint: string;
}

export interface SalesWorkTrustAsset {
  id: string;
  kind: 'proof' | 'offer' | 'product';
  label: string;
  text: string;
}

function buildAutoProgress(params: {
  outreachStep?: number;
  outreachLastAt?: Date | null;
  lastContactAt?: Date | null;
  automationLetters: { status: string; step: number | null; at?: Date | null }[];
  enrollment?: {
    status: string;
    currentStep?: number;
    nextRunAt?: Date | null;
    lastSentAt?: Date | null;
    pausedReason?: string;
  } | null;
}): SalesWorkAutoProgress {
  const latestAuto = params.automationLetters[0];
  const stepFromLetters = params.automationLetters.reduce((max, l) => Math.max(max, l.step ?? 0), 0);
  const currentStep = Math.min(
    3,
    Math.max(stepFromLetters, params.outreachStep ?? 0, params.enrollment?.currentStep ?? 0),
  );
  const lastAt =
    latestAuto?.at ?? params.enrollment?.lastSentAt ?? params.outreachLastAt ?? params.lastContactAt ?? null;
  const daysSinceLast = lastAt
    ? Math.max(0, Math.floor((Date.now() - new Date(lastAt).getTime()) / 86_400_000))
    : null;
  const paused = params.enrollment?.status === 'paused';
  const pausedReason = params.enrollment?.pausedReason ?? '';
  const latestStatus = paused
    ? 'paused'
    : latestAuto?.status ?? params.enrollment?.status ?? (currentStep > 0 ? 'sent' : 'not_started');

  let timingHint = '尚未发出自动开发信，可以先核对联系人或结合卖点人工跟进。';
  if (paused) {
    timingHint = pausedReason
      ? `自动开发已暂停（${pausedReason}）。`
      : '自动开发已暂停，目前由人工直接跟进。';
  } else if (latestAuto?.status === 'draft') {
    timingHint = `第 ${Math.max(1, currentStep)} 封草稿待审核，确认后即可发送。`;
  } else if (currentStep >= 3) {
    timingHint = '3 封自动开发信均已发出，建议通过社媒或电话确认意向，不对口可直接停止跟进。';
  } else if (currentStep > 0) {
    if (daysSinceLast !== null && daysSinceLast >= 1) {
      timingHint = `第 ${currentStep} 封发出已 ${daysSinceLast} 天暂未回复，现在发 WhatsApp 或 LinkedIn 提醒最合适。`;
    } else {
      timingHint = `第 ${currentStep} 封刚发出，可先在 LinkedIn 浏览对方资料，明天再轻提醒查收。`;
    }
  }

  return {
    currentStep,
    totalSteps: 3,
    latestStatus,
    daysSinceLast,
    nextRunAt: params.enrollment?.nextRunAt ?? null,
    paused,
    pausedReason,
    timingHint,
  };
}

function buildTrustAssets(params: {
  project?: {
    moq?: string;
    brandProfile?: {
      approvedProofBlocks?: { id: string; slot?: string; label: string; text: string; enabled?: boolean }[];
      approvedOffers?: { id: string; label: string; actionText: string; enabled?: boolean }[];
    };
  } | null;
  products: { _id: Types.ObjectId; name: string; category?: string; moq?: string; leadTime?: string }[];
}): SalesWorkTrustAsset[] {
  const assets: SalesWorkTrustAsset[] = [];
  for (const block of params.project?.brandProfile?.approvedProofBlocks ?? []) {
    if (block.enabled === false) continue;
    if (!block.text?.trim()) continue;
    assets.push({
      id: `proof:${block.id}`,
      kind: 'proof',
      label: block.label?.trim() || '实力证明',
      text: block.text.trim(),
    });
    if (assets.length >= 3) break;
  }
  for (const offer of params.project?.brandProfile?.approvedOffers ?? []) {
    if (offer.enabled === false) continue;
    if (!offer.actionText?.trim()) continue;
    assets.push({
      id: `offer:${offer.id}`,
      kind: 'offer',
      label: offer.label?.trim() || '可提供支持',
      text: offer.actionText.trim(),
    });
    if (assets.length >= 5) break;
  }
  for (const p of params.products) {
    const meta = [p.moq ? `MOQ ${p.moq}` : '', p.leadTime ? `交期 ${p.leadTime}` : '']
      .filter(Boolean)
      .join(' · ');
    assets.push({
      id: `product:${String(p._id)}`,
      kind: 'product',
      label: p.name,
      text: meta ? `${p.name}（${meta}）` : p.name,
    });
    if (assets.length >= 6) break;
  }
  return assets;
}

function buildCoopGuidance(params: {
  mission: SalesWorkCoopMission;
  isGenericEmail: boolean;
  email?: string;
  automationLetters: { status: string; step: number | null }[];
  totalLetters: number;
  quotationsCount: number;
  quoteStaleDays?: number | null;
  reviewRequired: boolean;
  autoPaused?: boolean;
}): { autoSummary: string; humanGuidance: string } {
  const latestAuto = params.automationLetters[0];
  const latestStatusLabel = latestAuto
    ? latestAuto.status === 'sent' || latestAuto.status === 'opened'
      ? '已发出'
      : latestAuto.status === 'draft'
        ? '草稿待审'
        : latestAuto.status
    : '';
  const autoSummary = params.autoPaused
    ? '自动开发已暂停，避免与人工跟进撞车。'
    : params.reviewRequired
      ? '自动开发触发复核提醒，已暂缓自动发送，等待人工确认。'
      : latestAuto
        ? `自动开发已推进至第 ${latestAuto.step ?? 1} 封（${latestStatusLabel}），按计划跟进中。`
        : params.totalLetters > 0
          ? `已有 ${params.totalLetters} 封往来邮件记录。`
          : !params.email?.trim()
            ? '缺少联系邮箱，暂无法发送自动开发邮件。'
            : params.isGenericEmail
              ? '当前为公共邮箱，建议先找到采购负责人直连邮箱。'
              : '尚未进入自动开发队列。';

  if (params.mission === 'closing') {
    return {
      autoSummary,
      humanGuidance:
        params.quotationsCount > 0
          ? params.quoteStaleDays && params.quoteStaleDays >= 3
            ? `报价已发出 ${params.quoteStaleDays} 天未更新，建议今天发消息确认预算与打样安排。`
            : `已有 ${params.quotationsCount} 份关联报价，建议直接推进报价确认、打样与交期沟通。`
          : '客户意向较高，建议直接推进核价、打样或具体规格确认。',
    };
  }
  if (params.mission === 'gatekeeper') {
    return {
      autoSummary,
      humanGuidance: !params.email?.trim()
        ? '建议去官网或 LinkedIn 找到采购负责人，并在下方补录直连联系方式。'
        : '当前为 info/sales 公共邮箱，建议找到采购负责人直连邮箱或再加一位老板/品牌负责人。',
    };
  }
  if (params.mission === 'cross_channel') {
    const hasSentEmail =
      params.automationLetters.some((l) => l.status === 'sent' || l.status === 'opened') || params.totalLetters > 0;
    return {
      autoSummary,
      humanGuidance: hasSentEmail
        ? '开发邮件已触达，建议趁客户上班时间通过 WhatsApp、LinkedIn、Instagram 或简短电话提醒查收。'
        : '尚未发出开发信，建议先做官网背调，或去 Instagram / Facebook / LinkedIn 关注互动破冰。',
    };
  }
  return {
    autoSummary,
    humanGuidance: '重点潜在客户，建议结合产品实拍、小单试销或免费寄样切入沟通。',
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
  if (HIGH_INTENT_STATUSES.has(customer.status ?? '')) return '高意向客户 · 推进报价与成单';
  if (!customer.email?.trim() || isGenericMailbox(customer.email)) return '找采购负责人并补录联系方式';
  if (customer.status === 'contacted') return '社媒与电话跟进 · 提醒查看邮件';
  return '重点客户跟进 · 结合卖点切入';
}

function precisionReason(customer: { email?: string; grade?: string; status?: string; industry?: string }): string {
  const parts: string[] = [];
  if (customer.grade?.trim()) parts.push(`${customer.grade.trim()} 级重点客户`);
  if (HIGH_INTENT_STATUSES.has(customer.status ?? '')) {
    parts.push('高意向阶段，优先推进报价与寄样');
  } else if (!customer.email?.trim()) {
    parts.push('缺少主邮箱，需找到采购联系人');
  } else if (isGenericMailbox(customer.email)) {
    parts.push('当前为公共邮箱，建议找采购负责人直连邮箱');
  } else if (customer.status === 'contacted') {
    parts.push('已有邮件触达，适合社媒或电话跟进');
  } else {
    parts.push('高潜客户，适合结合样品或实拍切入');
  }
  if (customer.industry?.trim()) parts.push(`行业：${customer.industry.trim()}`);
  return parts.join(' · ');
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

  const candidatesRaw = await Customer.find({
    ...ownedCustomerScope(actor),
    _id: { $nin: [...excludedIds].map((id) => new Types.ObjectId(id)) },
    status: { $nin: TERMINAL_STATUSES },
  })
    .select('_id name company email grade status lastContactAt createdAt industry country interestedProducts outreachStep outreachLastAt outreachRepliedAt outreachAbandonedAt letterCount')
    .lean();

  const coolingCutoff = Date.now() - AUTO_COOLING_OFF_DAYS * 86_400_000;
  const candidates = candidatesRaw.filter((c) => {
    if (HIGH_INTENT_STATUSES.has(c.status ?? '')) return true;
    if (c.outreachAbandonedAt && new Date(c.outreachAbandonedAt).getTime() >= coolingCutoff) {
      return false;
    }
    const touches = Math.max(c.outreachStep ?? 0, c.letterCount ?? 0);
    const lastTouch = c.outreachLastAt ?? c.lastContactAt;
    if (touches >= 3 && !c.outreachRepliedAt && lastTouch && new Date(lastTouch).getTime() >= coolingCutoff) {
      return false;
    }
    return true;
  });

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
  const [people, held, letterCustomerIds, quoteRows] = await Promise.all([
    Customer.find({ ...ownedCustomerScope(actor), _id: { $in: rowCustomerIds } })
      .select('name company country industry grade status email timezone outreachStep outreachLastAt lastContactAt tags')
      .lean(),
    rows.length ? reviewCustomers(actor, rows) : Promise.resolve(new Set<string>()),
    rowCustomerIds.length
      ? DevelopmentLetter.distinct('customerId', { projectId, customerId: { $in: rowCustomerIds } })
      : Promise.resolve([]),
    rowCustomerIds.length
      ? Quotation.find({ projectId, customerId: { $in: rowCustomerIds } })
          .sort({ createdAt: -1 })
          .select('customerId status createdAt')
          .lean()
      : Promise.resolve([]),
  ]);
  const names = new Map(people.map((c) => [String(c._id), c]));
  const hasLettersSet = new Set(letterCustomerIds.map((id) => String(id)));
  const latestQuoteByCustomer = new Map<string, { status: string; createdAt: Date }>();
  for (const q of quoteRows) {
    const cid = String(q.customerId);
    if (!latestQuoteByCustomer.has(cid)) {
      latestQuoteByCustomer.set(cid, { status: q.status, createdAt: q.createdAt });
    }
  }

  const mappedItems = rows.map((r, idx) => {
    const c = names.get(String(r.customerId));
    const rev = needsReview(held, r);
    const cid = String(r.customerId);
    const latestQuote = latestQuoteByCustomer.get(cid);
    const quoteStaleDays =
      latestQuote && ['sent', 'draft'].includes(latestQuote.status)
        ? Math.max(0, Math.floor((Date.now() - new Date(latestQuote.createdAt).getTime()) / 86_400_000))
        : null;
    const mission = classifyCoopMission({
      status: c?.status,
      email: c?.email,
      hasLetters: hasLettersSet.has(cid),
      quotationsCount: latestQuote ? 1 : 0,
      sourceKind: r.sourceKind,
      reviewRequired: rev,
    });
    const clock = buyerLocalClockServer(c?.timezone, c?.country);
    const lastTouchAt = c?.outreachLastAt ?? c?.lastContactAt ?? null;
    const daysSinceLastLetter = lastTouchAt
      ? Math.max(0, Math.floor((Date.now() - new Date(lastTouchAt).getTime()) / 86_400_000))
      : null;
    return {
      idx,
      item: {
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
          timezone: clock.timezone || c?.timezone || '',
          localTime: clock.localTime,
          isWorkingNow: clock.isWorkingNow,
          autoStep: c?.outreachStep ?? 0,
          daysSinceLastLetter,
          quoteStaleDays,
          focusTags: (c?.tags ?? []).slice(0, 6),
        },
      },
    };
  });

  if (input.view === 'today' && !input.search && input.page === 1) {
    const priorityTier = (entry: (typeof mappedItems)[number]) => {
      const cust = entry.item.customer;
      const isHotBuyer = HIGH_INTENT_STATUSES.has(cust.status) || cust.quoteStaleDays !== null;
      if (isHotBuyer) return 1;
      if (cust.mission === 'cross_channel' && cust.isWorkingNow) return 2;
      if (cust.mission === 'cross_channel' || (cust.mission === 'bespoke' && gradeRank(cust.grade) >= 2)) return 3;
      if (cust.mission === 'gatekeeper' || cust.mission === 'closing') return 4;
      return 5;
    };
    mappedItems.sort((a, b) => {
      const tierDiff = priorityTier(a) - priorityTier(b);
      if (tierDiff !== 0) return tierDiff;
      const workDiff = Number(b.item.customer.isWorkingNow) - Number(a.item.customer.isWorkingNow);
      if (workDiff !== 0) return workDiff;
      const gDiff = gradeRank(b.item.customer.grade) - gradeRank(a.item.customer.grade);
      if (gDiff !== 0) return gDiff;
      const emailDiff = Number(b.item.customer.hasEmail) - Number(a.item.customer.hasEmail);
      if (emailDiff !== 0) return emailDiff;
      return a.idx - b.idx;
    });
  }

  return {
    day: context.day,
    timezone: context.timezone,
    target: context.target,
    items: mappedItems.map((m) => m.item),
    total,
    page: input.page,
    limit: LIMIT,
    stats: { total: totalToday, pending, inProgress, completed, overdue: overdueCount },
  };
}

export async function getSalesWork(id: string, actor: AuthUser) {
  const { task, customer } = await taskOrThrow(id, actor);
  const [held, letters, recentFollowUps, quotations, latestAnalysis, projectDoc, activeProducts, enrollment] = await Promise.all([
    reviewCustomers(actor, [task]),
    DevelopmentLetter.find({ projectId: task.projectId, customerId: task.customerId })
      .sort({ createdAt: -1 })
      .limit(8)
      .select('_id status sentAt scheduledAt createdAt outreachStep channel subject automationCampaignId')
      .lean(),
    FollowUp.find({ projectId: task.projectId, customerId: task.customerId })
      .sort({ followUpAt: -1, createdAt: -1 })
      .limit(8)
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
    Project.findById(task.projectId)
      .select('name industry moq coverImage brandProfile.brandKey brandProfile.approvedProofBlocks brandProfile.approvedOffers')
      .lean(),
    Product.find({
      projectId: task.projectId,
      status: 'active',
    })
      .sort({ updatedAt: -1 })
      .limit(30)
      .select('name category imageUrl moq leadTime')
      .lean(),
    OutreachAutomationEnrollment.findOne({
      projectId: task.projectId,
      customerId: task.customerId,
    })
      .sort({ updatedAt: -1 })
      .select('status currentStep nextRunAt lastSentAt pausedReason')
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
  const latestQuote = quotations[0];
  const quoteStaleDays =
    latestQuote && ['sent', 'draft'].includes(latestQuote.status)
      ? Math.max(0, Math.floor((Date.now() - new Date(latestQuote.createdAt).getTime()) / 86_400_000))
      : null;
  const autoProgress = buildAutoProgress({
    outreachStep: customer.outreachStep,
    outreachLastAt: customer.outreachLastAt,
    lastContactAt: customer.lastContactAt,
    automationLetters: automationLetters.map((l) => ({
      status: l.status,
      step: l.outreachStep ?? null,
      at: l.sentAt ?? l.scheduledAt ?? l.createdAt,
    })),
    enrollment,
  });
  const coop = buildCoopGuidance({
    mission,
    isGenericEmail,
    email: customer.email,
    automationLetters: automationLetters.map((l) => ({ status: l.status, step: l.outreachStep ?? null })),
    totalLetters: letters.length,
    quotationsCount: quotations.length,
    quoteStaleDays,
    reviewRequired,
    autoPaused: autoProgress.paused,
  });
  const clock = buyerLocalClockServer(customer.timezone, customer.country);
  const productsWithImages = activeProducts.filter((p) => typeof p.imageUrl === 'string' && p.imageUrl.trim().length > 0);
  const visualBackdrop = resolveVisualBackdrop({
    project: projectDoc,
    customer: { id: customer.id, industry: customer.industry, interestedProducts: customer.interestedProducts },
    productsWithImages: productsWithImages.map((p) => ({
      name: p.name,
      category: p.category,
      imageUrl: p.imageUrl,
    })),
  });
  const trustAssets = buildTrustAssets({
    project: projectDoc,
    products: activeProducts.map((p) => ({
      _id: p._id,
      name: p.name,
      category: p.category,
      moq: p.moq,
      leadTime: p.leadTime,
    })),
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
      autoProgress,
      trustAssets,
      focusTags: customer.tags ?? [],
      isWorkingNow: clock.isWorkingNow,
      localTime: clock.localTime,
      quoteStaleDays,
      visualBackdrop,
      phone: customer.phone ?? '',
      title: customer.title ?? '',
      website: customer.website ?? '',
      industry: customer.industry ?? '',
      country: customer.country ?? '',
      timezone: customer.timezone ?? '',
      grade: customer.grade ?? '',
      whatsapp: customer.whatsapp ?? '',
      linkedin: customer.linkedin ?? '',
      instagram: customer.instagram ?? '',
      facebook: customer.facebook ?? '',
      address: customer.address ?? '',
      leadSource: customer.leadSource ?? '',
      priority: customer.priority ?? 'medium',
      nextFollowUpAt: customer.nextFollowUpAt ?? null,
      productCategory: customer.productCategory ?? '',
      productModel: customer.productModel ?? '',
      sampleStatus: customer.sampleStatus ?? 'none',
      interestedProducts: customer.interestedProducts ?? '',
      expectedQuantity: customer.expectedQuantity ?? '',
      targetPrice: customer.targetPrice ?? '',
      moq: customer.moq ?? '',
      requirementNotes: customer.requirementNotes ?? '',
      notes: customer.notes ?? '',
      alternateContacts: (customer.alternateContacts ?? []).slice(0, 8).map((c) => ({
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
    // Archive completed / deferred daily work outcomes into the customer's official FollowUp & Timeline
    // so salespeople can always find daily work notes from Customer Detail without losing history.
    // Draft saves (`action === 'save'`) intentionally stay local to SalesWorkTask to avoid noisy partial logs.
    if ((input.action === 'complete' || input.action === 'defer') && note.trim()) {
      const followUpMethod = task.checks.includes('signals') ? 'chat' : 'other';
      const followUpResult = input.action === 'complete' ? 'other' : 'no_reply';
      const prefix = input.action === 'complete' ? '【今日开发】' : '【今日开发 · 延后】';
      const nextHint = nextAction.trim() ? `\n下一步：${nextAction.trim()}${nextDay ? `（计划 ${nextDay}）` : ''}` : '';
      const followUpContent = `${prefix}${note.trim()}${nextHint}`.slice(0, 5000);
      const nextFollowUpAt = nextDay ? new Date(`${nextDay}T09:00:00Z`) : undefined;
      await createFollowUp(
        String(task.customerId),
        {
          method: followUpMethod,
          result: followUpResult,
          content: followUpContent,
          followUpAt: new Date(),
          ...(nextFollowUpAt ? { nextFollowUpAt } : {}),
        },
        actor.id,
        String(task.projectId),
        {
          agentActionKey: `sales-work:${String(task._id)}:${input.action}:${input.expectedVersion}`,
          session,
        },
      );
    }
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

/**
 * Synergy actions linking human precision work back into automated outreach:
 * - disqualify: pause active auto-outreach enrollments and complete the card so daily quota isn't wasted.
 * - save_focus: persist verified buying focus points onto Customer.tags & requirementNotes so AI follow-ups tailor around them.
 * - add_contact: either update the primary contact or append a 2nd key decision-maker into alternateContacts.
 */
export async function runSalesWorkSynergyAction(
  id: string,
  input: SalesWorkSynergyAction,
  actor: AuthUser,
) {
  const { task, customer } = await taskOrThrow(id, actor);
  const now = new Date();

  if (input.action === 'disqualify') {
    const reason = input.reason?.trim() || '人工核实不对口，已停止自动开发';
    const pauseResult = await OutreachAutomationEnrollment.updateMany(
      {
        projectId: task.projectId,
        customerId: task.customerId,
        status: { $in: ['active', 'blocked'] },
      },
      {
        $set: {
          status: 'paused',
          pauseOrigin: 'manual',
          pausedAt: now,
          pausedReason: reason,
        },
      },
    );

    if (task.status !== 'completed') {
      const today = dayIn(task.timezone);
      task.note = task.note?.trim() ? `${task.note.trim()}\n${reason}` : reason;
      task.status = 'completed';
      task.completedAt = now;
      task.completedDay = today;
      task.version += 1;
      task.history.push({
        ...event(actor, 'complete', task.plannedDay, reason),
        checks: [...task.checks],
      });
      await task.save();
    }

    await createFollowUp(
      String(task.customerId),
      {
        method: 'other',
        result: 'no_need',
        content: `【今日开发 · 不对口】${reason}`.slice(0, 5000),
        followUpAt: now,
      },
      actor.id,
      String(task.projectId),
      {
        agentActionKey: `sales-work-disqualify:${String(task._id)}:${task.version}`,
      },
    ).catch(() => undefined);

    return {
      action: 'disqualify' as const,
      pausedEnrollments: pauseResult.modifiedCount ?? 0,
      task: taskDto(task, true),
    };
  }

  if (input.action === 'save_focus') {
    const selected = [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))];
    const existingOtherTags = (customer.tags ?? []).filter((t) => !CURATED_FOCUS_TAGS.has(t));
    const mergedTags = [...new Set([...existingOtherTags, ...selected])].slice(0, 30);
    customer.tags = mergedTags;

    const focusLine = selected.length > 0 ? `【重点卖点】${selected.join('、')}` : '';
    const extraLine = input.note?.trim() ? `【人工补充】${input.note.trim()}` : '';
    const cleanedExisting = (customer.requirementNotes ?? '')
      .split(/\r?\n/)
      .filter((line) => !line.startsWith('【重点卖点】') && (!extraLine || !line.startsWith('【人工补充】')))
      .join('\n')
      .trim();
    const nextNotes = [focusLine, extraLine, cleanedExisting].filter(Boolean).join('\n').slice(0, 5000);
    customer.requirementNotes = nextNotes;
    await customer.save();

    return {
      action: 'save_focus' as const,
      focusTags: customer.tags,
      requirementNotes: customer.requirementNotes ?? '',
    };
  }

  // add_contact (primary replacement OR secondary decision-maker)
  const emailLower = input.email.trim().toLowerCase();
  if (input.mode === 'primary') {
    const conflict = await Customer.findOne({
      projectId: task.projectId,
      email: emailLower,
      _id: { $ne: customer._id },
      archivedAt: { $exists: false },
    })
      .select('_id name company')
      .lean();
    if (conflict) {
      throw ApiError.conflict(`该邮箱已归属客户「${conflict.company || conflict.name}」，请勿重复绑定`);
    }
    customer.email = emailLower;
    if (input.name?.trim()) customer.name = input.name.trim();
    if (input.title?.trim()) customer.title = input.title.trim();
    if (input.whatsapp?.trim()) customer.whatsapp = input.whatsapp.trim();
    if (input.linkedin?.trim()) customer.linkedin = input.linkedin.trim();
    await customer.save();
    return {
      action: 'add_contact' as const,
      mode: 'primary' as const,
      email: customer.email,
      name: customer.name,
      title: customer.title ?? '',
      alternateContacts: (customer.alternateContacts ?? []).slice(0, 8).map((c) => ({
        name: c.name ?? '',
        email: c.email,
        title: c.title ?? '',
        roleCategory: c.roleCategory ?? 'other',
      })),
    };
  }

  // mode === 'secondary': add or update in alternateContacts without overwriting primary email
  const currentAlts = [...(customer.alternateContacts ?? [])];
  const existingIdx = currentAlts.findIndex((c) => c.email.toLowerCase() === emailLower);
  const entry = {
    name: input.name?.trim() || undefined,
    email: emailLower,
    title: input.title?.trim() || undefined,
    roleCategory: input.roleCategory,
    source: 'manual_workbench',
    confidence: 100,
    discoveredAt: now,
  };
  if (existingIdx >= 0) {
    currentAlts[existingIdx] = { ...currentAlts[existingIdx], ...entry };
  } else {
    currentAlts.unshift(entry);
  }
  customer.alternateContacts = currentAlts.slice(0, 10);
  if (input.whatsapp?.trim() && !customer.whatsapp?.trim()) customer.whatsapp = input.whatsapp.trim();
  if (input.linkedin?.trim() && !customer.linkedin?.trim()) customer.linkedin = input.linkedin.trim();
  await customer.save();

  return {
    action: 'add_contact' as const,
    mode: 'secondary' as const,
    email: emailLower,
    name: entry.name ?? '',
    title: entry.title ?? '',
    alternateContacts: customer.alternateContacts.slice(0, 8).map((c) => ({
      name: c.name ?? '',
      email: c.email,
      title: c.title ?? '',
      roleCategory: c.roleCategory ?? 'other',
    })),
  };
}

/**
 * Weekly rolling summary of how human precision work helped automated outreach convert buyers.
 */
export async function getSalesWorkSynergySummary(actor: AuthUser) {
  const projectId = requireProjectId(actor);
  const actorObjectId = new Types.ObjectId(actor.id);
  const since = new Date(Date.now() - 7 * 86_400_000);
  const visibleIds = await Customer.distinct('_id', ownedCustomerScope(actor));

  const [completedThisWeek, contactsChecked, quotesChecked, crossChannelDone, recentQuotes, pausedManual, focusTagged] =
    await Promise.all([
      SalesWorkTask.countDocuments({
        ...taskScope(actor),
        customerId: { $in: visibleIds },
        status: 'completed',
        completedAt: { $gte: since },
      }),
      SalesWorkTask.countDocuments({
        ...taskScope(actor),
        customerId: { $in: visibleIds },
        updatedAt: { $gte: since },
        checks: 'contact',
      }),
      SalesWorkTask.countDocuments({
        ...taskScope(actor),
        customerId: { $in: visibleIds },
        updatedAt: { $gte: since },
        checks: 'proposal',
      }),
      FollowUp.countDocuments({
        projectId,
        createdBy: actorObjectId,
        followUpAt: { $gte: since },
        method: { $in: ['whatsapp', 'phone', 'wechat', 'other'] },
      }),
      Quotation.countDocuments({
        projectId,
        customerId: { $in: visibleIds },
        createdAt: { $gte: since },
      }),
      OutreachAutomationEnrollment.countDocuments({
        projectId,
        customerId: { $in: visibleIds },
        status: 'paused',
        pauseOrigin: 'manual',
        pausedAt: { $gte: since },
      }),
      Customer.countDocuments({
        ...ownedCustomerScope(actor),
        updatedAt: { $gte: since },
        tags: { $in: [...CURATED_FOCUS_TAGS] },
      }),
    ]);

  return {
    windowDays: 7,
    completedThisWeek,
    contactsEnriched: contactsChecked,
    crossChannelDone,
    quotesAdvanced: Math.max(quotesChecked, recentQuotes),
    disqualifiedSaved: pausedManual,
    focusTagged,
  };
}
