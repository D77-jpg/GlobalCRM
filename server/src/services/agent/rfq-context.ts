import { Types } from 'mongoose';
import { CustomerRfq } from '../../models/CustomerRfq';
import type { AuthUser } from '../../types/express';
import { ApiError } from '../../utils/ApiError';
import { requireProjectId } from '../../utils/access';
import { getCustomerByIdOrThrow } from '../customer.service';

function scope(customerId: string, actor: AuthUser) {
  if (!Types.ObjectId.isValid(customerId)) throw ApiError.badRequest('客户编号格式不正确');
  return { projectId: requireProjectId(actor), customerId: new Types.ObjectId(customerId),
    ...(actor.organizationId ? { organizationId: new Types.ObjectId(actor.organizationId) } : {}) };
}

/** Discovery is bounded and includes already quoted RFQs. A directory is not
 * evidence that a specification is missing; read the selected saved record. */
export async function listAgentRfqs(customerId: string, limit: number, actor: AuthUser) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw ApiError.badRequest('每次查询1至20条采购需求');
  const filter = scope(customerId, actor);
  await getCustomerByIdOrThrow(customerId, actor);
  const rows = await CustomerRfq.find(filter).sort({ updatedAt: -1, _id: -1 }).limit(limit + 1)
    .select('rfqNo title status quotationId updatedAt').lean();
  const customer = await getCustomerByIdOrThrow(customerId, actor);
  return { customer: { id: customer.id, name: customer.name, company: customer.company ?? null },
    items: rows.slice(0, limit).map(row => ({ id: String(row._id), customerId, rfqNo: row.rfqNo,
      title: row.title, status: row.status, quotationId: row.quotationId ? String(row.quotationId) : null, updatedAt: row.updatedAt })),
    hasMore: rows.length > limit,
    sourceScope: { kind: 'rfq_directory', includesSpecifications: false, completeCustomerHistory: false,
      order: 'updatedAt descending then id descending', grantsWriteOrSendPermission: false } };
}

/** Exact saved RFQ, not the UI's recomputed costing evaluation, an order or
 * supplier commitment. Bound customer/project/org and recheck owner on return. */
export async function readAgentRfq(customerId: string, rfqId: string, actor: AuthUser) {
  const identifier = rfqId.trim();
  if (!identifier || identifier.length > 60) throw ApiError.badRequest('采购需求编号格式不正确');
  const filter = scope(customerId, actor);
  // Business users supply the visible RFQ number; the model may also use the
  // id returned by discovery. Both are exact, customer-bound lookups, not a
  // regex search or a guess based on a title or recency.
  const selector = Types.ObjectId.isValid(identifier)
    ? { $or: [{ _id: new Types.ObjectId(identifier) }, { rfqNo: identifier.toUpperCase() }] }
    : { rfqNo: identifier.toUpperCase() };
  const rows = await CustomerRfq.find({ ...filter, ...selector }).limit(2).lean();
  const row = rows[0];
  if (!row) throw ApiError.notFound('采购需求不存在或无权访问');
  const customer = await getCustomerByIdOrThrow(customerId, actor);
  if (rows.length > 1) throw ApiError.conflict('该编号对应多条采购需求，请先确认具体记录');
  return { id: String(row._id), rfqNo: row.rfqNo, customerId: customer.id,
    customer: { id: customer.id, name: customer.name, company: customer.company ?? null },
    title: row.title, status: row.status, destination: row.destination ?? null, incoterm: row.incoterm ?? null,
    channel: row.channel ?? null, lines: row.lines, notes: row.notes ?? null,
    quotationId: row.quotationId ? String(row.quotationId) : null, dealId: row.dealId ? String(row.dealId) : null,
    createdAt: row.createdAt, updatedAt: row.updatedAt,
    sourceScope: { kind: 'saved_rfq', excludesUnsavedEditorChanges: true, includesAllSavedLines: true,
      supplierOfferAuthorized: false, costingIsNotAnApprovedQuotation: true, grantsWriteOrSendPermission: false,
      otherRfqRecordsQueried: false } };
}
