import './tenant-setup';
import { Schema, model, type HydratedDocument, type Types } from 'mongoose';
import { QUOTATION_CURRENCY, type QuotationCurrency } from '../constants';

export const SAMPLE_CARRIERS = ['dhl', 'fedex', 'ups'] as const;
export const SAMPLE_TRACKING_STATES = ['shipped', 'in_transit', 'exception', 'delivered'] as const;
export const MAX_SAMPLE_VERSIONS = 30;

export interface SampleShipment {
  carrier: typeof SAMPLE_CARRIERS[number];
  trackingNumber: string;
  status: typeof SAMPLE_TRACKING_STATES[number];
  eventAt: Date;
  shippedAt: Date;
  shippedBy: Types.ObjectId;
  deliveredAt?: Date;
}

export interface SampleVersion {
  number: number;
  specifications: string;
  artworkVersion: string;
  createdBy: Types.ObjectId;
  createdAt: Date;
  shipment?: SampleShipment;
  confirmedAt?: Date;
  confirmedBy?: Types.ObjectId;
  confirmationReference?: string;
  reminderAt?: Date;
  reminderItemId?: Types.ObjectId;
  draftId?: Types.ObjectId;
}

export interface ISampleOrder {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  accountId: Types.ObjectId;
  dealId: Types.ObjectId;
  title: string;
  kind: 'custom' | 'preproduction';
  versions: SampleVersion[];
  // Amount in hundredths, matching the CRM quotation ledger.
  feeMinor: number;
  currency: QuotationCurrency;
  creditMinimumQuantity?: number;
  feeReference?: string;
  feeConfirmedBy?: Types.ObjectId;
  feeConfirmedAt?: Date;
  creditedPiId?: Types.ObjectId;
  creditedAt?: Date;
  reminderDueAt?: Date;
  reminderRetryAt?: Date;
  trackingCheckAt?: Date;
  requestKey: string;
  requestDigest: string;
  createdAt: Date;
  updatedAt: Date;
}

const embedded = { _id: false, skipTenant: true } as never;
const shipmentSchema = new Schema<SampleShipment>({
  carrier: { type: String, enum: SAMPLE_CARRIERS, required: true },
  trackingNumber: { type: String, required: true, maxlength: 40 },
  status: { type: String, enum: SAMPLE_TRACKING_STATES, required: true },
  eventAt: { type: Date, required: true },
  shippedAt: { type: Date, required: true },
  shippedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  deliveredAt: Date,
}, embedded);

const versionSchema = new Schema<SampleVersion>({
  number: { type: Number, min: 1, max: MAX_SAMPLE_VERSIONS, required: true },
  specifications: { type: String, required: true, maxlength: 2000 },
  artworkVersion: { type: String, required: true, maxlength: 160 },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, required: true },
  shipment: shipmentSchema,
  confirmedAt: Date,
  confirmedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  confirmationReference: { type: String, maxlength: 200 },
  reminderAt: Date,
  reminderItemId: { type: Schema.Types.ObjectId, ref: 'CustomerWorkbenchItem' },
  draftId: { type: Schema.Types.ObjectId, ref: 'DevelopmentLetter' },
}, embedded);

const schema = new Schema<ISampleOrder>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  accountId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
  dealId: { type: Schema.Types.ObjectId, ref: 'Deal', required: true },
  title: { type: String, required: true, maxlength: 160 },
  kind: { type: String, enum: ['custom', 'preproduction'], required: true },
  versions: { type: [versionSchema], required: true },
  feeMinor: { type: Number, required: true, min: 0, max: 100_000_000_000, validate: Number.isSafeInteger },
  currency: { type: String, required: true, enum: QUOTATION_CURRENCY },
  creditMinimumQuantity: { type: Number, min: 1, max: 1_000_000_000, validate: Number.isSafeInteger },
  feeReference: { type: String, maxlength: 160 },
  feeConfirmedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  feeConfirmedAt: Date,
  creditedPiId: Schema.Types.ObjectId,
  creditedAt: Date,
  reminderDueAt: Date,
  reminderRetryAt: Date,
  trackingCheckAt: Date,
  requestKey: { type: String, required: true, select: false },
  requestDigest: { type: String, required: true, select: false },
}, { timestamps: true, optimisticConcurrency: true });

schema.index({ organizationId: 1, projectId: 1, accountId: 1, dealId: 1, requestKey: 1 }, { unique: true });
schema.index({ organizationId: 1, projectId: 1, accountId: 1, dealId: 1, createdAt: -1, _id: -1 });
schema.index({ reminderDueAt: 1, _id: 1 }, { sparse: true });
schema.index({ trackingCheckAt: 1, _id: 1 }, { sparse: true });

export type SampleOrderDocument = HydratedDocument<ISampleOrder>;
export const SampleOrder = model('SampleOrder', schema);
