import mongoose, { Types, type ClientSession, type PipelineStage } from 'mongoose';
import { Customer, CustomerEvent, Deal, DevelopmentLetter, FollowUp, OutreachAutomationEnrollment } from '../models';
import { MailMessage } from '../models/MailMessage';
import type { AuthUser } from '../types/express';
import { isProjectManager, requireProjectId, salesCustomerScope } from '../utils/access';
import { ApiError } from '../utils/ApiError';
import { buildPaginated } from '../utils/pagination';
import { recordAudit } from './audit.service';

const PROTECTION_DAYS = 15;
const DAY_MS = 24 * 60 * 60 * 1000;
const SHANGHAI_OFFSET = 8 * 60 * 60 * 1000;

/** An activity date is eligible when its Shanghai calendar date is 15 or more days in the past. */
export function customerProtectionCutoff(now: Date) {
  const localDay = Math.floor((now.getTime() + SHANGHAI_OFFSET) / DAY_MS);
  return new Date((localDay - PROTECTION_DAYS + 1) * DAY_MS - SHANGHAI_OFFSET);
}

function projectPoolScope(actor: AuthUser) {
  if (!actor.organizationId) throw ApiError.forbidden();
  return { projectId: requireProjectId(actor), organizationId: new Types.ObjectId(actor.organizationId) };
}

function supervisorScope(actor: AuthUser) {
  if (!isProjectManager(actor) && !actor.managedSalesUserIds?.length) throw ApiError.forbidden('仅主管可以复核公海提醒');
  return { ...salesCustomerScope(actor), ...projectPoolScope(actor) };
}

function eligibleForReview(actor: AuthUser, now: Date, id?: string): PipelineStage[] {
  const cutoff = customerProtectionCutoff(now);
  const project = projectPoolScope(actor);
  const base: PipelineStage.Match = { $match: {
    ...supervisorScope(actor),
    ...(id ? { _id: new Types.ObjectId(id) } : {}),
    publicPoolEnteredAt: null,
    ...(isProjectManager(actor) ? { ownerId: { $type: 'objectId' } } : {}),
    createdAt: { $lt: cutoff },
    nextFollowUpAt: null,
    status: { $nin: ['quoting', 'negotiating', 'won'] },
    $nor: ['lastContactAt', 'outreachRepliedAt', 'globalSiteLastInquiryAt', 'ownerAssignedAt'].map(field => ({
      [field]: { $gte: cutoff },
    })),
  } };
  const activity: { collection: string; accountRef: string; filter: Record<string, unknown> }[] = [
    { collection: FollowUp.collection.name, accountRef: 'customerId', filter: { followUpAt: { $gte: cutoff } } },
    { collection: CustomerEvent.collection.name, accountRef: 'customerId', filter: { type: 'owner_changed', at: { $gte: cutoff } } },
    { collection: MailMessage.collection.name, accountRef: 'customerId', filter: { sentAt: { $gte: cutoff } } },
    { collection: Deal.collection.name, accountRef: 'accountId', filter: {
      $or: [{ stage: { $in: ['inquiry', 'quoting', 'negotiating'] } }, { updatedAt: { $gte: cutoff } }],
    } },
    { collection: DevelopmentLetter.collection.name, accountRef: 'customerId', filter: {
      $or: [{ status: { $in: ['queued', 'scheduled', 'retrying', 'sending'] } }, { needsReview: true }],
    } },
    { collection: OutreachAutomationEnrollment.collection.name, accountRef: 'customerId', filter: { status: 'active' } },
  ];
  return [base, ...activity.flatMap(({ collection, accountRef, filter }): PipelineStage[] => [
    { $lookup: {
      from: collection, localField: '_id', foreignField: accountRef, as: 'recentActivity',
      pipeline: [{ $match: { ...project, ...filter } }, { $limit: 1 }, { $project: { _id: 1 } }],
    } },
    { $match: { recentActivity: { $size: 0 } } },
  ]), { $unset: 'recentActivity' }];
}

type PoolPage = { page: number; limit: number };
type PoolRow = { _id: Types.ObjectId; name: string; company?: string; country?: string; publicPoolEnteredAt?: Date };
type Eligible = PoolRow & { ownerId: Types.ObjectId; updatedAt: Date };

export async function listCustomerPoolReminders(actor: AuthUser, { page, limit }: PoolPage, now = new Date()) {
  const [result] = await Customer.aggregate<{ items: PoolRow[]; counts: { total: number }[] }>([
    ...eligibleForReview(actor, now),
    { $facet: {
      items: [{ $sort: { createdAt: 1, _id: 1 } }, { $skip: (page - 1) * limit }, { $limit: limit },
        { $project: { name: 1, company: 1, country: 1 } }],
      counts: [{ $count: 'total' }],
    } },
  ]);
  return buildPaginated((result?.items ?? []).map(row => ({
    id: String(row._id), label: row.company || row.name, country: row.country,
  })), result?.counts[0]?.total ?? 0, page, limit);
}

export async function hasCustomerPoolReminder(actor: AuthUser): Promise<boolean> {
  const [match] = await Customer.aggregate([
    ...eligibleForReview(actor, new Date()), { $limit: 1 }, { $project: { _id: 1 } },
  ]);
  return Boolean(match);
}

export async function listCustomerPublicPool(actor: AuthUser, { page, limit }: PoolPage) {
  const filter = { ...projectPoolScope(actor), ownerId: null, publicPoolEnteredAt: { $type: 'date' as const } };
  const [rows, total] = await Promise.all([
    Customer.find(filter).select('name company country +publicPoolEnteredAt').sort({ publicPoolEnteredAt: -1, _id: -1 })
      .skip((page - 1) * limit).limit(limit).lean(),
    Customer.countDocuments(filter),
  ]);
  return buildPaginated(rows.map(row => ({
    id: String(row._id), label: row.company || row.name, country: row.country, enteredAt: row.publicPoolEnteredAt,
  })), total, page, limit);
}

async function transaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  const hello = await mongoose.connection.db?.admin().command({ hello: 1 });
  if (!hello?.setName && hello?.msg !== 'isdbgrid') throw ApiError.conflict('公海归属操作需要支持事务的 MongoDB 副本集');
  return mongoose.connection.transaction(work);
}

export async function releaseCustomerToPool(actor: AuthUser, id: string, requestId?: string, now = new Date()) {
  const scope = supervisorScope(actor);
  return transaction(async session => {
    const [eligible] = await Customer.aggregate<Eligible>([...eligibleForReview(actor, now, id), { $limit: 1 }]).session(session);
    if (!eligible) {
      if (!await Customer.exists({ ...scope, _id: id }).session(session)) throw ApiError.notFound();
      throw ApiError.conflict('客户仍在保护期，或有在谈业务、跟进计划及发信任务');
    }
    const change = await Customer.updateOne({ ...scope, _id: id, ownerId: eligible.ownerId, updatedAt: eligible.updatedAt },
      { $set: { ownerId: null, publicPoolEnteredAt: now } }, { session });
    if (!change.modifiedCount) throw ApiError.conflict('客户活动已变化，请重新核对');
    await CustomerEvent.create([{
      ...projectPoolScope(actor), customerId: eligible._id, type: 'owner_changed', at: now,
      fromOwnerId: eligible.ownerId, toOwnerName: '公海', createdBy: actor.id,
    }], { session });
    await recordAudit({
      actor, projectId: actor.projectId, requestId, action: 'customer.pool.released', targetType: 'customer',
      targetId: id, detail: { previousOwnerId: String(eligible.ownerId) },
    }, session);
    return { id, enteredAt: now };
  });
}

export async function claimCustomerFromPool(actor: AuthUser, id: string, requestId?: string, now = new Date()) {
  if (actor.role === 'viewer') throw ApiError.forbidden();
  const scope = projectPoolScope(actor);
  return transaction(async session => {
    const change = await Customer.updateOne({ ...scope, _id: id, ownerId: null, publicPoolEnteredAt: { $type: 'date' } }, {
      $set: { ownerId: actor.id, ownerAssignedAt: now },
      $unset: { publicPoolEnteredAt: 1 },
    }, { session });
    if (!change.modifiedCount) throw ApiError.notFound('该客户已被认领或无权访问');
    await CustomerEvent.create([{
      ...scope, customerId: id, type: 'owner_changed', at: now,
      fromOwnerName: '公海', toOwnerId: actor.id, toOwnerName: actor.displayName, createdBy: actor.id,
    }], { session });
    await recordAudit({
      actor, projectId: actor.projectId, requestId, action: 'customer.pool.claimed', targetType: 'customer', targetId: id, detail: {},
    }, session);
    return { id, claimedAt: now };
  });
}
