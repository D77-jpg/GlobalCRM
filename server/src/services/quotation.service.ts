/**
 * 报价单业务逻辑（V2 报价管理）
 * ------------------------------------------------------------------
 * 权限隔离沿用 V1 规则：
 *   - 业务员只能访问「自己名下客户」的报价单，管理员可访问全部；
 *   - 越权一律 404（assertCustomerAccess），不泄露资源存在性；
 *   - 单条更新 / 删除使用「_id + customerId」双条件，杜绝跨客户越权。
 *
 * 金额可信性：items[].amount 与 totalAmount 一律由 computeQuotationTotals 重算，
 * 前端传入的金额在校验层已被剥离，服务层不会采信。
 *
 * 客户状态联动：报价单是系统操作，客户状态由系统按报价进度自动推进：
 * 草稿不改，发送/谈判中/已接受分别推进到报价中/谈判中/已成交；
 * 只升级不下级，复用 customer.service.updateCustomer 记录 Timeline。
 */
import mongoose, { Types, type ClientSession, type FilterQuery } from 'mongoose';
import {
  Customer,
  Quotation,
  computeQuotationTotals,
  type IQuotation,
  type QuotationDocument,
} from '../models';
import type { CustomerStatus, QuotationCurrency, QuotationStatus } from '../constants';
import { ApiError } from '../utils/ApiError';
import { buildPaginated, parsePagination, sortableFields, type Paginated } from '../utils/pagination';
import { escapeRegExp } from '../utils/text';
import { assertSalesCustomerAccess, customerRefScope, isProjectManager, projectScope, requireProjectId } from '../utils/access';
import { roundMoney } from '../models';
import { createLogger } from '../config/logger';
import { updateCustomer } from './customer.service';
import { dealQuotationScope } from './account-deal.service';
import type { QuotationExchangeRate } from '../models/quotation-exchange-rate';
import { activeExchangeRate, getProjectExchangeRate, reportQuotationAmount } from './quotation-exchange-rate.service';
import { canIssueQuotation, isOfficialQuotationStatus, quotationApprovalPolicy } from './quotation-approval-policy.service';
import type { AuthUser } from '../types/express';
import type {
  CreateQuotationInput,
  ListQuotationsQuery,
  UpdateQuotationInput,
  UpdateQuotationStatusInput,
} from '../validators/quotation.validator';

const logger = createLogger('quotation-service');
const MAX_AUTO_NUMBER_ATTEMPTS = 16;
import { assertQuotationMatch, quotationVersionConflict, type QuotationPrecondition } from '../utils/quotation-precondition';

/**
 * Phase 4 引入内容版本前创建的报价没有 version 字段。启动时一次性补齐，
 * 确保第一次编辑也会从 1 递增到 2，PDF 缓存与 ETag 不会误复用旧内容。
 */
export async function migrateLegacyQuotationVersion(): Promise<number> {
  const result = await Quotation.updateMany(
    {
      $or: [
        { version: { $exists: false } },
        { version: null },
        { version: { $lt: 1 } },
      ],
    },
    { $set: { version: 1 } },
  );
  if (result.modifiedCount > 0) {
    logger.info(`已为 ${result.modifiedCount} 份历史报价补齐内容版本号`);
  }
  return result.modifiedCount;
}

/** 只有处于这些阶段的客户，显式联动时才推进到「报价中」（避免降级谈判中 / 成交 / 流失） */
const QUOTING_LINKABLE_FROM: CustomerStatus[] = ['pending', 'contacted', 'replied', 'interested'];

/** 报价单列表 / 详情中附带的客户摘要 */
export interface QuotationCustomerSummary {
  id: string;
  name: string;
  company?: string;
  email?: string;
  status: CustomerStatus;
}

/** 对外输出的报价明细行 */
export interface QuotationItemDto {
  productId?: string;
  sku?: string;
  productName: string;
  model?: string;
  colorSpec?: string;
  moq?: string;
  pricingStatus?: 'approved' | 'pending';
  quantity: number;
  unitPrice: number;
  amount: number;
}

/** 对外输出的报价单 DTO（id / customerId 均为字符串） */
export interface QuotationDto {
  id: string;
  quotationNo: string;
  customerId: string;
  customer?: QuotationCustomerSummary;
  title: string;
  items: QuotationItemDto[];
  currency: QuotationCurrency;
  exchangeRate?: QuotationExchangeRate;
  totalAmount: number;
  incoterm?: 'EXW' | 'FOB' | 'CIF' | 'CFR' | 'DDP' | 'DDU' | 'DAP';
  shippingMethod?: 'sea' | 'air' | 'express' | 'rail' | 'other';
  destinationPort?: string;
  estimatedFreight?: number;
  grandTotal?: number;
  validityDate?: Date | null;
  paymentTerms?: string;
  leadTime?: string;
  moq?: string;
  notes?: string;
  status: QuotationStatus;
  approvalStatus?: 'none' | 'pending_approval' | 'approved' | 'rejected';
  approvalNote?: string;
  approvedBy?: string;
  approvedAt?: Date;
  version: number;
  createdBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

/* ------------------------------------------------------------------ */
/* DTO 转换                                                            */
/* ------------------------------------------------------------------ */

interface PopulatedCustomer {
  _id: Types.ObjectId | string;
  name: string;
  company?: string;
  email?: string;
  status: CustomerStatus;
}

function asPopulatedCustomer(value: unknown): PopulatedCustomer | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  if (!('_id' in record) || !('name' in record)) return null;
  return value as PopulatedCustomer;
}

function toCustomerSummary(value: unknown): QuotationCustomerSummary | undefined {
  const populated = asPopulatedCustomer(value);
  if (!populated) return undefined;
  return {
    id: String(populated._id),
    name: populated.name,
    company: populated.company,
    email: populated.email,
    status: populated.status,
  };
}

/** 把 Mongo 文档（lean 或 hydrated 均可）转换成对外 DTO */
function toQuotationDto(doc: Record<string, unknown>): QuotationDto {
  const rawCustomerId = doc.customerId;
  const summary = toCustomerSummary(rawCustomerId);
  const customerId = summary?.id ?? String(rawCustomerId ?? '');

  const rawItems = (doc.items as Record<string, unknown>[] | undefined) ?? [];
  const items: QuotationItemDto[] = rawItems.map((it) => ({
    ...(it.productId ? { productId: String(it.productId) } : {}),
    ...(it.sku ? { sku: String(it.sku) } : {}),
    productName: String(it.productName ?? ''),
    ...(it.model ? { model: String(it.model) } : {}),
    ...(it.colorSpec ? { colorSpec: String(it.colorSpec) } : {}),
    ...(it.moq ? { moq: String(it.moq) } : {}),
    ...(it.pricingStatus ? { pricingStatus: it.pricingStatus as 'approved' | 'pending' } : {}),
    quantity: Number(it.quantity ?? 0),
    unitPrice: Number(it.unitPrice ?? 0),
    amount: Number(it.amount ?? 0),
  }));

  const totalAmount = Number(doc.totalAmount ?? 0);
  const estimatedFreight = typeof doc.estimatedFreight === 'number' ? doc.estimatedFreight : undefined;
  const grandTotal = typeof doc.grandTotal === 'number'
    ? doc.grandTotal
    : estimatedFreight !== undefined ? roundMoney(totalAmount + estimatedFreight) : undefined;

  return {
    id: String((doc._id ?? doc.id ?? '').toString()),
    quotationNo: String(doc.quotationNo ?? ''),
    customerId,
    ...(summary ? { customer: summary } : {}),
    title: String(doc.title ?? ''),
    items,
    currency: (doc.currency as QuotationCurrency) ?? 'USD',
    totalAmount,
    ...(doc.exchangeRate ? { exchangeRate: doc.exchangeRate as QuotationExchangeRate } : {}),
    ...(doc.incoterm ? { incoterm: doc.incoterm as QuotationDto['incoterm'] } : {}),
    ...(doc.shippingMethod ? { shippingMethod: doc.shippingMethod as QuotationDto['shippingMethod'] } : {}),
    ...(doc.destinationPort ? { destinationPort: String(doc.destinationPort) } : {}),
    ...(estimatedFreight !== undefined ? { estimatedFreight } : {}),
    ...(grandTotal !== undefined ? { grandTotal } : {}),
    validityDate: doc.validityDate ? new Date(doc.validityDate as Date) : null,
    ...(doc.paymentTerms ? { paymentTerms: String(doc.paymentTerms) } : {}),
    ...(doc.leadTime ? { leadTime: String(doc.leadTime) } : {}),
    ...(doc.moq ? { moq: String(doc.moq) } : {}),
    ...(doc.notes ? { notes: String(doc.notes) } : {}),
    status: (doc.status as QuotationStatus) ?? 'draft',
    ...(doc.approvalStatus ? { approvalStatus: doc.approvalStatus as QuotationDto['approvalStatus'] } : {}),
    ...(doc.approvalNote ? { approvalNote: String(doc.approvalNote) } : {}),
    ...(doc.approvedBy ? { approvedBy: String(doc.approvedBy) } : {}),
    ...(doc.approvedAt ? { approvedAt: new Date(doc.approvedAt as Date) } : {}),
    version: Number(doc.version ?? 1),
    ...(doc.createdBy ? { createdBy: String(doc.createdBy) } : {}),
    createdAt: doc.createdAt as Date,
    updatedAt: doc.updatedAt as Date,
  };
}

function toDto(doc: QuotationDocument): QuotationDto {
  return toQuotationDto(doc.toObject({ virtuals: false, depopulate: false }) as unknown as Record<string, unknown>);
}

/* ------------------------------------------------------------------ */
/* 报价编号                                                            */
/* ------------------------------------------------------------------ */

function isDuplicateKeyError(err: unknown): boolean {
  const code = (err as { code?: number })?.code;
  return code === 11000;
}

/** 把底层写入错误映射成业务错误：编号重复 → 409，其余原样抛出 */
function mapWriteError(err: unknown): never {
  if (isDuplicateKeyError(err)) {
    throw ApiError.conflict('报价单编号已存在，请更换一个编号');
  }
  throw err;
}

/**
 * 生成报价编号：QT-YYYYMMDD-NNN（NNN 为当天序号，从 001 起）。
 * 用「当天已有数量」作为起点并逐个探测是否被占用。并发时由创建操作及唯一索引分配最终编号。
 */
async function generateQuotationNo(actor?: AuthUser): Promise<string> {
  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const base = await Quotation.countDocuments({ ...projectScope(actor), createdAt: { $gte: startOfToday } });

  for (let seq = base + 1; seq <= base + 500; seq += 1) {
    const candidate = `QT-${ymd}-${String(seq).padStart(3, '0')}`;
    // eslint-disable-next-line no-await-in-loop
    const exists = await Quotation.findOne({ ...projectScope(actor), quotationNo: candidate }).select('_id');
    if (!exists) return candidate;
  }
  // 极端兜底（同一天生成上千份）：附加时间戳片段，保证唯一
  return `QT-${ymd}-${now.getTime().toString(36).toUpperCase()}`;
}

/** 解析最终使用的报价编号：用户自定义则查重，未提供则自动生成 */
async function resolveQuotationNo(provided?: string, excludeId?: string, actor?: AuthUser): Promise<string> {
  if (provided) {
    const dupFilter: FilterQuery<IQuotation> = { ...projectScope(actor), quotationNo: provided };
    if (excludeId) dupFilter._id = { $ne: new Types.ObjectId(excludeId) };
    const dup = await Quotation.findOne(dupFilter).select('_id');
    if (dup) throw ApiError.conflict(`报价单编号已存在：${provided}`);
    return provided;
  }
  return generateQuotationNo(actor);
}

/* ------------------------------------------------------------------ */
/* 查询                                                                */
/* ------------------------------------------------------------------ */

function buildQuotationFilter(query: ListQuotationsQuery): FilterQuery<IQuotation> {
  const filter: Record<string, unknown> = {};
  if (query.customerId) filter.customerId = new Types.ObjectId(query.customerId);
  if (query.status && query.status !== 'all') filter.status = query.status;
  if (query.approvalStatus && query.approvalStatus !== 'all') filter.approvalStatus = query.approvalStatus;
  if (query.currency) filter.currency = query.currency;
  if (query.search) {
    const regex = new RegExp(escapeRegExp(query.search.trim()), 'i');
    filter.$or = [{ quotationNo: regex }, { title: regex }];
  }
  return filter as FilterQuery<IQuotation>;
}

/** 顶层报价单列表（分页 / 筛选）；未指定 customerId 时按可见范围收敛 */
export async function listQuotations(query: ListQuotationsQuery, actor?: AuthUser): Promise<Paginated<QuotationDto>> {
  const { page, limit, skip, sortBy, sortOrder } = parsePagination(query as unknown as Record<string, unknown>, {
    allowedSortFields: sortableFields.quotation,
    defaultSortBy: 'createdAt',
  });

  const filter = { $and: [buildQuotationFilter(query), await customerRefScope(actor, { salesTeam: true })] } as FilterQuery<IQuotation>;
  const sortSpec: Record<string, 1 | -1> = {};
  sortSpec[sortBy] = sortOrder;
  sortSpec._id = -1;

  const [rawItems, total] = await Promise.all([
    Quotation.find(filter)
      .sort(sortSpec)
      .skip(skip)
      .limit(limit)
      .populate('customerId', 'name company email status')
      .lean(),
    Quotation.countDocuments(filter),
  ]);

  const items = rawItems as unknown as Record<string, unknown>[];
  return buildPaginated(items.map(toQuotationDto), total, page, limit);
}

/** 某客户的报价单（按创建时间倒序），供客户详情页展示 */
export async function listCustomerQuotations(customerId: string, limit = 200, actor?: AuthUser): Promise<QuotationDto[]> {
  if (!Types.ObjectId.isValid(customerId)) {
    throw ApiError.badRequest('客户 ID 格式不正确');
  }
  const docs = await Quotation.find({ customerId: new Types.ObjectId(customerId), ...projectScope(actor) })
    .sort({ createdAt: -1 })
    .limit(limit);
  return docs.map(toDto);
}

/** 顶层查看单份报价单详情（业务员仅限自己名下客户） */
export async function getQuotation(id: string, actor?: AuthUser): Promise<QuotationDto> {
  if (!Types.ObjectId.isValid(id)) throw ApiError.badRequest('报价单 ID 格式不正确');
  const doc = await Quotation.findOne({ _id: id, ...projectScope(actor) }).populate('customerId', 'name company email status ownerId projectId');
  if (!doc) throw ApiError.notFound(`报价单不存在或已被删除（id=${id}）`);
  const customer = doc.customerId as unknown as { ownerId?: unknown; projectId?: Types.ObjectId } | null;
  if (!customer || String(customer.projectId) !== String(doc.projectId)) throw ApiError.notFound('报价单不存在或已被移入回收站');
  assertSalesCustomerAccess(actor, customer.ownerId, doc.projectId);
  return toDto(doc);
}

/** 嵌套查看：某客户下的单份报价单（客户归属校验在控制器 getCustomerByIdOrThrow 完成） */
export async function getCustomerQuotation(customerId: string, quotationId: string, actor?: AuthUser): Promise<QuotationDto> {
  if (!Types.ObjectId.isValid(customerId)) throw ApiError.badRequest('客户 ID 格式不正确');
  if (!Types.ObjectId.isValid(quotationId)) throw ApiError.badRequest('报价单 ID 格式不正确');
  const doc = await Quotation.findOne({
    _id: new Types.ObjectId(quotationId),
    customerId: new Types.ObjectId(customerId),
    ...projectScope(actor),
  });
  if (!doc) throw ApiError.notFound('报价单不存在或无权访问');
  return toDto(doc);
}

/* ------------------------------------------------------------------ */
/* 增 / 改 / 删                                                        */
/* ------------------------------------------------------------------ */

/** 显式联动：把客户按报价进度推进（best-effort，失败不阻断主流程） */
async function linkCustomerToQuotationStage(
  customerId: string,
  currentStatus: CustomerStatus | undefined,
  target: 'quoting' | 'negotiating' | 'won',
  actor?: AuthUser,
): Promise<void> {
  if (!currentStatus || currentStatus === 'won') return;
  if (target === 'quoting' && !QUOTING_LINKABLE_FROM.includes(currentStatus)) return;
  if (target === 'negotiating' && ['negotiating', 'won', 'lost'].includes(currentStatus)) return;
  try {
    // 复用成熟的状态更新逻辑：内部会做改动快照 + 写入 Timeline 状态变化事件
    await updateCustomer(customerId, { status: target }, actor, { systemStatus: true });
  } catch (error) {
    logger.warn(`联动客户状态为「${target}」失败（已忽略）: customer=${customerId} ${(error as Error).message}`);
  }
}

function assertExpectedExchangeRate(expected: string | undefined, rate?: QuotationExchangeRate): void {
  if (expected && rate?.version !== expected) {
    throw ApiError.conflict('报价汇率已更新或过期，请重新核价');
  }
}

/** 新建报价单 */
export async function createQuotation(
  customerId: string,
  input: CreateQuotationInput,
  actor?: AuthUser,
  options?: { dealId?: string; rfqSourceId?: Types.ObjectId; session?: ClientSession },
): Promise<QuotationDto> {
  if (!Types.ObjectId.isValid(customerId)) {
    throw ApiError.badRequest('客户 ID 格式不正确');
  }
  const customer = await Customer.findOne({ _id: customerId, ...projectScope(actor) }).select('_id status ownerId projectId').session(options?.session ?? null);
  if (!customer) {
    throw ApiError.notFound(`客户不存在或已被删除（id=${customerId}）`);
  }
  assertSalesCustomerAccess(actor, customer.ownerId, customer.projectId);

  const { items, totalAmount } = computeQuotationTotals(input.items);
  const projectId = requireProjectId(actor);
  const dealId = options?.dealId && actor ? (await dealQuotationScope(customerId, options.dealId, actor)).dealId : undefined;
  const exchangeRate = activeExchangeRate(await getProjectExchangeRate(projectId));
  assertExpectedExchangeRate(input.expectedExchangeRateVersion, exchangeRate);
  const approval = await quotationApprovalPolicy(projectId, { items, currency: input.currency, exchangeRate }, options?.session);
  const status = approval.required && isOfficialQuotationStatus(input.status) ? 'draft' : input.status;
  const fields: Partial<IQuotation> = {
    projectId,
    ...(dealId ? { dealId } : {}),
    ...(options?.rfqSourceId ? { rfqSourceId: options.rfqSourceId } : {}),
    exchangeRate,
    customerId: customer._id,
    title: input.title,
    items: items.map(({ productId, ...item }) => ({
      ...item,
      ...(productId ? { productId: new Types.ObjectId(productId) } : {}),
    })),
    currency: input.currency,
    totalAmount,
    ...(input.incoterm ? { incoterm: input.incoterm } : {}),
    ...(input.shippingMethod ? { shippingMethod: input.shippingMethod } : {}),
    ...(input.destinationPort ? { destinationPort: input.destinationPort } : {}),
    ...(input.estimatedFreight !== undefined ? {
      estimatedFreight: roundMoney(input.estimatedFreight),
      grandTotal: roundMoney(totalAmount + roundMoney(input.estimatedFreight)),
    } : {}),
    validityDate: input.validityDate,
    paymentTerms: input.paymentTerms,
    leadTime: input.leadTime,
    moq: input.moq,
    notes: input.notes,
    status,
    ...(approval.required ? { approvalStatus: 'pending_approval' } : {}),
    ...(status === 'sent' ? { globalSiteSentAt: new Date() } : {}),
    createdBy: actor ? new Types.ObjectId(actor.id) : undefined,
  };
  const provided = input.quotationNo
    ? await resolveQuotationNo(input.quotationNo, undefined, actor)
    : undefined;
  let doc: QuotationDocument | undefined;
  for (let attempt = 0; attempt < MAX_AUTO_NUMBER_ATTEMPTS; attempt++) {
    const quotationNo = provided ?? await generateQuotationNo(actor);
    try {
      doc = await new Quotation({ ...fields, quotationNo }).save({ session: options?.session });
      break;
    } catch (error) {
      const keyPattern = (error as { keyPattern?: Record<string, number> })?.keyPattern;
      if (options?.session) throw error;
      if (provided || !isDuplicateKeyError(error) || keyPattern?.quotationNo !== 1 || keyPattern.projectId !== 1) {
        mapWriteError(error);
      }
    }
  }
  if (!doc) throw ApiError.conflict('自动报价编号并发冲突，请重试');

  if (status !== 'draft' || input.markCustomerAsQuoting) {
    await linkCustomerToQuotationStage(String(customer._id), customer.status, 'quoting', actor);
  }

  logger.info(`新建报价单: ${doc.quotationNo} customer=${customerId} total=${totalAmount} ${input.currency}`);
  return toDto(doc);
}

/** 编辑报价单（不含客户状态联动）；只 $set 明确提供的字段 */
export async function updateQuotation(
  customerId: string,
  quotationId: string,
  input: UpdateQuotationInput,
  actor?: AuthUser,
  condition?: QuotationPrecondition,
): Promise<QuotationDto> {
  if (!Types.ObjectId.isValid(customerId)) throw ApiError.badRequest('客户 ID 格式不正确');
  if (!Types.ObjectId.isValid(quotationId)) throw ApiError.badRequest('报价单 ID 格式不正确');

  const customer = await Customer.findOne({ _id: customerId, ...projectScope(actor) }).select('_id ownerId projectId');
  if (!customer) throw ApiError.notFound(`客户不存在或已被删除（id=${customerId}）`);
  assertSalesCustomerAccess(actor, customer.ownerId, customer.projectId);

  const filter = { _id: new Types.ObjectId(quotationId), customerId: customer._id, ...projectScope(actor) };
  const existing = await Quotation.findOne(filter)
    .select('currency exchangeRate estimatedFreight totalAmount version items status approvalStatus +approvalFingerprint').lean();
  if (!existing) throw ApiError.notFound('报价单不存在或无权修改');
  assertQuotationMatch(existing, condition);
  const changesCurrency = input.currency !== undefined && input.currency !== (existing.currency ?? 'USD');
  if (changesCurrency && (!input.items || (existing.estimatedFreight && input.estimatedFreight === undefined))) {
    throw ApiError.badRequest('变更报价币种时，请同时提供新币种的全部明细价格和运费');
  }
  const exchangeRate = changesCurrency
    ? activeExchangeRate(await getProjectExchangeRate(requireProjectId(actor)))
    : existing.exchangeRate;
  assertExpectedExchangeRate(input.expectedExchangeRateVersion, exchangeRate);

  const patch: Record<string, unknown> = {};
  if (input.title !== undefined) patch.title = input.title;
  if (input.currency !== undefined) patch.currency = input.currency;
  if (input.paymentTerms !== undefined) patch.paymentTerms = input.paymentTerms;
  if (input.incoterm !== undefined) patch.incoterm = input.incoterm;
  if (input.shippingMethod !== undefined) patch.shippingMethod = input.shippingMethod;
  if (input.destinationPort !== undefined) patch.destinationPort = input.destinationPort;
  if (input.estimatedFreight !== undefined) patch.estimatedFreight = roundMoney(input.estimatedFreight);
  if (input.leadTime !== undefined) patch.leadTime = input.leadTime;
  if (input.moq !== undefined) patch.moq = input.moq;
  if (input.notes !== undefined) patch.notes = input.notes;
  if (input.status !== undefined) patch.status = input.status;
  // validityDate：null = 显式清除，Date = 设置；未传（undefined）= 不改动
  if (input.validityDate !== undefined) patch.validityDate = input.validityDate;
  // 明细变更 → 后端重算每行金额与总金额（findOneAndUpdate 不触发模型钩子，故此处必须显式计算）
  if (input.items !== undefined) {
    const { items, totalAmount } = computeQuotationTotals(input.items);
    patch.items = items.map((it) => ({
      ...it,
      ...(it.productId ? { productId: new Types.ObjectId(it.productId) } : {}),
    }));
    patch.totalAmount = totalAmount;
  }
  if (input.items !== undefined || input.estimatedFreight !== undefined) {
    patch.grandTotal = roundMoney(Number(patch.totalAmount ?? existing.totalAmount ?? 0)
      + Number(patch.estimatedFreight ?? existing.estimatedFreight ?? 0));
  }
  if (exchangeRate && changesCurrency) patch.exchangeRate = exchangeRate;
  if (input.quotationNo !== undefined) {
    patch.quotationNo = await resolveQuotationNo(input.quotationNo, quotationId, actor);
  }

  const policy = await quotationApprovalPolicy(customer.projectId, {
    items: input.items ?? existing.items, currency: input.currency ?? existing.currency ?? 'USD', exchangeRate,
  });
  const approvedEdit = existing.approvalStatus === 'approved' && Object.keys(patch).some(field => field !== 'status');
  const needsReview = approvedEdit || (policy.required && !canIssueQuotation(existing, policy));
  const unset: Record<string, 1> = {};
  if (changesCurrency && !exchangeRate) unset.exchangeRate = 1;
  if (needsReview) {
    patch.approvalStatus = 'pending_approval';
    unset.approvalFingerprint = 1;
    unset.approvedBy = 1;
    unset.approvedAt = 1;
  }
  if ((needsReview || !canIssueQuotation(existing, policy)) && isOfficialQuotationStatus(input.status ?? existing.status)) {
    patch.status = 'draft';
  }

  let doc: QuotationDocument | null;
  try {
    doc = await Quotation.findOneAndUpdate(
      { ...filter, version: existing.version ?? null },
      { $set: patch, $inc: { version: 1 }, ...(Object.keys(unset).length ? { $unset: unset } : {}),
        ...(patch.status === 'sent' ? { $min: { globalSiteSentAt: new Date() } } : {}) },
      { new: true, runValidators: true },
    );
  } catch (error) {
    mapWriteError(error);
  }
  if (!doc) throw condition ? quotationVersionConflict() : ApiError.conflict('报价已被修改或删除，请刷新后重试');

  logger.info(`编辑报价单: ${doc.quotationNo} customer=${customerId}`);
  return toDto(doc);
}

/** 更新报价单状态；可选显式联动客户状态到「报价中」 */
async function writeQuotationStatus(
  customerId: string,
  quotationId: string,
  input: UpdateQuotationStatusInput,
  actor?: AuthUser,
  session?: ClientSession,
  condition?: QuotationPrecondition,
) {
  if (!Types.ObjectId.isValid(customerId)) throw ApiError.badRequest('客户 ID 格式不正确');
  if (!Types.ObjectId.isValid(quotationId)) throw ApiError.badRequest('报价单 ID 格式不正确');

  const customer = await Customer.findOne({ _id: customerId, ...projectScope(actor) }).select('_id status ownerId projectId').session(session ?? null);
  if (!customer) throw ApiError.notFound(`客户不存在或已被删除（id=${customerId}）`);
  assertSalesCustomerAccess(actor, customer.ownerId, customer.projectId);

  const filter = { _id: new Types.ObjectId(quotationId), customerId: customer._id, ...projectScope(actor) };
  const existing = await Quotation.findOne(filter)
    .select('items currency exchangeRate version approvalStatus +approvalFingerprint').session(session ?? null).lean();
  if (!existing) throw ApiError.notFound('报价单不存在或无权修改');
  assertQuotationMatch(existing, condition);
  const current = { ...filter, version: existing.version ?? null };
  if (isOfficialQuotationStatus(input.status)) {
    const policy = await quotationApprovalPolicy(customer.projectId, {
      items: existing.items, currency: existing.currency ?? 'USD', exchangeRate: existing.exchangeRate,
    }, session);
    if (!canIssueQuotation(existing, policy)) {
      if (!['pending_approval', 'rejected'].includes(existing.approvalStatus ?? '')) {
        await Quotation.updateOne(current, {
          $set: { approvalStatus: 'pending_approval' }, $inc: { version: 1 },
          $unset: { approvalFingerprint: 1, approvedBy: 1, approvedAt: 1 },
        }, { session });
      }
      throw ApiError.conflict('报价须经主管审批后方可标为正式发送或推进');
    }
  }
  const doc = await Quotation.findOneAndUpdate(
    current,
    { $set: { status: input.status }, $inc: { version: 1 }, ...(input.status === "sent" ? {$min:{globalSiteSentAt:new Date()}} : {}) },
    { new: true, runValidators: true, session },
  );
  if (!doc) throw condition ? quotationVersionConflict() : ApiError.conflict('报价已变更，请刷新后重试');
  return { doc, customer };
}

async function finishQuotationStatus(
  { doc, customer }: Awaited<ReturnType<typeof writeQuotationStatus>>,
  input: UpdateQuotationStatusInput,
  actor?: AuthUser,
): Promise<QuotationDto> {
  const nextStage = input.status === 'accepted'
    ? 'won'
    : input.status === 'negotiating'
      ? 'negotiating'
      : (input.status === 'sent' || input.markCustomerAsQuoting)
        ? 'quoting'
        : null;
  if (nextStage) {
    await linkCustomerToQuotationStage(String(customer._id), customer.status, nextStage, actor);
  }

  logger.info(`更新报价单状态: ${doc.quotationNo} -> ${input.status}`);
  return toDto(doc);
}

export async function updateQuotationStatus(
  customerId: string, quotationId: string, input: UpdateQuotationStatusInput, actor?: AuthUser,
  condition?: QuotationPrecondition,
): Promise<QuotationDto> {
  return finishQuotationStatus(await writeQuotationStatus(customerId, quotationId, input, actor, undefined, condition), input, actor);
}

export async function bulkUpdateQuotationStatus(
  entries: { customerId: string; quotationId: string; expectedVersion?: number }[],
  input: UpdateQuotationStatusInput,
  actor: AuthUser,
): Promise<QuotationDto[]> {
  const hello = await mongoose.connection.db?.admin().command({ hello: 1 });
  if (!hello?.setName && hello?.msg !== 'isdbgrid') throw ApiError.conflict('批量报价状态操作需要支持事务的 MongoDB 副本集');
  const committed = await mongoose.connection.transaction(async session => {
    const rows: Awaited<ReturnType<typeof writeQuotationStatus>>[] = [];
    for (const entry of entries) {
      rows.push(await writeQuotationStatus(entry.customerId, entry.quotationId, input, actor, session,
        entry.expectedVersion === undefined ? undefined : { id: entry.quotationId.toLowerCase(), version: entry.expectedVersion }));
    }
    return rows;
  });
  const result: QuotationDto[] = [];
  for (const row of committed) result.push(await finishQuotationStatus(row, input, actor));
  return result;
}

/** 删除报价单（必须属于该客户，双条件防越权） */
export async function deleteQuotation(
  customerId: string,
  quotationId: string,
  actor?: AuthUser,
  condition?: QuotationPrecondition,
): Promise<{ id: string; deleted: number }> {
  if (!Types.ObjectId.isValid(customerId)) throw ApiError.badRequest('客户 ID 格式不正确');
  if (!Types.ObjectId.isValid(quotationId)) throw ApiError.badRequest('报价单 ID 格式不正确');

  const customer = await Customer.findOne({ _id: customerId, ...projectScope(actor) }).select('_id ownerId projectId');
  if (!customer) throw ApiError.notFound(`客户不存在或已被删除（id=${customerId}）`);
  assertSalesCustomerAccess(actor, customer.ownerId, customer.projectId);

  const filter = {
    _id: new Types.ObjectId(quotationId),
    customerId: new Types.ObjectId(customerId),
    ...projectScope(actor),
  };
  const existing = await Quotation.findOne(filter).select('_id version').lean();
  if (!existing) throw ApiError.notFound('报价单不存在或已被删除');
  assertQuotationMatch(existing, condition);
  const { deletedCount } = await Quotation.deleteOne({ ...filter, version: existing.version ?? null });
  if (!deletedCount) throw condition ? quotationVersionConflict() : ApiError.conflict('报价已变更，请刷新后重试');

  logger.info(`删除报价单: customer=${customerId} quotation=${quotationId}`);
  return { id: quotationId, deleted: deletedCount ?? 0 };
}

/* ------------------------------------------------------------------ */
/* 工作台聚合：状态 KPI / 同款历史报价参考 / 内部审批流                 */
/* ------------------------------------------------------------------ */

export async function getQuotationSummary(actor?: AuthUser): Promise<{
  total: number;
  draft: number;
  sent: number;
  negotiating: number;
  accepted: number;
  pendingApproval: number;
  acceptedAmount: number;
  activePipelineAmount: number;
  unconvertedCount: number;
}> {
  const filter = await customerRefScope(actor, { salesTeam: true });
  const docs = await Quotation.find(filter)
    .select('status approvalStatus totalAmount grandTotal estimatedFreight currency exchangeRate')
    .lean();
  let draft = 0;
  let sent = 0;
  let negotiating = 0;
  let accepted = 0;
  let pendingApproval = 0;
  let acceptedAmount = 0;
  let activePipelineAmount = 0;
  let unconvertedCount = 0;
  for (const d of docs) {
    const amt = reportQuotationAmount(d);
    if (amt === undefined && ['sent', 'negotiating', 'accepted'].includes(d.status)) unconvertedCount += 1;
    if (d.status === 'draft') draft += 1;
    else if (d.status === 'sent') { sent += 1; activePipelineAmount += amt ?? 0; }
    else if (d.status === 'negotiating') { negotiating += 1; activePipelineAmount += amt ?? 0; }
    else if (d.status === 'accepted') { accepted += 1; acceptedAmount += amt ?? 0; }
    if (d.approvalStatus === 'pending_approval') pendingApproval += 1;
  }
  return {
    total: docs.length,
    draft,
    sent,
    negotiating,
    accepted,
    pendingApproval,
    acceptedAmount: roundMoney(acceptedAmount),
    activePipelineAmount: roundMoney(activePipelineAmount),
    unconvertedCount,
  };
}

export interface ProductHistoricalQuoteRef {
  quotationId: string;
  quotationNo: string;
  customerName: string;
  customerCountry?: string;
  productName: string;
  sku?: string;
  quantity: number;
  unitPrice: number;
  currency: QuotationCurrency;
  status: QuotationStatus;
  createdAt: Date;
}

export async function listProductHistoricalQuotes(
  query: string,
  actor?: AuthUser,
  limit = 6,
): Promise<ProductHistoricalQuoteRef[]> {
  const q = query.trim();
  if (!q) return [];
  const rx = new RegExp(escapeRegExp(q), 'i');
  const filter = {
    $and: [
      await customerRefScope(actor),
      {
        $or: [
          { 'items.productName': rx },
          { 'items.sku': rx },
          { 'items.model': rx },
        ],
      },
    ],
  };
  const docs = await Quotation.find(filter)
    .sort({ createdAt: -1 })
    .limit(30)
    .populate('customerId', 'name company country')
    .lean();
  const refs: ProductHistoricalQuoteRef[] = [];
  for (const doc of docs) {
    const cust = doc.customerId as unknown as { name?: string; company?: string; country?: string } | null;
    for (const item of doc.items ?? []) {
      if (rx.test(item.productName) || (item.sku && rx.test(item.sku)) || (item.model && rx.test(item.model))) {
        refs.push({
          quotationId: String(doc._id),
          quotationNo: doc.quotationNo,
          customerName: cust?.company || cust?.name || '客户',
          customerCountry: cust?.country,
          productName: item.productName,
          sku: item.sku,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          currency: doc.currency,
          status: doc.status,
          createdAt: doc.createdAt,
        });
        if (refs.length >= limit) return refs;
      }
    }
  }
  return refs;
}

export async function submitQuotationApproval(id: string, note: string | undefined, actor: AuthUser, condition?: QuotationPrecondition): Promise<QuotationDto> {
  if (!Types.ObjectId.isValid(id)) throw ApiError.badRequest('报价单 ID 格式不正确');
  const existing = await Quotation.findOne({ _id: id, ...projectScope(actor) })
    .populate('customerId', 'ownerId projectId');
  if (!existing) throw ApiError.notFound('报价单不存在或无权访问');
  const cust = existing.customerId as unknown as { ownerId?: unknown } | null;
  if (!cust) throw ApiError.notFound('报价单不存在或已被移入回收站');
  const { projectId: customerProject } = cust as { projectId?: unknown };
  if (String(customerProject) !== String(existing.projectId)) throw ApiError.notFound('报价客户不属于当前项目');
  assertSalesCustomerAccess(actor, cust.ownerId, existing.projectId);
  assertQuotationMatch(existing, condition);

  const saved = await Quotation.findOneAndUpdate({ _id: id, ...projectScope(actor), version: existing.version ?? null }, {
    $set: { approvalStatus: 'pending_approval', ...(note === undefined ? {} : { approvalNote: note.trim() }) },
    $unset: { approvedBy: 1, approvedAt: 1, approvalFingerprint: 1 },
    $inc: { version: 1 },
  }, { new: true, runValidators: true });
  if (!saved) throw condition ? quotationVersionConflict() : ApiError.conflict('报价已变更，请刷新后重试');
  return toDto(saved);
}

export async function reviewQuotationApproval(
  id: string,
  decision: 'approved' | 'rejected',
  note: string | undefined,
  actor: AuthUser,
  condition?: QuotationPrecondition,
): Promise<QuotationDto> {
  if (!isProjectManager(actor) && !actor.managedSalesUserIds?.length) {
    throw ApiError.forbidden('仅管理员或当前销售组长可审批报价单');
  }
  if (!Types.ObjectId.isValid(id)) throw ApiError.badRequest('报价单 ID 格式不正确');
  const scope = { _id: id, ...projectScope(actor) };
  const existing = await Quotation.findOne(scope).populate('customerId', 'ownerId projectId');
  if (!existing) throw ApiError.notFound('报价单不存在或无权访问');
  if (!existing.customerId) throw ApiError.notFound('报价单不存在或已被移入回收站');
  const customer = existing.customerId as unknown as { ownerId?: Types.ObjectId; projectId: Types.ObjectId };
  if (String(customer.projectId) !== String(existing.projectId)) throw ApiError.notFound('报价客户不属于当前项目');
  assertSalesCustomerAccess(actor, customer.ownerId, existing.projectId);
  assertQuotationMatch(existing, condition);
  if (!isProjectManager(actor) && [String(existing.createdBy ?? ''), String(customer.ownerId ?? '')].includes(actor.id)) {
    throw ApiError.forbidden('销售组长自己的报价由项目管理员审批');
  }
  const policy = await quotationApprovalPolicy(existing.projectId, existing);
  if (existing.approvalStatus !== 'pending_approval' && !policy.required) {
    throw ApiError.conflict('报价当前无需审批');
  }
  const saved = await Quotation.findOneAndUpdate({ ...scope, version: existing.version ?? null }, {
    $set: {
      approvalStatus: decision, ...(note === undefined ? {} : { approvalNote: note.trim() }),
      approvedBy: new Types.ObjectId(actor.id), approvedAt: new Date(),
      ...(decision === 'approved' ? { approvalFingerprint: policy.fingerprint } : {}),
    },
    ...(decision === 'rejected' ? { $unset: { approvalFingerprint: 1 } } : {}),
    $inc: { version: 1 },
  }, { new: true, runValidators: true });
  if (!saved) throw condition ? quotationVersionConflict() : ApiError.conflict('报价已变更，请刷新后重试');
  return toDto(saved);
}
