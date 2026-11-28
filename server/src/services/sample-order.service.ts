import { createHash } from 'node:crypto';
import { Error as MongooseError, Types, type ClientSession } from 'mongoose';
import type { QuotationCurrency } from '../constants';
import { CustomerWorkbenchItem } from '../models/CustomerWorkbenchItem';
import {
  MAX_SAMPLE_VERSIONS, SampleOrder, type SampleOrderDocument, type SampleShipment, type SampleVersion,
} from '../models/SampleOrder';
import type { AuthUser } from '../types/express';
import { isProjectManager, isReadOnly, requireProjectId } from '../utils/access';
import { ApiError } from '../utils/ApiError';
import { buildPaginated } from '../utils/pagination';
import { getAccountDeal } from './account-deal.service';

const DAY_MS = 24 * 60 * 60_000;

type VersionInput = Pick<SampleVersion, 'specifications' | 'artworkVersion'>;
type NewSample = VersionInput & {
  title: string;
  kind: 'custom' | 'preproduction';
  feeMinor: number;
  currency: QuotationCurrency;
  creditMinimumQuantity?: number;
  requestKey: string;
};
type TrackingReceipt = {
  status: Exclude<SampleShipment['status'], 'shipped'>;
  trackingNumber: string;
  eventAt: string;
};
type SampleAction = { expectedVersion: number } & (
  | ({ action: 'revise' } & VersionInput)
  | { action: 'ship'; carrier: SampleShipment['carrier']; trackingNumber: string; shippedAt: string }
  | ({ action: 'tracking' } & TrackingReceipt)
  | { action: 'confirm'; reference: string }
  | { action: 'fee'; reference: string }
);

function scopeFor(accountId: string, dealId: string, actor: AuthUser) {
  if (!actor.organizationId || !Types.ObjectId.isValid(actor.organizationId)) throw ApiError.forbidden();
  return { organizationId: new Types.ObjectId(actor.organizationId), projectId: requireProjectId(actor),
    accountId: new Types.ObjectId(accountId), dealId: new Types.ObjectId(dealId) };
}
type SampleScope = ReturnType<typeof scopeFor>;

export function sampleDto(row: SampleOrderDocument) {
  const { _id, title, kind, feeMinor, currency, creditMinimumQuantity,
    feeConfirmedAt, creditedPiId, reminderDueAt, versions, updatedAt } = row;
  return {
    id: String(_id), title, kind, feeMinor, currency, creditMinimumQuantity, feeConfirmedAt, creditedPiId,
    reminderDueAt, updatedAt, revision: row.get('__v') as number,
    versions: versions.map(version => ({
      number: version.number, artworkVersion: version.artworkVersion, specifications: version.specifications,
      createdAt: version.createdAt, confirmedAt: version.confirmedAt, confirmationReference: version.confirmationReference,
      reminderAt: version.reminderAt, draftId: version.draftId,
      shipment: version.shipment ? {
        carrier: version.shipment.carrier, trackingNumber: version.shipment.trackingNumber,
        status: version.shipment.status, eventAt: version.shipment.eventAt,
        shippedAt: version.shipment.shippedAt, deliveredAt: version.shipment.deliveredAt,
      } : undefined,
    })),
  };
}

function newVersion(input: VersionInput, number: number, actor: AuthUser): SampleVersion {
  return { number, specifications: input.specifications, artworkVersion: input.artworkVersion,
    createdBy: new Types.ObjectId(actor.id), createdAt: new Date() };
}

export async function listSampleOrders(accountId: string, dealId: string, actor: AuthUser, { page, limit }: { page: number; limit: number }) {
  const scope = scopeFor(accountId, dealId, actor);
  await getAccountDeal(accountId, dealId, actor);
  const [orders, total] = await Promise.all([
    SampleOrder.find(scope).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    SampleOrder.countDocuments(scope),
  ]);
  return buildPaginated(orders.map(sampleDto), total, page, limit);
}

export async function createSampleOrder(accountId: string, dealId: string, actor: AuthUser, input: NewSample) {
  if (isReadOnly(actor)) throw ApiError.forbidden();
  const scope = scopeFor(accountId, dealId, actor);
  await getAccountDeal(accountId, dealId, actor);
  const { specifications, artworkVersion, ...terms } = input;
  const payload = { ...scope, ...terms, versions: [newVersion({ specifications, artworkVersion }, 1, actor)] };
  const requestDigest = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  try {
    return sampleDto(await SampleOrder.create({ ...payload, requestDigest }));
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    const existing = await SampleOrder.findOne({ ...scope, requestKey: input.requestKey }).select('+requestDigest');
    if (!existing || existing.requestDigest !== requestDigest) throw ApiError.conflict('相同请求编号的打样内容不一致');
    return sampleDto(existing);
  }
}

export function currentSampleVersion(order: SampleOrderDocument): SampleVersion {
  return order.versions[order.versions.length - 1];
}

/** Apply both a manually verified delivery and a receipt from the carrier adapter. */
export function applySampleTracking(order: SampleOrderDocument, receipt: TrackingReceipt, now: Date) {
  const current = currentSampleVersion(order);
  const shipment = current.shipment;
  if (!shipment || shipment.trackingNumber !== receipt.trackingNumber) throw ApiError.conflict('运单号与当前样品版本不匹配');
  if (shipment.status === 'delivered') {
    if (receipt.status === 'delivered') return false;
    throw ApiError.conflict('运单已签收');
  }
  const eventAt = new Date(receipt.eventAt);
  if (!Number.isFinite(+eventAt) || eventAt < shipment.shippedAt || eventAt > now) {
    throw ApiError.badRequest('物流事件时间须在寄出和当前时间之间');
  }
  if (eventAt < shipment.eventAt || (+eventAt === +shipment.eventAt && receipt.status === shipment.status)) return false;
  shipment.eventAt = eventAt;
  shipment.status = receipt.status;
  if (receipt.status === 'delivered') {
    shipment.deliveredAt = eventAt;
    order.reminderDueAt = new Date(+eventAt + 2 * DAY_MS);
    order.trackingCheckAt = undefined;
  }
  return true;
}

export async function updateSampleOrder(accountId: string, dealId: string, id: string, actor: AuthUser, input: SampleAction) {
  if (isReadOnly(actor)) throw ApiError.forbidden();
  await getAccountDeal(accountId, dealId, actor);
  const order = await SampleOrder.findOne({ _id: id, ...scopeFor(accountId, dealId, actor) });
  if (!order) throw ApiError.notFound('样品单不存在');
  const current = currentSampleVersion(order);
  if (input.action === 'tracking' && current.shipment?.trackingNumber === input.trackingNumber &&
      current.shipment.status === 'delivered' && input.status === 'delivered') return sampleDto(order);
  if (order.get('__v') !== input.expectedVersion) throw ApiError.conflict('样品单已更新，请刷新后重试');
  const now = new Date();
  const user = new Types.ObjectId(actor.id);

  switch (input.action) {
    case 'revise':
      if (order.creditedPiId) throw ApiError.conflict('已抵扣样品费的样品单不能改版');
      if (current.shipment && current.shipment.status !== 'delivered' && current.shipment.status !== 'exception') {
        throw ApiError.conflict('当前样品仍在运输中');
      }
      if (order.versions.length >= MAX_SAMPLE_VERSIONS) throw ApiError.conflict('该样品单已达到版本上限');
      order.versions.push(newVersion(input, current.number + 1, actor));
      order.reminderDueAt = undefined;
      order.reminderRetryAt = undefined;
      order.trackingCheckAt = undefined;
      break;
    case 'ship': {
      if (current.shipment) throw ApiError.conflict('当前版本已寄出');
      if (order.versions.some(version => version.shipment?.trackingNumber === input.trackingNumber &&
          version.shipment.carrier === input.carrier)) {
        throw ApiError.conflict('该运单已用于此样品单的其他版本');
      }
      const shippedAt = new Date(input.shippedAt);
      if (shippedAt > now) throw ApiError.badRequest('寄出时间不能晚于当前时间');
      current.shipment = { carrier: input.carrier, trackingNumber: input.trackingNumber, status: 'shipped',
        shippedAt, eventAt: shippedAt, shippedBy: user };
      order.trackingCheckAt = now;
      break;
    }
    case 'tracking':
      if (!applySampleTracking(order, input, now)) return sampleDto(order);
      break;
    case 'confirm':
      if (current.shipment?.status !== 'delivered' || current.confirmedAt) throw ApiError.conflict('当前版本须已签收且待确认');
      current.confirmedAt = now;
      current.confirmedBy = user;
      current.confirmationReference = input.reference;
      order.reminderDueAt = undefined;
      order.reminderRetryAt = undefined;
      break;
    case 'fee':
      if (!isProjectManager(actor)) throw ApiError.forbidden('仅项目管理员可确认样品费到账');
      if (!order.feeMinor || order.feeConfirmedAt) throw ApiError.conflict('样品费已确认或无待确认款项');
      order.feeReference = input.reference;
      order.feeConfirmedAt = now;
      order.feeConfirmedBy = user;
      break;
  }

  try {
    if (current.reminderItemId && (input.action === 'confirm' || input.action === 'revise')) {
      await SampleOrder.db.transaction(async session => {
        await order.save({ session });
        await CustomerWorkbenchItem.updateOne({
          _id: current.reminderItemId, organizationId: order.organizationId, projectId: order.projectId,
          customerId: order.accountId, status: { $in: ['open', 'result_ready'] },
        }, { $set: { status: input.action === 'confirm' ? 'resolved' : 'dismissed',
          resolvedAt: now, resolvedBy: user } }, { session });
      });
    } else {
      await order.save();
    }
    return sampleDto(order);
  } catch (error) {
    if (error instanceof MongooseError.VersionError) throw ApiError.conflict('样品单已更新，请刷新后重试');
    throw error;
  }
}

/** Called by PI creation in the same transaction as writing the credit line. */
export async function claimSampleFeeCredit(
  scope: SampleScope,
  input: { sampleId: Types.ObjectId; piId: Types.ObjectId; currency: QuotationCurrency; quantity: number; grossMinor: number },
  session: ClientSession,
) {
  if (!session.inTransaction()) throw ApiError.internal('样品费抵扣须与 PI 同一事务');
  if (!Number.isSafeInteger(input.quantity) || !Number.isSafeInteger(input.grossMinor)) {
    throw ApiError.badRequest('大货数量和金额须为整数');
  }
  const order = await SampleOrder.findOne({ _id: input.sampleId, ...scope }).session(session);
  if (!order) throw ApiError.notFound('样品单不存在');
  if (order.creditedPiId && !order.creditedPiId.equals(input.piId)) throw ApiError.conflict('样品费已用于其他 PI');
  if (!order.feeConfirmedAt || !order.feeMinor || !order.creditMinimumQuantity || !currentSampleVersion(order).confirmedAt ||
      order.currency !== input.currency || input.quantity < order.creditMinimumQuantity || input.grossMinor < order.feeMinor) {
    throw ApiError.conflict('未满足同币种、签样、到账或大货数量的抵扣条款');
  }
  if (!order.creditedPiId) {
    order.creditedPiId = input.piId;
    order.creditedAt = new Date();
    await order.save({ session });
  }
  return { sampleId: order._id, currency: order.currency, amountMinor: order.feeMinor };
}
