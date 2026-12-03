import { createHash } from 'node:crypto';
import { Types, type ClientSession, type PipelineStage } from 'mongoose';
import { Contact, Customer, Deal, Quotation, roundMoney } from '../models';
import { AccountMigrationReview } from '../models/AccountMigrationReview';
import type { IContact } from '../models/Contact';
import { DEAL_STAGES, type IDeal } from '../models/Deal';
import type { AuthUser } from '../types/express';
import { accountContactScope, legacyAccountContacts } from '../utils/account-contacts';
import { archivedCustomerIds, salesCustomerScope, isProjectManager, requireProjectId } from '../utils/access';
import { ApiError } from '../utils/ApiError';
import { buildPaginated } from '../utils/pagination';
import { escapeRegExp } from '../utils/text';
import { activeExchangeRate, convertQuotationAmount, getProjectExchangeRate } from './quotation-exchange-rate.service';

function projectOrganizationScope(actor: AuthUser) {
  if (!actor.organizationId || !Types.ObjectId.isValid(actor.organizationId)) throw ApiError.forbidden();
  return { projectId: requireProjectId(actor), organizationId: new Types.ObjectId(actor.organizationId) };
}

async function getAccount(accountId: string, actor: AuthUser) {
  const scope = projectOrganizationScope(actor);
  const account = await Customer.findOne({ ...salesCustomerScope(actor), ...scope, _id: accountId }).lean();
  if (!account) throw ApiError.notFound('客户不存在或无权访问');
  return { ...account, ...scope };
}

type ContactInput = Pick<IContact, 'name' | 'email' | 'phone' | 'whatsapp' | 'title' | 'role'>;
type DealTerms = Pick<IDeal, 'title' | 'stage' | 'expectedAmount' | 'currency' | 'lossReason'> & {
  expectedOrderDate?: string;
  contactId?: string | null;
};
type DealInput = DealTerms & { source: 'inquiry' | 'repeat_order'; requestKey: string };
type Page = { page: number; limit: number };
type BoardStage = typeof DEAL_STAGES[number] | 'unset';
type BoardRow = IDeal & { _id: Types.ObjectId; account: { name: string; company?: string } };

function contactDto(contact: IContact & { _id: Types.ObjectId }) {
  const { _id, source, name, email, phone, whatsapp, title, role, discoverySource, discoveredAt, confidence } = contact;
  return { id: String(_id), source, name, email, phone, whatsapp, title, role, discoverySource, discoveredAt, confidence };
}

function dealDto(deal: IDeal & { _id: Types.ObjectId }) {
  const { _id, accountId, contactId, source, title, stage, expectedAmount, currency, exchangeRate, expectedOrderDate, lossReason, updatedAt } = deal;
  const usd = expectedAmount !== undefined && currency
    ? convertQuotationAmount(expectedAmount, currency, 'USD', exchangeRate) : undefined;
  return {
    id: String(_id), accountId: String(accountId), contactId: contactId ? String(contactId) : null,
    inquiryId: source === 'globalsite' ? deal.sourceKey : null, source, title, stage: stage ?? null,
    expectedAmount: expectedAmount ?? null, currency: currency ?? null,
    expectedUsd: usd === undefined ? null : roundMoney(usd), exchangeRateVersion: exchangeRate?.version ?? null,
    expectedOrderDate: expectedOrderDate ?? null, lossReason: lossReason ?? null, updatedAt,
  };
}

export async function listAccountContacts(accountId: string, actor: AuthUser) {
  const account = await getAccount(accountId, actor);
  const manual = await Contact.find({ ...accountContactScope(account), source: 'manual' }).sort({ _id: 1 }).lean();
  return [...legacyAccountContacts(account), ...manual].map(contactDto);
}

export async function saveAccountContact(accountId: string, actor: AuthUser, input: ContactInput, id?: string) {
  const account = await getAccount(accountId, actor);
  const scope = accountContactScope(account);
  if (id) {
    const contact = await Contact.findOne({ ...scope, _id: id, source: 'manual' });
    if (!contact) throw ApiError.notFound('联系人不存在或由原客户资料维护');
    const { name, email, phone, whatsapp, title, role } = input;
    contact.set({ name, email, phone, whatsapp, title, role });
    await contact.save();
    return contactDto(contact);
  }
  const contact = await Contact.create({ ...input, ...scope, source: 'manual', sourceKey: String(new Types.ObjectId()), createdBy: actor.id });
  return contactDto(contact);
}

/** Materialize a legacy reference when needed even if a legacy writer ran after migration. */
async function persistLegacyContact(contact: ReturnType<typeof legacyAccountContacts>[number], session?: ClientSession) {
  const { _id, ...fields } = contact;
  await Contact.updateOne({
    _id, accountId: fields.accountId, projectId: fields.projectId, organizationId: fields.organizationId,
  }, { $setOnInsert: fields }, { upsert: true, session, timestamps: false });
  return _id;
}

async function requireAccountContact(account: Parameters<typeof legacyAccountContacts>[0], contactId: string) {
  const legacy = legacyAccountContacts(account).find(contact => String(contact._id) === contactId.toLowerCase());
  if (legacy) return persistLegacyContact(legacy);
  const found = await Contact.exists({ ...accountContactScope(account), _id: contactId, source: 'manual' });
  if (!found) throw ApiError.notFound('联系人不存在或无权访问');
  return found._id;
}

export async function recordGlobalSiteDeal(
  account: Parameters<typeof legacyAccountContacts>[0],
  inquiryId: Types.ObjectId,
  email: string,
  siteName: string,
  submittedAt: Date,
  session: ClientSession,
) {
  const scope = accountContactScope(account);
  const legacy = legacyAccountContacts(account).filter(contact => contact.email === email);
  const manual = await Contact.find({ ...scope, source: 'manual', email }).limit(2).session(session).lean();
  const contactId = legacy.length + manual.length === 1
    ? legacy[0] ? await persistLegacyContact(legacy[0], session) : manual[0]._id
    : undefined;
  await Deal.create([{
    ...scope, contactId, source: 'globalsite', sourceKey: String(inquiryId), title: siteName,
    stage: 'inquiry', createdAt: submittedAt,
  }], { session });
}

async function dealTerms(projectId: Types.ObjectId, input: DealTerms, existing?: IDeal) {
  const { title, stage, expectedAmount, currency, expectedOrderDate, lossReason } = input;
  const exchangeRate = currency && currency !== 'USD'
    ? currency === existing?.currency && existing.exchangeRate
      ? existing.exchangeRate : activeExchangeRate(await getProjectExchangeRate(projectId))
    : undefined;
  if (currency && currency !== 'USD' && !exchangeRate?.rates[currency]) {
    throw ApiError.conflict('该币种缺少可用的项目汇率');
  }
  return { title, stage, expectedAmount, currency, exchangeRate, expectedOrderDate, lossReason };
}

export async function createAccountDeal(accountId: string, actor: AuthUser, input: DealInput) {
  const account = await getAccount(accountId, actor);
  const scope = accountContactScope(account);
  const { source, requestKey, contactId } = input;
  const key = { ...scope, source, sourceKey: actor.id + ':' + requestKey };
  const requestHash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  const replay = await Deal.findOne(key).select('+requestHash');
  if (replay) {
    if (replay.requestHash !== requestHash) throw ApiError.conflict('请求标识已用于其他商机内容');
    return dealDto(replay);
  }

  const terms = await dealTerms(scope.projectId, input);
  const resolvedContact = contactId ? await requireAccountContact(account, contactId) : undefined;
  try {
    return dealDto(await Deal.create({ ...key, ...terms, contactId: resolvedContact, requestHash, createdBy: actor.id }));
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    const winner = await Deal.findOne(key).select('+requestHash');
    if (!winner || winner.requestHash !== requestHash) throw ApiError.conflict('请求标识已用于其他商机内容');
    return dealDto(winner);
  }
}

export async function listAccountDeals(accountId: string, actor: AuthUser, { page, limit }: Page) {
  const scope = accountContactScope(await getAccount(accountId, actor));
  const [rows, total] = await Promise.all([
    Deal.find(scope).sort({ updatedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Deal.countDocuments(scope),
  ]);
  return buildPaginated(rows.map(dealDto), total, page, limit);
}

export async function getAccountDeal(accountId: string, dealId: string, actor: AuthUser) {
  const scope = accountContactScope(await getAccount(accountId, actor));
  const deal = await Deal.findOne({ ...scope, _id: dealId }).lean();
  if (!deal) throw ApiError.notFound('商机不存在或无权访问');
  return dealDto(deal);
}

export async function listDealBoard(actor: AuthUser, query: Page & { stage?: BoardStage; search?: string }) {
  const scope = projectOrganizationScope(actor);
  const stages = query.stage ? [query.stage] : [...DEAL_STAGES, 'unset'] as const;
  const search = query.search ? new RegExp(escapeRegExp(query.search), 'i') : null;
  const lanes = Object.fromEntries(stages.map(stage => [stage, [
    { $match: { stage: stage === 'unset' ? null : stage } },
    { $sort: { updatedAt: -1, _id: -1 } },
    { $skip: (query.page - 1) * query.limit },
    { $limit: query.limit },
  ] satisfies PipelineStage.FacetPipelineStage[]]));
  const [result] = await Deal.aggregate<Record<string, BoardRow[]> & { counts: { _id: BoardStage | null; total: number }[] }>([
    { $match: { ...scope, ...(query.stage ? { stage: query.stage === 'unset' ? null : query.stage } : {}) } },
    { $lookup: {
      from: Customer.collection.name, localField: 'accountId', foreignField: '_id', as: 'account',
      pipeline: [
        { $match: { ...salesCustomerScope(actor), ...scope, archivedAt: null } },
        { $project: { _id: 0, name: 1, company: 1 } },
      ],
    } },
    { $unwind: '$account' },
    ...(search ? [{ $match: { $or: [{ title: search }, { 'account.name': search }, { 'account.company': search }] } }] : []),
    { $facet: { ...lanes, counts: [{ $group: { _id: '$stage', total: { $sum: 1 } } }] } },
  ]);
  return stages.map(stage => {
    const total = result.counts.find(entry => (entry._id ?? 'unset') === stage)?.total ?? 0;
    const rows = result[stage].map(row => ({ ...dealDto(row), company: row.account.company || row.account.name }));
    return { stage, ...buildPaginated(rows, total, query.page, query.limit) };
  });
}

export async function moveDealStage(
  accountId: string, dealId: string, actor: AuthUser,
  input: { stage: typeof DEAL_STAGES[number]; expectedUpdatedAt: string },
) {
  const scope = accountContactScope(await getAccount(accountId, actor));
  const expected = new Date(input.expectedUpdatedAt);
  const changed = await Deal.findOneAndUpdate({ ...scope, _id: dealId, updatedAt: expected }, {
    $set: { stage: input.stage, updatedAt: new Date(Math.max(Date.now(), expected.getTime() + 1)) },
    ...(input.stage === 'lost' ? {} : { $unset: { lossReason: 1 } }),
  }, { new: true, timestamps: false, runValidators: true });
  if (changed) return dealDto(changed);
  if (!await Deal.exists({ ...scope, _id: dealId })) throw ApiError.notFound('商机不存在或无权访问');
  throw ApiError.conflict('商机已更新，请刷新看板后重试');
}

export async function updateAccountDeal(accountId: string, dealId: string, actor: AuthUser, input: DealTerms) {
  const account = await getAccount(accountId, actor);
  const scope = accountContactScope(account);
  const deal = await Deal.findOne({ ...scope, _id: dealId });
  if (!deal) throw ApiError.notFound('商机不存在或无权访问');
  const terms = await dealTerms(scope.projectId, input, deal);
  deal.set(terms);
  if (input.contactId !== undefined && String(deal.contactId ?? '') !== input.contactId) {
    deal.contactId = input.contactId ? await requireAccountContact(account, input.contactId) : undefined;
  }
  await deal.save();
  return dealDto(deal);
}

export async function dealQuotationScope(accountId: string, dealId: string, actor: AuthUser) {
  const scope = accountContactScope(await getAccount(accountId, actor));
  if (!await Deal.exists({ ...scope, _id: dealId })) throw ApiError.notFound('商机不存在或无权访问');
  return { projectId: scope.projectId, organizationId: scope.organizationId, customerId: scope.accountId, dealId: new Types.ObjectId(dealId) };
}

export async function listDealQuotations(accountId: string, dealId: string, actor: AuthUser, { page, limit }: Page) {
  const scope = await dealQuotationScope(accountId, dealId, actor);
  const [rows, total] = await Promise.all([
    Quotation.find(scope).select('quotationNo title status currency totalAmount exchangeRate.version').sort({ _id: -1 })
      .skip((page - 1) * limit).limit(limit).lean(),
    Quotation.countDocuments(scope),
  ]);
  return buildPaginated(rows.map(row => ({
    id: String(row._id), quotationNo: row.quotationNo, title: row.title, status: row.status,
    currency: row.currency ?? null, totalAmount: row.totalAmount ?? null, exchangeRateVersion: row.exchangeRate?.version ?? null,
  })), total, page, limit);
}

export async function listUnlinkedAccountQuotations(accountId: string, actor: AuthUser, { page, limit }: Page) {
  const { accountId: customerId, ...scope } = accountContactScope(await getAccount(accountId, actor));
  const filter = { ...scope, customerId, dealId: null };
  const [rows, total] = await Promise.all([
    Quotation.find(filter).select('quotationNo title').sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit).lean(),
    Quotation.countDocuments(filter),
  ]);
  return buildPaginated(rows.map(row => ({ id: String(row._id), quotationNo: row.quotationNo, title: row.title })), total, page, limit);
}

export async function linkDealQuotation(accountId: string, deal: string, quotationId: string, actor: AuthUser) {
  const { dealId, ...scope } = await dealQuotationScope(accountId, deal, actor);
  const updated = await Quotation.updateOne({ ...scope, _id: quotationId, dealId: { $in: [null, dealId] } },
    { $set: { dealId } }, { timestamps: false });
  if (!updated.matchedCount) {
    if (!await Quotation.exists({ ...scope, _id: quotationId })) throw ApiError.notFound('报价单不存在或无权访问');
    throw ApiError.conflict('该报价单已关联其他商机');
  }
  return { id: quotationId, dealId: String(dealId) };
}

export async function listAccountMigrationReviews(actor: AuthUser, { page, limit }: Page) {
  if (!isProjectManager(actor)) throw ApiError.forbidden();
  const scope = projectOrganizationScope(actor);
  const archived = await archivedCustomerIds(actor);
  const filter = { ...scope, reviewedAt: null, ...(archived.length ? { accountId: { $nin: archived } } : {}) };
  const [reviews, total] = await Promise.all([
    AccountMigrationReview.find(filter).sort({ _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    AccountMigrationReview.countDocuments(filter),
  ]);
  const accounts = await Customer.find({ ...scope, _id: { $in: reviews.map(row => row.accountId) } }).select('name company').lean();
  const byId = new Map(accounts.map(account => [String(account._id), account.company || account.name]));
  return buildPaginated(reviews.flatMap(row => {
    const accountId = String(row.accountId);
    const name = byId.get(accountId);
    return name ? [{ accountId, name, reasons: row.reasons }] : [];
  }), total, page, limit);
}

export async function markAccountMigrationReviewed(accountId: string, actor: AuthUser) {
  if (!isProjectManager(actor)) throw ApiError.forbidden();
  const scope = accountContactScope(await getAccount(accountId, actor));
  const changed = await AccountMigrationReview.updateOne({ ...scope, reviewedAt: null },
    { $set: { reviewedAt: new Date(), reviewedBy: actor.id } });
  if (!changed.matchedCount && !await AccountMigrationReview.exists(scope)) throw ApiError.notFound('历史归属复核项不存在');
  return { accountId };
}
