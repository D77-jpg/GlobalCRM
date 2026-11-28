/**
 * 客户业务逻辑
 * ------------------------------------------------------------------
 * 所有数据库访问都收敛在这里，controller 只做「参数 → 调用 → 响应」。
 */
import mongoose, { Types, type AnyKeys, type ClientSession, type FilterQuery } from 'mongoose';
import { Customer, CustomerEvent, DevelopmentLetter, OutreachAutomationEnrollment, User, type CustomerDocument, type ICustomer } from '../models';
import { MailMessage } from '../models/MailMessage';
import { CUSTOMER_STATUS, type CustomerStatus, type CustomerSource } from '../constants';
import { ApiError } from '../utils/ApiError';
import { buildPaginated, parsePagination, sortableFields, type Paginated } from '../utils/pagination';
import { countryAliasList, normalizeCountry, resolveCountry } from '../utils/country';
import { assertNoCustomerDuplicate, buildDuplicateIndex, canDiscloseDuplicate, describeDuplicate, findCustomerDuplicates, lookupDuplicate, websiteHost } from './customer-duplicate';
import { businessEmailDomain } from '../utils/business-email-domain';
import { escapeRegExp } from '../utils/text';
import { assertCustomerAccess, assertSalesCustomerAccess, customerScope, isAdmin, isProjectManager, projectScope, requireProjectId, salesCustomerScope } from '../utils/access';
import { createLogger } from '../config/logger';
import { importRowSchema } from '../validators/customer.validator';
import { recordCustomerChanges } from './timeline.service';
import { recordAudit } from './audit.service';
import type { AuthUser } from '../types/express';
import type {
  CreateCustomerInput,
  HandoffCustomerInput,
  ImportCustomersInput,
  ImportRow,
  ListCustomersQuery,
  UpdateCustomerInput,
} from '../validators/customer.validator';
import { cancelPendingOutreachLetters } from './outreach-followup.service';

const logger = createLogger('customer-service');

function followUpDayBounds(now = new Date()) {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return { today, tomorrow };
}

/** 负责人摘要（populate 后转出的对外结构） */
export interface OwnerDto {
  id: string;
  name: string;
}

/** 对外输出的客户 DTO：id 为字符串，ownerId 扁平化，附带 owner 摘要 */
export interface CustomerDto extends Omit<ICustomer, 'ownerId'> {
  id: string;
  ownerId?: string;
  owner?: OwnerDto | null;
}

/** 把 lean() 查询结果（可能 populate 了 ownerId）转换成对外 DTO */
function toCustomerDto(raw: Record<string, unknown>): CustomerDto {
  const { _id, ownerId, ...rest } = raw as Record<string, unknown> & { _id: Types.ObjectId };

  let ownerIdStr: string | undefined;
  let owner: OwnerDto | null = null;

  if (ownerId && typeof ownerId === 'object') {
    const populated = ownerId as { _id?: Types.ObjectId; displayName?: string; username?: string };
    if (populated._id) {
      ownerIdStr = populated._id.toString();
      owner = { id: ownerIdStr, name: populated.displayName?.trim() || populated.username || '未命名用户' };
    }
  } else if (ownerId) {
    ownerIdStr = String(ownerId);
  }

  return { ...rest, id: _id.toString(), ownerId: ownerIdStr, owner } as CustomerDto;
}

/* ------------------------------------------------------------------ */
/* 查询构造                                                            */
/* ------------------------------------------------------------------ */

/** 由列表查询参数构造 Mongo filter */
export function buildCustomerFilter(query: ListCustomersQuery): FilterQuery<ICustomer> {
  // 内部用宽松类型构造，最后统一断言，避开 FilterQuery 在 $and/$or 上的苛刻推导
  const filter: Record<string, unknown> = {};

  if (query.search) {
    // 转义用户输入，避免正则注入 / ReDoS
    const regex = new RegExp(escapeRegExp(query.search.trim()), 'i');
    filter.$or = [{ name: regex }, { company: regex }, { email: regex }, { phone: regex }, { industry: regex }];
  }

  if (query.status && query.status !== 'all') {
    filter.status = query.status;
  }
  if (query.industry) {
    filter.industry = new RegExp(escapeRegExp(query.industry.trim()), 'i');
  }
  // 国家筛选：库里可能还存着 UK / England / 英国 等不同写法，
  // 所以用「该国家的全部已知写法」做精确匹配，避免归一前后筛不到。
  if (query.country) {
    const aliases = countryAliasList(query.country).map((alias) => escapeRegExp(alias));
    filter.country = new RegExp(`^(${aliases.join('|')})$`, 'i');
  }
  if (query.grade) {
    filter.grade = query.grade.trim();
  }
  if (query.source) {
    filter.source = query.source;
  }
  // 业务来源筛选：'all' / 空 = 不限；其余精确匹配（兼容 Excel 导入的自定义来源）
  if (query.leadSource && query.leadSource !== 'all') {
    if (query.leadSource === 'globalsite') { const and=(filter.$and??[]) as Record<string, unknown>[]; filter.$and=[...and,{$or:[{leadSource:'globalsite'},{globalSiteSource:true}]}]; }
    else filter.leadSource = query.leadSource.trim();
  }
  // 优先级筛选：'all' = 不限
  if (query.priority && query.priority !== 'all') {
    filter.priority = query.priority;
  }
  if (query.hasEmail === true) {
    filter.email = { $exists: true, $nin: [null, ''] };
  } else if (query.hasEmail === false) {
    const existingAnd = (filter.$and as Record<string, unknown>[] | undefined) ?? [];
    filter.$and = [...existingAnd, { $or: [{ email: { $exists: false } }, { email: null }, { email: '' }] }];
  }
  if (query.createdFrom || query.createdTo) {
    filter.createdAt = {
      ...(query.createdFrom ? { $gte: query.createdFrom } : {}),
      ...(query.createdTo ? { $lte: query.createdTo } : {}),
    };
  }

  // 标签精确匹配（tags 为数组，Mongo 会自动匹配数组内元素）
  if (query.tag) {
    filter.tags = query.tag.trim();
  }

  // 负责人筛选：all / 空 = 不限；unassigned = 未分配；其余为具体用户 id
  if (query.ownerId && query.ownerId !== 'all' && query.ownerId !== '') {
    if (query.ownerId === 'unassigned') {
      const existingAnd = (filter.$and as Record<string, unknown>[] | undefined) ?? [];
      filter.$and = [...existingAnd, { $or: [{ ownerId: { $exists: false } }, { ownerId: null }] }];
    } else {
      filter.ownerId = new Types.ObjectId(query.ownerId);
    }
  }

  // 跟进时间筛选：以本地时区「今天 0 点」为分界
  if (query.followUp && query.followUp !== 'all') {
    const { today: startOfToday, tomorrow: startOfTomorrow } = followUpDayBounds();

    if (query.followUp === 'overdue') {
      filter.nextFollowUpAt = { $lt: startOfToday };
    } else if (query.followUp === 'today') {
      filter.nextFollowUpAt = { $gte: startOfToday, $lt: startOfTomorrow };
    } else if (query.followUp === 'upcoming') {
      filter.nextFollowUpAt = { $gte: startOfTomorrow };
    }
  }

  return filter as FilterQuery<ICustomer>;
}

export async function listDueFollowUpCustomers(actor: AuthUser, input: { afterAt?: string; afterId?: string }) {
  if (!actor.organizationId || !Types.ObjectId.isValid(actor.organizationId)) throw ApiError.forbidden();
  const { tomorrow } = followUpDayBounds();
  const after = input.afterAt && input.afterId ? {
    $or: [
      { nextFollowUpAt: { $gt: new Date(input.afterAt) } },
      { nextFollowUpAt: new Date(input.afterAt), _id: { $gt: new Types.ObjectId(input.afterId) } },
    ],
  } : {};
  const rows = await Customer.find({
    ...customerScope(actor), ...after, organizationId: actor.organizationId, nextFollowUpAt: { $type: 'date', $lt: tomorrow },
  }).select('name company nextFollowUpAt').sort({ nextFollowUpAt: 1, _id: 1 }).limit(21).lean();
  const items = rows.slice(0, 20).map(row => ({ id: String(row._id), name: row.company || row.name, at: row.nextFollowUpAt! }));
  const last = items.at(-1);
  return { items, next: last && rows.length > items.length ? { afterId: last.id, afterAt: last.at } : null };
}

/* ------------------------------------------------------------------ */
/* 列表 / 详情                                                         */
/* ------------------------------------------------------------------ */

export async function listCustomers(query: ListCustomersQuery, actor?: AuthUser): Promise<Paginated<CustomerDto>> {
  const { page, limit, skip, sortBy, sortOrder } = parsePagination(
    query as unknown as Record<string, unknown>,
    { allowedSortFields: sortableFields.customer, defaultSortBy: 'updatedAt' },
  );

  // 严格分配制：业务员只在「自己名下客户」范围内检索
  const filter = { $and: [buildCustomerFilter(query), salesCustomerScope(actor)] } as FilterQuery<ICustomer>;

  // 排序规格显式声明，避免 TS 把字面量 -1 推导成 number
  const sortSpec: Record<string, 1 | -1> = {};
  sortSpec[sortBy] = sortOrder;
  sortSpec._id = -1;

  const [rawItems, total] = await Promise.all([
    Customer.find(filter)
      .sort(sortSpec)
      .skip(skip)
      .limit(limit)
      .populate('ownerId', 'displayName username')
      .lean(),
    Customer.countDocuments(filter),
  ]);

  // lean() 不走 toJSON transform，这里手动补 id、去掉 _id，并把 populate 出的负责人转为 owner 摘要
  const items = rawItems as unknown as Record<string, unknown>[];
  const normalized = items.map((item) => toCustomerDto(item));

  return buildPaginated(normalized, total, page, limit);
}

/** 取单个客户，不存在直接抛 404 */
export async function getCustomerByIdOrThrow(id: string, actor?: AuthUser, options?: { salesTeam?: boolean }): Promise<CustomerDocument> {
  if (!Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest('客户 ID 格式不正确');
  }
  const customer = await Customer.findOne({ _id: id, ...projectScope(actor) });
  if (!customer) {
    throw ApiError.notFound(`客户不存在或已被删除（id=${id}）`);
  }
  // 业务员访问非自己名下客户 → 404（不泄露存在性）
  const assertAccess = options?.salesTeam ? assertSalesCustomerAccess : assertCustomerAccess;
  assertAccess(actor, customer.ownerId, customer.projectId);
  return customer as CustomerDocument;
}

export async function getCustomer(id: string, actor?: AuthUser, session?: ClientSession): Promise<CustomerDto> {
  if (!Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest('客户 ID 格式不正确');
  }
  const raw = await Customer.findOne({ _id: id, ...projectScope(actor) }).session(session ?? null)
    .populate('ownerId', 'displayName username').lean();
  if (!raw) {
    throw ApiError.notFound(`客户不存在或已被删除（id=${id}）`);
  }
  const record = raw as unknown as Record<string, unknown>;
  // populate 后 ownerId 为对象，assertCustomerAccess 内部已兼容两种形态
  assertSalesCustomerAccess(actor, record.ownerId, record.projectId);
  return toCustomerDto(record);
}

/* ------------------------------------------------------------------ */
/* 增删改                                                              */
/* ------------------------------------------------------------------ */

export async function createCustomer(
  input: CreateCustomerInput,
  actor?: AuthUser,
  options?: { agentCreationKey?: string; source?: CustomerSource; ownerId?: string; lastContactAt?: Date; status?: CustomerStatus; session?: ClientSession },
): Promise<CustomerDto> {
  // 查重：邮箱撞库直接拒绝（DB 唯一索引兜底，这里提前拦并说清撞的是哪一位客户）。
  // 同网站 / 同公司名只提示不拦——同一家公司的第二个联系人也是正常业务。
  await assertNoCustomerDuplicate(
    requireProjectId(actor),
    { email: input.email, website: input.website, company: input.company, name: input.name, phone: input.phone },
    { strictDomain: false, actor },
  );
  if (input.email && await Customer.exists({ projectId: requireProjectId(actor), email: input.email, archivedAt: { $type: 'date' } }).session(options?.session ?? null)) {
    throw ApiError.conflict('邮箱对应的客户已移入回收站，请联系管理员核对与恢复');
  }
  const payload: Record<string, unknown> = {
    ...input,
    // 客户状态由系统根据开发信、回复和报价推进；新建一律从待开发开始。
    status: options?.status ?? 'pending',
    // 国家统一成中文简称（UK / England / 英国 都存成「英国」）
    ...(typeof input.country === 'string' ? { country: normalizeCountry(input.country) ?? '' } : {}),
    projectId: requireProjectId(actor),
    source: (options?.source ?? 'manual') as CustomerSource,
    createdBy: actor ? new Types.ObjectId(actor.id) : undefined,
    ...(options?.lastContactAt ? { lastContactAt: options.lastContactAt } : {}),
    ...(options?.agentCreationKey ? { agentCreationKey: options.agentCreationKey } : {}),
  };
  // 严格分配制：业务员新建的客户强制归自己，忽略传入 ownerId；管理员可自由指定
  if (actor && !isAdmin(actor)) {
    payload.ownerId = new Types.ObjectId(actor.id);
  } else if (options?.ownerId) {
    payload.ownerId = new Types.ObjectId(options.ownerId);
  }
  if (actor && isAdmin(actor) && input.ownerId) {
    await requireAssignableOwner(input.ownerId, actor, options?.session);
  }
  const customer = await new Customer(payload as AnyKeys<ICustomer>).save({ session: options?.session });
  if (!options?.session) logger.info(`新建客户: ${customer.name} (${customer.id})`);
  // 重新读取以带出负责人摘要，保持与列表 / 详情一致的响应结构
  return getCustomer(customer.id, actor, options?.session);
}

export async function updateCustomer(
  id: string,
  input: UpdateCustomerInput,
  actor?: AuthUser,
  options?: { systemStatus?: boolean },
): Promise<CustomerDto> {
  if (!Types.ObjectId.isValid(id)) {
    throw ApiError.badRequest('客户 ID 格式不正确');
  }
  if (input.status !== undefined && !options?.systemStatus) {
    throw ApiError.badRequest('客户状态由系统根据开发信、回复和报价自动维护，不能手动修改');
  }

  // 先取改动前的快照，用于对比出「状态变化 / 下一次跟进时间变化」并写入活动时间线
  const before = await Customer.findOne({ _id: id, ...projectScope(actor) }).select('status nextFollowUpAt ownerId projectId').lean();
  if (!before) throw ApiError.notFound('客户不存在或已被删除');
  const assertAccess = options?.systemStatus ? assertSalesCustomerAccess : assertCustomerAccess;
  assertAccess(actor, before.ownerId, before.projectId);

  // 未传字段保持原值；显式空串清空文本；null 保留用于清除负责人 / 跟进时间。
  const patch = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
  // 国家统一成中文简称，避免同一个国家出现多种写法
  // 「United Kingdom / New Zealand」「Ireland (Dublin)」这类写法：取第一个认得的国家
  if (typeof patch.country === 'string') patch.country = resolveCountry(patch.country).value;
  // 严格分配制：业务员不能转移客户归属（负责人仅管理员可调整）
  if (actor && !isAdmin(actor)) delete patch.ownerId;
  if (patch.ownerId !== undefined && String(patch.ownerId ?? '') !== String(before.ownerId ?? '')) {
    if (patch.ownerId && actor) await requireAssignableOwner(String(patch.ownerId), actor);
    patch.ownerAssignedAt = new Date();
  }

  const customer = await Customer.findOneAndUpdate({
    _id: id, ...projectScope(actor), ownerId: before.ownerId ?? null,
  }, { $set: patch, ...(patch.ownerId ? { $unset: { publicPoolEnteredAt: 1 } } : {}) }, { new: true, runValidators: true });
  if (!customer) throw ApiError.notFound('客户不存在或已被删除');

  // 记录活动事件（best-effort，内部已 try/catch，不会阻断更新）
  await recordCustomerChanges(
    id,
    { status: before.status, nextFollowUpAt: before.nextFollowUpAt },
    { status: customer.status, nextFollowUpAt: customer.nextFollowUpAt },
    actor?.id,
    actor?.projectId,
  );

  // 重新读取以带出负责人摘要
  return getCustomer(id, actor);
}

async function requireAssignableOwner(id: string, actor: AuthUser, session?: ClientSession) {
  const projectId = requireProjectId(actor);
  const target = await User.findOne({
    _id: id, status: { $ne: 'disabled' }, organizationId: actor.organizationId,
    role: { $ne: 'viewer' }, $or: [{ role: 'admin' }, { projectIds: projectId }],
  }).select('username displayName').session(session ?? null).lean();
  if (!target) throw ApiError.notFound('目标业务员不属于当前项目，或已停用');
  return target;
}

/** 转交客户并停止原负责人的后续自动开发信，保留原历史与转交时间线。 */
export async function handoffCustomer(
  id: string,
  input: HandoffCustomerInput,
  actor?: AuthUser,
): Promise<CustomerDto> {
  if (!actor || (!isProjectManager(actor) && !actor.managedSalesUserIds?.length)) throw ApiError.forbidden('仅主管可转交客户');
  if (!Types.ObjectId.isValid(id)) throw ApiError.badRequest('客户 ID 格式不正确');

  const customer = await Customer.findOne({ _id: id, ...(isProjectManager(actor) ? projectScope(actor) : salesCustomerScope(actor)) })
    .select('name ownerId projectId nextFollowUpAt')
    .lean();
  if (!customer) throw ApiError.notFound('客户不存在或已被删除');

  const target = await requireAssignableOwner(input.ownerId, actor);
  if (!isProjectManager(actor) && !actor.managedSalesUserIds?.includes(String(target._id))) {
    throw ApiError.notFound('目标业务员不属于当前销售组');
  }
  if (String(customer.ownerId ?? '') === String(target._id)) {
    throw ApiError.conflict('目标业务员已经是当前负责人');
  }

  const currentOwner = customer.ownerId
    ? await User.findById(customer.ownerId).select('username displayName').lean()
    : null;
  const patch: Record<string, unknown> = { ownerId: target._id, ownerAssignedAt: new Date() };
  if (input.nextFollowUpAt !== undefined) patch.nextFollowUpAt = input.nextFollowUpAt;

  const updated = await Customer.findOneAndUpdate(
    { _id: id, ...projectScope(actor), ownerId: customer.ownerId ?? null },
    { $set: patch, $unset: { publicPoolEnteredAt: 1 } },
    { new: true, runValidators: true },
  );
  if (!updated) throw ApiError.notFound('客户不存在或已被删除');

  const reason = '客户已转交，停止原业务员的后续开发信';
  await cancelPendingOutreachLetters(customer.projectId, customer._id, reason).catch((error) => {
    logger.warn(`转交客户时取消后续开发信失败：${(error as Error).message}`);
  });

  try {
    await CustomerEvent.create({
      projectId: customer.projectId,
      customerId: customer._id,
      type: 'owner_changed',
      at: new Date(),
      fromOwnerId: customer.ownerId,
      toOwnerId: target._id,
      fromOwnerName: currentOwner?.displayName?.trim() || currentOwner?.username || '未分配',
      toOwnerName: target.displayName?.trim() || target.username || '未命名业务员',
      ...(input.note?.trim() ? { note: input.note.trim() } : {}),
      createdBy: new Types.ObjectId(actor.id),
    });
  } catch (error) {
    logger.warn(`记录客户转交事件失败：${(error as Error).message}`);
  }

  if (input.nextFollowUpAt !== undefined) {
    await recordCustomerChanges(
      id,
      { nextFollowUpAt: customer.nextFollowUpAt },
      { nextFollowUpAt: updated.nextFollowUpAt },
      actor.id,
      actor.projectId,
    );
  }

  return getCustomer(id, actor);
}

async function requireRecycleTransactions(): Promise<void> {
  const hello = await mongoose.connection.db?.admin().command({ hello: 1 });
  if (!hello?.setName && hello?.msg !== 'isdbgrid') {
    throw ApiError.conflict('回收站操作需要支持事务的 MongoDB 副本集');
  }
}

async function archiveCustomers(ids: string[], actor: AuthUser, batch: boolean, requestId?: string): Promise<number> {
  const projectId = requireProjectId(actor);
  if (actor.role === 'viewer' || (batch && !isProjectManager(actor))) throw ApiError.forbidden();
  await requireRecycleTransactions();
  return mongoose.connection.transaction(async session => {
    const scope = { ...customerScope(actor), _id: { $in: ids.map(id => new Types.ObjectId(id)) }, archivedAt: null };
    const rows = await Customer.find(scope).select('_id').session(session).lean();
    if (!rows.length) throw ApiError.notFound('所选客户不存在、已移入回收站或无权访问');
    const customerIds = rows.map(row => row._id);
    const related = { projectId, customerId: { $in: customerIds } };
    if (await DevelopmentLetter.exists({ ...related, $or: [{ status: 'sending' }, { needsReview: true }] }).session(session)) {
      throw ApiError.conflict('客户有发送中或投递结果待核实的任务，请先确认投递结果');
    }
    const now = new Date();
    await Customer.updateMany({ ...scope, _id: { $in: customerIds } }, { $set: { archivedAt: now, archivedBy: actor.id } }, { session });
    await DevelopmentLetter.updateMany({ ...related, status: { $in: ['queued', 'scheduled', 'retrying'] } }, {
      $set: { status: 'cancelled', cancelOrigin: 'manual', error: '关联客户已移入回收站' },
      $push: { history: { $each: [{ at: now, status: 'cancelled' }], $slice: -50 } },
    }, { session });
    await OutreachAutomationEnrollment.updateMany({ ...related, $or: [{ status: 'active' }, { status: 'paused', pauseOrigin: { $ne: 'manual' } }] }, {
      $set: { status: 'paused', pauseOrigin: 'manual', pausedAt: now, pausedReason: '关联客户已移入回收站' },
      $unset: { recoveryContinuation: 1 },
    }, { session });
    await recordAudit({ actor: { id: actor.id, role: actor.role }, projectId: String(projectId), requestId,
      action: batch ? 'customer.bulk_delete' : 'customer.delete', targetType: 'customer',
      ...(!batch ? { targetId: String(customerIds[0]) } : {}), detail: { archived: customerIds.length, customerIds, requested: ids.length },
    }, session);
    return customerIds.length;
  });
}

export async function deleteCustomer(id: string, actor: AuthUser, requestId?: string): Promise<{ id: string; deletedLetters: number }> {
  await archiveCustomers([id], actor, false, requestId);
  return { id, deletedLetters: 0 };
}

export async function listArchivedCustomers(query: Pick<ListCustomersQuery, 'page' | 'limit'> & { id?: string }, actor: AuthUser) {
  if (!isProjectManager(actor)) throw ApiError.forbidden();
  const { page, limit, skip } = parsePagination(query as Record<string, unknown>, { allowedSortFields: new Set(), defaultSortBy: 'archivedAt' });
  const filter = { ...projectScope(actor), archivedAt: { $type: 'date' as const }, ...(query.id ? { _id: query.id } : {}) };
  const [rows, total] = await Promise.all([
    Customer.find(filter).select('name company +archivedAt').sort({ archivedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(),
    Customer.countDocuments(filter),
  ]);
  return buildPaginated(rows.map(row => ({ id: String(row._id), name: row.name, company: row.company, archivedAt: row.archivedAt })), total, page, limit);
}

export async function restoreCustomer(id: string, actor: AuthUser, requestId?: string) {
  if (!isProjectManager(actor)) throw ApiError.forbidden();
  const projectId = requireProjectId(actor);
  await requireRecycleTransactions();
  return mongoose.connection.transaction(async session => {
    const restored = await Customer.updateOne({ _id: id, projectId, archivedAt: { $type: 'date' } }, {
      $unset: { archivedAt: 1, archivedBy: 1 },
    }, { session });
    if (!restored.modifiedCount) throw ApiError.notFound('回收站中不存在该客户');
    await recordAudit({ actor: { id: actor.id, role: actor.role }, projectId: String(projectId), requestId,
      action: 'customer.restore', targetType: 'customer', targetId: id,
    }, session);
    return { id };
  });
}

/** 批量修改状态 */
export async function bulkUpdateStatus(
  _ids: string[],
  _status: CustomerStatus,
  _actor?: AuthUser,
): Promise<{ matched: number; modified: number }> {
  throw ApiError.badRequest('客户状态由系统根据开发信、回复和报价自动维护，不能批量修改');
}

export async function bulkDelete(ids: string[], actor: AuthUser, requestId?: string): Promise<{ deleted: number; deletedLetters: number }> {
  return { deleted: await archiveCustomers(ids, actor, true, requestId), deletedLetters: 0 };
}

/**
 * 批量添加标签：$addToSet + $each 自动跳过已存在的标签，不会产生重复。
 * runValidators 保证标签数量上限（≤ 30）等模型约束仍然生效。
 */
export async function bulkAddTags(
  ids: string[],
  tags: string[],
  actor?: AuthUser,
): Promise<{ matched: number; modified: number }> {
  const objectIds = ids.map((id) => new Types.ObjectId(id));
  const result = await Customer.updateMany(
    { _id: { $in: objectIds }, ...customerScope(actor) },
    { $addToSet: { tags: { $each: tags } } },
    { runValidators: true },
  );
  return { matched: result.matchedCount, modified: result.modifiedCount };
}

/** 批量删除标签：$pull 移除命中的标签，客户没有该标签时为无操作 */
export async function bulkRemoveTags(
  ids: string[],
  tags: string[],
  actor?: AuthUser,
): Promise<{ matched: number; modified: number }> {
  const objectIds = ids.map((id) => new Types.ObjectId(id));
  const result = await Customer.updateMany(
    { _id: { $in: objectIds }, ...customerScope(actor) },
    { $pull: { tags: { $in: tags } } },
  );
  return { matched: result.matchedCount, modified: result.modifiedCount };
}

/**
 * 批量设置负责人；ownerId 为 null 表示清除（未分配）。
 * 未分配筛选同时匹配 null 与字段缺失，故这里统一写 null。
 */
export async function bulkAssignOwner(
  ids: string[],
  ownerId: string | null,
  actor?: AuthUser,
): Promise<{ matched: number; modified: number }> {
  const objectIds = ids.map((id) => new Types.ObjectId(id));
  if (actor && ownerId) await requireAssignableOwner(ownerId, actor);
  // 分配负责人是管理员专属操作（路由已 requireRole('admin') 守卫），并入 scope 作纵深防御
  const result = await Customer.updateMany(
    { _id: { $in: objectIds }, ...customerScope(actor) },
    {
      $set: { ownerId: ownerId ? new Types.ObjectId(ownerId) : null, ownerAssignedAt: new Date() },
      ...(ownerId ? { $unset: { publicPoolEnteredAt: 1 } } : {}),
    },
    { runValidators: true },
  );
  return { matched: result.matchedCount, modified: result.modifiedCount };
}

/**
 * 批量设置下一次跟进时间；null 表示清除。
 * 清除后该客户不再命中「今天 / 逾期 / 未来」任一筛选（依赖 Mongo 的类型分段比较）。
 */
export async function bulkSetFollowUp(
  ids: string[],
  nextFollowUpAt: Date | null,
  actor?: AuthUser,
): Promise<{ matched: number; modified: number }> {
  const objectIds = ids.map((id) => new Types.ObjectId(id));
  const result = await Customer.updateMany(
    { _id: { $in: objectIds }, ...customerScope(actor) },
    { $set: { nextFollowUpAt } },
    { runValidators: true },
  );
  return { matched: result.matchedCount, modified: result.modifiedCount };
}

/* ------------------------------------------------------------------ */
/* Excel 批量导入                                                      */
/* ------------------------------------------------------------------ */

export interface ImportFailure {
  /** Excel 中的行号（从 1 开始，含表头） */
  row?: number;
  name?: string;
  email?: string;
  reason: string;
}

/**
 * 导入「能进来但值得看一眼」的提示：
 * 例如国家写了多国、行业写了三种、没有邮箱（发不了开发信）。
 * info = 系统已经自动整理好了；warn = 需要业务员确认或补数据。
 */
export interface ImportWarning {
  row?: number;
  name?: string;
  email?: string;
  level: 'info' | 'warn';
  reason: string;
}

export interface ImportResult {
  /** 提交总行数 */
  total: number;
  created: number;
  updated: number;
  skipped: number;
  failures: ImportFailure[];
  /** 数据体检提示（不影响落库） */
  warnings: ImportWarning[];
  /** 是否只是预检（dryRun） */
  dryRun: boolean;
}

/**
 * 把「行号」附加到失败信息里，前端可以在导入结果弹窗中精确提示第几行出错。
 * 参数故意只要求 __row，因为校验失败的行可能连基本字段类型都不对。
 */
function rowLabel(row: { __row?: number }, index: number): number {
  return row.__row ?? index + 2; // +2：表头占第 1 行，数据从第 2 行开始
}

/** 行定位信息（不含失败原因），用于拼接最终的 ImportFailure */
type RowLabel = Omit<ImportFailure, 'reason'>;

/** 通过逐行校验的数据，保留原始下标以便 __row 缺失时仍能推算行号 */
type ValidRow = { row: ImportRow; index: number };

/**
 * 逐行做业务校验：非法行进 failures，合法行才继续参与后续判定。
 *
 * 这一步刻意放在服务层而不是 HTTP 入口（入口用的是宽松 schema），
 * 目的是让「一批里混了几行脏数据」时仍然能导入其余行，而不是整批报错。
 */
/**
 * 行级数据体检：不拦导入，只把「能进来但会变成脏数据」的情况挑出来。
 * 规则刻意保守 —— 只报能自动判断的（多值、无邮箱、姓名=公司），不做主观改名。
 */
/** 导出供单测：行级数据体检 */
export function collectWarnings(row: ImportRow, index: number): ImportWarning[] {
  const warnings: ImportWarning[] = [];
  const base = { row: rowLabel(row, index), name: row.name, email: row.email };

  const country = resolveCountry(row.country);
  if (row.country) {
    if (country.mixed) {
      warnings.push({
        ...base,
        level: 'warn',
        reason: `国家写了几个（${row.country}），已按第一个入库：${country.value || '无法识别'}`,
      });
    } else if (country.unknown) {
      warnings.push({
        ...base,
        level: 'warn',
        reason: `国家「${row.country}」不在词库里，按原样保留，国家筛选会单独出现一项`,
      });
    } else if (country.changed) {
      warnings.push({ ...base, level: 'info', reason: `国家「${row.country}」已归一为 ${country.value}` });
    }
  }

  const industries = (row.industry ?? '')
    .split(/\s*[/／、,，;；]\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (industries.length > 1) {
    warnings.push({
      ...base,
      level: 'warn',
      reason: `行业写了 ${industries.length} 个（${row.industry}），行业筛选会把它当成独立一项，建议统一成一个`,
    });
  }

  if (!row.email) {
    warnings.push({ ...base, level: 'warn', reason: '没有邮箱，发不了开发信，需要补邮箱或手动指定收件人' });
  }

  const name = (row.name ?? '').trim().toLowerCase();
  const company = (row.company ?? '').trim().toLowerCase();
  if (name && company && name === company && !row.title) {
    warnings.push({ ...base, level: 'warn', reason: '姓名和公司同名且没有职位，可能没抓到联系人' });
  }

  return warnings;
}

function validateRows(customers: ImportCustomersInput['customers'], failures: ImportFailure[]): ValidRow[] {
  const valid: ValidRow[] = [];

  customers.forEach((rawRow, index) => {
    const parsed = importRowSchema.safeParse(rawRow);

    if (parsed.success) {
      valid.push({ row: parsed.data, index });
      return;
    }

    // 把 zod 的多条字段错误合并成一句人话，前端一行就能显示清楚
    const reasons = [
      ...new Set(
        parsed.error.issues.map((issue) => {
          const path = issue.path.filter((segment) => segment !== '__row');
          return `${path.length > 0 ? path.join('.') : '该行'}：${issue.message}`;
        }),
      ),
    ];

    failures.push({
      row: rowLabel(rawRow, index),
      name: rawRow.name,
      email: rawRow.email,
      reason: `数据校验未通过（${reasons.join('；')}）`,
    });
  });

  return valid;
}

export async function importCustomers(input: ImportCustomersInput, actor?: AuthUser): Promise<ImportResult> {
  const { customers, onDuplicate, defaultStatus, dryRun } = input;

  const failures: ImportFailure[] = [];
  const toInsert: Partial<ICustomer>[] = [];
  const toUpdate: { id: Types.ObjectId; patch: Partial<ICustomer>; label: RowLabel }[] = [];

  // 0) 行级校验，过滤掉脏数据
  const validRows = validateRows(customers, failures);

  // 0.5) 数据体检：能入库但值得看一眼的（预检和正式导入都返回）
  const warnings = validRows.flatMap(({ row, index }) => collectWarnings(row, index));

  // 0.8) 同网站 / 同公司名的客户也捞出来：这类重复躲得过邮箱判重，得提醒一句
  const duplicateIndex = await buildDuplicateIndex(
    requireProjectId(actor),
    validRows.map(({ row }) => ({
      email: row.email,
      website: row.website,
      company: row.company,
      name: row.name,
      phone: row.phone,
    })),
    {},
    { includeEmailDomains: true },
  );

  // 1) 先把库里已存在的邮箱捞出来，构建 email -> _id 映射
  const emails = validRows
    .map(({ row }) => row.email)
    .filter((e): e is string => Boolean(e))
    .map((e) => e.toLowerCase());

  const existingByEmail = new Map<string, Types.ObjectId>();
  if (emails.length > 0) {
    // 分批查询，避免 $in 数组过大；并入可见范围，业务员只与「自己名下客户」判重
    const CHUNK = 500;
    for (let i = 0; i < emails.length; i += CHUNK) {
      const chunk = [...new Set(emails.slice(i, i + CHUNK))];
      const docs = await Customer.find({ email: { $in: chunk }, ...customerScope(actor) })
        .select({ _id: 1, email: 1 })
        .lean();
      (docs as unknown as { _id: Types.ObjectId; email: string }[]).forEach((d) =>
        existingByEmail.set(String(d.email).toLowerCase(), d._id),
      );
    }
  }

  // 2) 逐行判定：新增 / 更新 / 跳过；同时处理「批次内重复」
  const seenInBatch = new Map<string, number>(); // key -> 首次出现的行号
  const seenDomains = new Map<string, number>();

  validRows.forEach(({ row, index }) => {
    const label: RowLabel = { row: rowLabel(row, index), name: row.name, email: row.email };
    const email = row.email?.toLowerCase();
    const dedupeKey = email ?? `${row.name}__${row.company ?? ''}__${row.phone ?? ''}`.toLowerCase();

    if (seenInBatch.has(dedupeKey)) {
      failures.push({ ...label, reason: `与第 ${seenInBatch.get(dedupeKey)} 行数据重复，已跳过` });
      return;
    }
    seenInBatch.set(dedupeKey, label.row as number);

    const existingId = email ? existingByEmail.get(email) : undefined;

    if (existingId) {
      if (onDuplicate === 'update') {
        toUpdate.push({
          id: existingId,
          patch: buildPatchFromRow(row, defaultStatus),
          label,
        });
      } else {
        failures.push({ ...label, reason: '邮箱已存在于客户库（策略：跳过）' });
      }
      return;
    }
    const emailConflict = email ? duplicateIndex.emails.get(email) : undefined;
    if (emailConflict) {
      failures.push({ ...label, reason: `${describeDuplicate(emailConflict, actor)}，已跳过` });
      return;
    }

    // 没有邮箱撞库，但网站或公司名已经在库里 → 提醒（不拦，导完人工核对）
    const nearDuplicate = lookupDuplicate(
      duplicateIndex,
      { website: row.website || businessEmailDomain(row.email), company: row.company, name: row.name, phone: row.phone },
      { strictDomain: false },
    ).soft;
    const alternativeDomain = duplicateIndex.hosts.get(businessEmailDomain(row.email));
    const match = nearDuplicate?.matched === 'website' ? nearDuplicate : alternativeDomain ?? nearDuplicate;
    const domains = [...new Set([websiteHost(row.website), businessEmailDomain(row.email)].filter(Boolean))];
    const priorRow = domains.map(domain => seenDomains.get(domain)).find(rowNumber => rowNumber !== undefined);
    for (const domain of domains) if (!seenDomains.has(domain)) seenDomains.set(domain, label.row as number);
    if (match || priorRow !== undefined) {
      warnings.push({
        ...label,
        level: 'warn',
        reason: match ? canDiscloseDuplicate(match, actor)
          ? `${describeDuplicate(match, actor)}，导入后请核对是否同一家`
          : describeDuplicate(match, actor)
          : `与第 ${priorRow} 行使用相同公司域名，请核对客户归属`,
      });
    }

    toInsert.push({
      ...buildPatchFromRow(row, defaultStatus),
      // 新导入客户一律从待开发开始，之后由开发信、回复和报价自动推进。
      status: 'pending' as CustomerStatus,
      projectId: requireProjectId(actor),
      source: 'excel' as CustomerSource,
      createdBy: actor ? new Types.ObjectId(actor.id) : undefined,
      // 严格分配制：业务员导入的客户直接归自己名下
      ...(actor && !isAdmin(actor) ? { ownerId: new Types.ObjectId(actor.id) } : {}),
    });
  });

  if (dryRun) {
    return {
      total: customers.length,
      created: toInsert.length,
      updated: toUpdate.length,
      skipped: failures.length,
      failures,
      warnings,
      dryRun: true,
    };
  }

  // 3) 落库。ordered:false 让单条失败不影响其余数据
  let created = 0;
  if (toInsert.length > 0) {
    const CHUNK = 500;
    for (let i = 0; i < toInsert.length; i += CHUNK) {
      const chunk = toInsert.slice(i, i + CHUNK);
      try {
        const docs = await Customer.insertMany(chunk as AnyKeys<ICustomer>[], { ordered: false });
        created += Array.isArray(docs) ? docs.length : 0;
      } catch (error) {
        // insertMany(ordered:false) 抛出的 AggregateError 上挂着 writeErrors
        const writeErrors = (error as { writeErrors?: { index: number; errmsg?: string }[] }).writeErrors;
        if (writeErrors?.length) {
          writeErrors.forEach((we) => {
            const failedRow = chunk[we.index];
            failures.push({
              name: failedRow?.name,
              email: failedRow?.email,
              reason: we.errmsg ?? '写入失败',
            });
          });
          created += chunk.length - writeErrors.length;
        } else {
          // 非批量写入错误（如连接中断）：整批标记失败并中断
          const message = error instanceof Error ? error.message : String(error);
          chunk.forEach((row) => failures.push({ name: row.name, email: row.email, reason: message }));
          logger.error('批量导入中断', message);
          break;
        }
      }
    }
  }

  // 4) 更新已存在的客户
  let updated = 0;
  if (toUpdate.length > 0) {
    const ops = toUpdate.map((item) => ({
      updateOne: {
        filter: { _id: item.id, ...projectScope(actor), archivedAt: null },
        update: { $set: item.patch },
      },
    }));
    try {
      const result = await Customer.bulkWrite(ops, { ordered: false });
      updated = result.modifiedCount ?? 0;
      // matched 但未 modify 的（内容完全一致）也算成功处理，不计入 failures
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      toUpdate.forEach((item) => failures.push({ ...item.label, reason: message }));
      logger.error('批量更新失败', message);
    }
  }

  const result: ImportResult = {
    total: customers.length,
    created,
    updated,
    skipped: failures.length,
    failures: failures.slice(0, 100),
    warnings: warnings.slice(0, 300), // 最多回传 100 条错误，避免响应体过大
    dryRun: false,
  };

  logger.info(
    `Excel 导入完成: 提交 ${result.total} 条，新增 ${result.created}，更新 ${result.updated}，跳过/失败 ${result.skipped}`,
  );
  return result;
}

/** 把导入行转换成模型 patch（去掉空值、统一状态） */
/** 导出供单测：导入行 → 客户字段（含国家归一） */
export function buildPatchFromRow(row: ImportRow, _defaultStatus: CustomerStatus): Partial<ICustomer> {
  // 状态由系统根据真实操作推进；Excel 中的「状态」列只作为历史信息，
  // 不直接成为客户状态，避免导入把人工判断带进系统状态。
  const patch: Partial<ICustomer> = {};
  const fields: (keyof ImportRow)[] = [
    'name',
    'company',
    'email',
    'phone',
    'title',
    'industry',
    'address',
    'country',
    'website',
    'grade',
    'notes',
    // 联系渠道
    'whatsapp',
    'skype',
    'linkedin',
    'facebook',
    'instagram',
    // 客户产品 / 需求信息
    'interestedProducts',
    'productModel',
    'productCategory',
    'expectedQuantity',
    'targetPrice',
    'moq',
    'requirementNotes',
    // 业务来源（自由字符串）
    'leadSource',
  ];
  fields.forEach((field) => {
    const value = row[field];
    if (typeof value === 'string' && value.trim() !== '') {
      // 上面 fields 都是字符串字段，断言安全
      (patch as Record<string, unknown>)[field] = value.trim();
    }
  });
  // Excel 里的国家写法五花八门，导入时统一成中文简称
  // 「United Kingdom / New Zealand」「Ireland (Dublin)」这类写法：取第一个认得的国家
  if (typeof patch.country === 'string') patch.country = resolveCountry(patch.country).value;
  // 优先级已在导入校验层归一化为 high/medium/low，这里直接透传
  if (row.priority) patch.priority = row.priority;
  if (row.tags && row.tags.length > 0) patch.tags = row.tags;
  return patch;
}

/* ------------------------------------------------------------------ */
/* 导出 / 统计                                                         */
/* ------------------------------------------------------------------ */

/** 导出用：不分页拉取（有硬上限保护） */
export async function exportCustomers(query: ListCustomersQuery, actor?: AuthUser, hardLimit = 20000): Promise<ICustomer[]> {
  if (!isProjectManager(actor)) throw ApiError.forbidden();
  const filter = { ...buildCustomerFilter(query), ...customerScope(actor) };
  const docs = await Customer.find(filter).sort({ updatedAt: -1 }).limit(hardLimit).lean();
  return docs as unknown as ICustomer[];
}

export interface CustomerStats {
  total: number;
  pending: number;
  /** 向后兼容：离开「待开发」状态的客户数（= total - pending） */
  developed: number;
  withEmail: number;
  withoutEmail: number;
  contacted7d: number;
  byIndustry: { _id: string; count: number }[];
  byGrade: { _id: string; count: number }[];
  /** 8 种销售状态各自的数量，供 Dashboard 漏斗 / 分布使用 */
  byStatus: Record<CustomerStatus, number>;
}

/** 仪表盘统计数据（若干 aggregation + countDocuments 并行） */
export async function getCustomerStats(actor?: AuthUser): Promise<CustomerStats> {
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000);
  // 严格分配制：业务员的仪表盘只统计自己名下客户
  const scope = customerScope(actor);

  const [total, withEmail, contacted7d, byIndustry, byGrade, statusRows] = await Promise.all([
    Customer.countDocuments({ ...scope }),
    Customer.countDocuments({ ...scope, email: { $exists: true, $nin: [null, ''] } }),
    Customer.countDocuments({ ...scope, lastContactAt: { $gte: sevenDaysAgo } }),
    Customer.aggregate<{ _id: string; count: number }>([
      { $match: { ...scope, industry: { $exists: true, $nin: [null, ''] } } },
      { $group: { _id: '$industry', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 8 },
    ]),
    Customer.aggregate<{ _id: string; count: number }>([
      { $match: { ...scope, grade: { $exists: true, $nin: [null, ''] } } },
      { $group: { _id: '$grade', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 6 },
    ]),
    Customer.aggregate<{ _id: string; count: number }>([{ $match: { ...scope } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);

  // 按 8 种状态归零初始化，再填入聚合结果（避免前端拿到缺字段）
  const byStatus = CUSTOMER_STATUS.reduce(
    (acc, status) => {
      acc[status] = 0;
      return acc;
    },
    {} as Record<CustomerStatus, number>,
  );
  statusRows.forEach((row) => {
    if (row._id && (CUSTOMER_STATUS as readonly string[]).includes(row._id)) {
      byStatus[row._id as CustomerStatus] = row.count;
    }
  });

  const pending = byStatus.pending;
  // 「已开发」向后兼容：离开「待开发」即视为已开发，供旧仪表盘 / 开发率继续使用
  const developed = Math.max(0, total - pending);

  return {
    total,
    pending,
    developed,
    withEmail,
    withoutEmail: total - withEmail,
    contacted7d,
    byIndustry,
    byGrade,
    byStatus,
  };
}

/** 获取去重后的行业列表，供前端筛选下拉使用 */
export async function listIndustries(actor?: AuthUser): Promise<string[]> {
  const rows = (await Customer.distinct('industry', customerScope(actor))) as unknown[];
  return rows
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
}

/**
 * 获取去重后的国家列表，供前端筛选下拉使用。
 * 库里可能同时存在 UK / England / 英国，这里按归一后的简称合并计数后返回。
 */
export async function listCountries(actor?: AuthUser): Promise<string[]> {
  const rows = (await Customer.distinct('country', customerScope(actor))) as unknown[];
  const counts = new Map<string, number>();
  rows.forEach((raw) => {
    if (typeof raw !== 'string') return;
    const name = normalizeCountry(raw);
    if (!name) return;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  });
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hans-CN'))
    .map(([name]) => name);
}

/** 获取去重后的标签列表，作为「可复用系统标签」词汇表供前端下拉与筛选 */
export async function listTags(actor?: AuthUser): Promise<string[]> {
  const rows = (await Customer.distinct('tags', customerScope(actor))) as unknown[];
  return rows
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
}

/** 负责人下拉选项（复用 User 集合；单用户环境下即为 admin） */
export interface OwnerOption {
  id: string;
  name: string;
  username: string;
}

export async function listOwners(actor?: AuthUser): Promise<OwnerOption[]> {
  if (!isProjectManager(actor) && !actor?.managedSalesUserIds?.length) throw ApiError.forbidden();
  const projectId = requireProjectId(actor);
  const users = await User.find({
    status: { $ne: 'disabled' }, $or: [{ role: 'admin' }, { projectIds: projectId }],
    ...(isProjectManager(actor) ? {} : { _id: { $in: actor?.managedSalesUserIds } }),
  }).sort({ createdAt: 1 }).lean();
  return (users as unknown as { _id: Types.ObjectId; username: string; displayName?: string }[]).map((u) => ({
    id: u._id.toString(),
    name: u.displayName?.trim() || u.username,
    username: u.username,
  }));
}

/**
 * 兼容迁移：把历史数据的旧状态值 'developed' 改写为 'contacted'。
 * 服务启动时调用一次；updateMany 默认不跑 enum 校验，可安全改写旧值。
 */
export async function migrateLegacyCustomerStatus(): Promise<number> {
  const result = await Customer.updateMany({ status: 'developed' }, { $set: { status: 'contacted' } });
  const modified = result.modifiedCount ?? 0;
  if (modified > 0) {
    logger.info(`兼容迁移：已将 ${modified} 个旧「developed」客户状态迁移为「contacted」`);
  }
  return modified;
}

/**
 * 兼容修复：早期「邮件来访」建客户时只把状态写成 contacted，
 * 没有把真实最近来信时间写入 lastContactAt，导致列表出现
 * 「已联系 + 未联系」的矛盾。这里从 MailMessage 回填一次。
 */
export async function migrateMailCustomerLastContact(): Promise<number> {
  const customers = await Customer.find({
    source: 'mail',
    $or: [{ lastContactAt: { $exists: false } }, { lastContactAt: null }],
  }).select('_id projectId').lean();
  if (!customers.length) return 0;

  let updated = 0;
  const CHUNK = 500;
  for (let i = 0; i < customers.length; i += CHUNK) {
    const chunk = customers.slice(i, i + CHUNK);
    const ids = chunk.map((customer) => customer._id);
    const latest = await MailMessage.aggregate<{
      _id: { projectId: Types.ObjectId; customerId: Types.ObjectId };
      lastAt: Date;
    }>([
      { $match: { customerId: { $in: ids }, projectId: { $in: [...new Set(chunk.map((customer) => customer.projectId))] }, deleted: { $ne: true } } },
      { $group: { _id: { projectId: '$projectId', customerId: '$customerId' }, lastAt: { $max: '$sentAt' } } },
    ]);
    for (const row of latest) {
      if (!row.lastAt) continue;
      const result = await Customer.updateOne(
        {
          _id: row._id.customerId,
          projectId: row._id.projectId,
          source: 'mail',
          $or: [{ lastContactAt: { $exists: false } }, { lastContactAt: null }],
        },
        { $max: { lastContactAt: row.lastAt } },
      );
      updated += result.modifiedCount ?? 0;
    }
  }
  if (updated > 0) logger.info(`兼容修复：已从邮件记录回填 ${updated} 个客户的最近联系时间`);
  return updated;
}

/**
 * 新建 / 编辑客户前的查重预检（只查不写）。
 * 全项目查重，仅向有客户阅读权限的角色披露联系人资料。
 */
export async function checkCustomerDuplicates(
  actor: AuthUser | undefined,
  input: { email?: string; website?: string; company?: string; name?: string; phone?: string; excludeId?: string },
) {
  const report = await findCustomerDuplicates(requireProjectId(actor), input, { strictDomain: false });
  const toItems = (items: typeof report.hard) => {
    const masked = new Set<string>();
    return items.flatMap(item => {
      const visible = canDiscloseDuplicate(item, actor);
      if (!visible && masked.has(item.matched)) return [];
      if (!visible) masked.add(item.matched);
      return [{
        id: visible ? item.id : '',
        name: visible ? item.name : '',
        company: visible ? item.company ?? null : null,
        email: visible ? item.email ?? null : null,
        matched: item.matched,
        reason: describeDuplicate(item, actor),
      }];
    });
  };
  return { hard: toItems(report.hard), soft: toItems(report.soft) };
}
