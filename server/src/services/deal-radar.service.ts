import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { ChannelConversation, ChannelMessage, Customer, Deal, IntegrationInquiry, Quotation } from '../models';
import { CustomsMatch } from '../models/Customs';
import { DealRadarFeedback, RADAR_OUTCOMES } from '../models/DealRadarFeedback';
import { MailMessage } from '../models/MailMessage';
import type { AuthUser } from '../types/express';
import { isProjectManager, isReadOnly, requireProjectId, salesCustomerScope } from '../utils/access';
import { ApiError } from '../utils/ApiError';
import { privateMailScope } from './agent/mail-access';
import { getCustomerCustomsEvidence } from './customs.service';
import { classifyReplySignal, normalizeMsgId } from './outreach-results.service';
import { reportQuotationAmount } from './quotation-exchange-rate.service';

const DAY = 86_400_000;
const PILOT = { version: 1, historyDays: 30, silenceDays: 5, highValueUsd: 10_000, maxCards: 10 } as const;
const openStages = ['inquiry', 'quoting', 'negotiating'] as const;
type Scope = { projectId: Types.ObjectId; organizationId: Types.ObjectId };
type DealRow = { _id: Types.ObjectId; title: string; accountId: Types.ObjectId; stage: typeof openStages[number];
  source: string; sourceKey: string;
  buyer: { name: string; company?: string; customsCompanyId?: Types.ObjectId } };
type Reason = { type: 'email' | 'whatsapp' | 'inquiry' | 'customs' | 'quoting' | 'negotiating'; at?: Date; count?: number; points: number };
type RadarCard = {
  dealId: string; accountId: string; title: string; buyer: string; kind: 'intent' | 'silence';
  suggestionKey: string; score: number; reasons: Reason[];
  quote?: { id: string; number: string; baselineAt: Date; quietDays: number; usd: number };
};
type Signal = { id: string; at: Date; kind: 'email' | 'whatsapp' | 'inquiry'; positive: boolean; stopsContact?: boolean };

function getScope(actor: AuthUser): Scope {
  if (!actor.organizationId || !Types.ObjectId.isValid(actor.organizationId)) throw ApiError.forbidden();
  return { projectId: requireProjectId(actor), organizationId: new Types.ObjectId(actor.organizationId) };
}

async function getOpenDeals(scope: Scope, actor: AuthUser, only?: string) {
  const filter = { ...scope, stage: { $in: openStages } };
  // Feedback must see sibling deals too, so its attribution decision matches the dashboard.
  const target = only && await Deal.findOne({ ...filter, _id: only }).select('accountId').lean();
  if (only && !target) return [];
  const rows = await Deal.find({ ...filter, ...(target ? { accountId: target.accountId } : {}) })
    .select('title accountId stage source sourceKey').lean<Omit<DealRow, 'buyer'>[]>().maxTimeMS(8000);
  if (!rows.length) return [];
  const accountIds = [...new Set(rows.map(row => String(row.accountId)))];
  const buyers = await Customer.find({ ...salesCustomerScope(actor), ...scope, _id: { $in: accountIds },
    archivedAt: null, publicPoolEnteredAt: null, status: { $ne: 'lost' } })
    .select('name company customsCompanyId').lean().maxTimeMS(8000);
  const byAccount = new Map(buyers.map(buyer => [String(buyer._id), buyer]));
  return rows.flatMap(row => {
    const buyer = byAccount.get(String(row.accountId));
    return buyer ? [{ ...row, buyer }] : [];
  });
}

async function recentSignals(scope: Scope, actor: AuthUser, customers: Types.ObjectId[], from: Date, now: Date) {
  const dateRange = { $gte: from, $lte: now };
  const customerId = { $in: customers };
  const result = new Map<string, Signal[]>();
  function add(account: Types.ObjectId, signal: Signal) {
    const key = String(account);
    const signals = result.get(key) ?? [];
    signals.push(signal);
    result.set(key, signals);
  }
  const wa = ChannelMessage.aggregate<{ _id: Types.ObjectId; customerId: Types.ObjectId; sentAt: Date; text: string }>([
    { $match: { ...scope, customerId, sentAt: dateRange, direction: 'inbound', deliveryStatus: 'received',
      channel: 'whatsapp', externalMessageId: { $type: 'string', $ne: '' } } },
    { $lookup: { from: ChannelConversation.collection.name, localField: 'conversationId', foreignField: '_id', as: 'allowed',
      let: { account: '$customerId' }, pipeline: [{ $match: { ...scope, mode: 'api_live', channel: 'whatsapp', status: { $ne: 'archived' },
        ...(!isProjectManager(actor) ? { ownerId: new Types.ObjectId(actor.id) } : {}),
        $expr: { $eq: ['$customerId', '$$account'] } } }, { $project: { _id: 1 } }] } },
    { $match: { 'allowed.0': { $exists: true } } },
    { $project: { customerId: 1, sentAt: 1, text: 1 } },
  ]).option({ maxTimeMS: 8000 });
  await Promise.all([
    (async () => {
      const seen = new Set<string>();
      const emails = MailMessage.find({ ...scope, ...privateMailScope(actor), customerId, sentAt: dateRange, deleted: { $ne: true } })
        .select('messageId customerId sentAt from subject text html').sort({ sentAt: -1, _id: -1 }).lean().maxTimeMS(8000);
      for await (const mail of emails.cursor()) {
        if (!mail.customerId) continue;
        const id = normalizeMsgId(mail.messageId) || String(mail._id);
        const key = `${mail.customerId}:${id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const classification = classifyReplySignal(mail);
        const stopsContact = ['not_interested', 'unsubscribe', 'complaint', 'bounce'].includes(classification.category);
        if (!classification.isValidReply && !stopsContact) continue;
        add(mail.customerId, { id: String(mail._id), at: mail.sentAt, kind: 'email',
          positive: classification.category === 'interested' || classification.category === 'referral', stopsContact });
      }
    })(),
    (async () => {
      for await (const message of wa.cursor()) {
        const classification = classifyReplySignal(message);
        const stopsContact = ['not_interested', 'unsubscribe', 'complaint', 'bounce'].includes(classification.category);
        if (!classification.isValidReply && !stopsContact) continue;
        add(message.customerId, { id: String(message._id), at: message.sentAt, kind: 'whatsapp', positive: !stopsContact, stopsContact });
      }
    })(),
    (async () => {
      const inquiries = IntegrationInquiry.find({ ...scope, customerId, submittedAt: dateRange })
        .select('customerId submittedAt').lean().maxTimeMS(8000);
      for await (const inquiry of inquiries.cursor()) {
        add(inquiry.customerId, { id: String(inquiry._id), at: inquiry.submittedAt, kind: 'inquiry', positive: true });
      }
    })(),
  ]);
  return result;
}

async function customsWindows(scope: Scope, deals: DealRow[], now: Date) {
  const links = new Map(deals.flatMap(deal => deal.buyer.customsCompanyId ? [[String(deal.accountId), deal.buyer.customsCompanyId] as const] : []));
  if (!links.size) return new Map<string, Date>();
  const confirmed = await CustomsMatch.find({ ...scope, crmType: 'customer', crmId: { $in: [...links.keys()] }, status: 'confirmed' })
    .select('crmId companyId').lean();
  const accounts = [...new Set(confirmed.filter(row => String(links.get(String(row.crmId))) === String(row.companyId)).map(row => String(row.crmId)))];
  const windows = new Map<string, Date>();
  for (let offset = 0; offset < accounts.length; offset += 8) {
    await Promise.all(accounts.slice(offset, offset + 8).map(async id => {
      const evidence = await getCustomerCustomsEvidence(scope.projectId, id, now);
      if (String(evidence?.companyId) === String(links.get(id)) && evidence?.confidence === 'high' && evidence.signals.upcomingRestockWindow &&
          evidence.latestShipmentAt && evidence.latestShipmentAt <= now) windows.set(id, evidence.latestShipmentAt);
    }));
  }
  return windows;
}

async function latestQuotes(scope: Scope, deals: DealRow[]) {
  const rows = await Quotation.find({ ...scope, customerId: { $in: deals.map(deal => deal.accountId) }, dealId: { $in: deals.map(deal => deal._id) },
    $or: [{ status: 'accepted' }, { status: { $in: ['sent', 'negotiating', 'rejected', 'expired'] }, globalSiteSentAt: { $type: 'date' } }] })
    .select('customerId +dealId +globalSiteSentAt quotationNo status approvalStatus validityDate currency exchangeRate totalAmount grandTotal estimatedFreight updatedAt version')
    .sort({ globalSiteSentAt: -1, _id: -1 }).lean().maxTimeMS(8000);
  const accountByDeal = new Map(deals.map(deal => [String(deal._id), String(deal.accountId)]));
  const latest = new Map<string, typeof rows[number]>();
  const accepted = new Set<string>();
  for (const row of rows) {
    const key = String(row.dealId);
    if (accountByDeal.get(key) !== String(row.customerId)) continue;
    if (row.status === 'accepted') accepted.add(key);
    if (!latest.has(key)) latest.set(key, row);
  }
  return { latest, accepted };
}

function scoreReasons(signals: Signal[], customsAt?: Date) {
  const reasons: Reason[] = [];
  for (const [type, unit, cap] of [['email', 22, 44], ['whatsapp', 12, 36], ['inquiry', 25, 25]] as const) {
    const active = signals.filter(signal => signal.kind === type && signal.positive);
    if (!active.length) continue;
    const count = new Set(active.map(row => row.at.toISOString().slice(0, 10))).size;
    reasons.push({ type, count, at: active.reduce((latest, row) => row.at > latest ? row.at : latest, active[0]!.at), points: Math.min(count * unit, cap) });
  }
  if (customsAt) reasons.push({ type: 'customs', at: customsAt, points: 10 });
  return reasons;
}

async function cards(actor: AuthUser, scope: Scope, now: Date, dealId?: string) {
  const deals = await getOpenDeals(scope, actor, dealId);
  if (!deals.length) return [];
  const from = new Date(+now - PILOT.historyDays * DAY);
  const customerIds = [...new Map(deals.map(deal => [String(deal.accountId), deal.accountId])).values()];
  const openByAccount = new Map<string, number>();
  for (const { accountId } of deals) {
    const key = String(accountId);
    openByAccount.set(key, (openByAccount.get(key) ?? 0) + 1);
  }
  const [signals, windows, quotes] = await Promise.all([
    recentSignals(scope, actor, customerIds, from, now), customsWindows(scope, deals, now), latestQuotes(scope, deals),
  ]);
  const out: RadarCard[] = [];
  for (const deal of deals) {
    const id = String(deal._id);
    if (dealId && id !== dealId) continue;
    const accountId = String(deal.accountId);
    if (quotes.accepted.has(id)) continue;
    const activity = (signals.get(accountId) ?? []).filter(row =>
      row.kind !== 'inquiry' || (deal.source === 'globalsite' && deal.sourceKey === row.id));
    const lastStop = activity.reduce((latest, row) => row.stopsContact ? Math.max(latest, +row.at) : latest, 0);
    // The C3 deal stores the exact inquiry ID. Unlinked emails and chats only identify a buyer.
    const positive = activity.filter(row => row.positive && +row.at > lastStop &&
      (row.kind === 'inquiry' || openByAccount.get(accountId) === 1));
    const reasons = positive.length ? scoreReasons(positive, windows.get(accountId)) : [];
    if (positive.length && deal.stage !== 'inquiry') reasons.push({ type: deal.stage, points: deal.stage === 'negotiating' ? 20 : 10 });
    const score = Math.min(100, reasons.reduce((sum, reason) => sum + reason.points, 0));
    const common = { dealId: id, accountId, title: deal.title, buyer: deal.buyer.company || deal.buyer.name, score, reasons };
    const key = (kind: RadarCard['kind'], facts: unknown) => createHash('sha256')
      .update(JSON.stringify([PILOT.version, id, kind, facts])).digest('hex');
    if (score > 0) out.push({ ...common, kind: 'intent', suggestionKey: key('intent',
      [deal.stage, score, reasons, positive.map(row => row.id).sort()]) });

    const quote = quotes.latest.get(id);
    if (lastStop && !activity.some(row => row.positive && +row.at > lastStop)) continue;
    if (!quote?.globalSiteSentAt || !['sent', 'negotiating'].includes(quote.status) ||
        ['pending_approval', 'rejected'].includes(quote.approvalStatus ?? '') || (quote.validityDate && quote.validityDate <= now)) continue;
    // The first sent mark establishes a lower bound. Later edits and status changes restart the observation window.
    const baselineAt = new Date(Math.max(+quote.globalSiteSentAt, +(quote.updatedAt ?? quote.globalSiteSentAt)));
    if (baselineAt < from || +now - +baselineAt <= PILOT.silenceDays * DAY || activity.some(row => row.at >= baselineAt)) continue;
    const usd = reportQuotationAmount(quote);
    if (usd === undefined || !Number.isFinite(usd) || usd < PILOT.highValueUsd) continue;
    out.push({ ...common, kind: 'silence', suggestionKey: key('silence', [quote._id, quote.version, baselineAt, usd]),
      quote: { id: String(quote._id), number: quote.quotationNo, baselineAt, quietDays: Math.floor((+now - +baselineAt) / DAY), usd } });
  }
  return out;
}

export async function getDealRadar(actor: AuthUser) {
  const scope = getScope(actor);
  const now = new Date();
  const suggestions = await cards(actor, scope, now);
  const ordered = (kind: RadarCard['kind']) => suggestions.filter(card => card.kind === kind).sort((a, b) =>
    (kind === 'intent' ? b.score - a.score : (b.quote?.usd ?? 0) - (a.quote?.usd ?? 0)) || a.dealId.localeCompare(b.dealId)).slice(0, PILOT.maxCards);
  const intent = ordered('intent');
  const silence = ordered('silence');
  const feedback = await DealRadarFeedback.find({ ...scope, userId: actor.id,
    suggestionKey: { $in: [...intent, ...silence].map(card => card.suggestionKey) } }).select('suggestionKey outcome').lean();
  const outcomes = new Map(feedback.map(row => [row.suggestionKey, row.outcome]));
  const annotate = (card: RadarCard) => ({ ...card, feedback: outcomes.get(card.suggestionKey) ?? null });
  return { policy: PILOT, asOf: now, canGiveFeedback: !isReadOnly(actor), intent: intent.map(annotate), silence: silence.map(annotate) };
}

export async function setDealRadarFeedback(dealId: string, suggestionKey: string, outcome: typeof RADAR_OUTCOMES[number], actor: AuthUser) {
  if (isReadOnly(actor)) throw ApiError.forbidden();
  const scope = getScope(actor);
  const card = (await cards(actor, scope, new Date(), dealId)).find(row => row.suggestionKey === suggestionKey);
  if (!card) throw ApiError.notFound('建议已变化或无权访问，请刷新早会建议');
  const filter = { ...scope, userId: new Types.ObjectId(actor.id), suggestionKey };
  try {
    await DealRadarFeedback.updateOne(filter, { $set: { outcome }, $setOnInsert: { kind: card.kind, dealId: new Types.ObjectId(dealId) } }, { upsert: true });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    await DealRadarFeedback.updateOne(filter, { $set: { outcome } });
  }
  return { suggestionKey, outcome };
}
