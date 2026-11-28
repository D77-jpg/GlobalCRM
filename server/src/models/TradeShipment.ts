import './tenant-setup';
import { Schema, model, type HydratedDocument, type Types } from 'mongoose';
import type { ProductCarton } from './Product';

export interface PackedLine {
  line: number;
  productName: string;
  sku?: string;
  hsCode?: string;
  quantity: number;
  carton: ProductCarton;
  cartons: number;
  partialCartonPieces: number;
  cbm: number;
  grossKg: number;
  netKg: number;
  packingSource: 'catalog' | 'verified';
}

export interface ShipmentComplaint {
  _id: Types.ObjectId;
  requestKey: string;
  requestDigest: string;
  category: 'quality' | 'damage' | 'shortage' | 'delay' | 'other';
  description: string;
  evidence?: string;
  reportedAt: Date;
  reportedBy: Types.ObjectId;
  disposition?: string;
  compensationMinor?: number;
  compensationReference?: string;
  resolvedAt?: Date;
  resolvedBy?: Types.ObjectId;
}

export interface ITradeShipment {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  accountId: Types.ObjectId;
  dealId: Types.ObjectId;
  invoiceId: Types.ObjectId;
  lines: PackedLine[];
  sellerAddress: string;
  buyerAddress: string;
  origin: string;
  destination: string;
  vessel?: string;
  voyage?: string;
  etd: Date;
  eta: Date;
  inspectionReference?: string;
  dispatchedAt?: Date;
  dispatchReference?: string;
  dispatchedBy?: Types.ObjectId;
  billRequestAt?: Date;
  billRequestedBy?: Types.ObjectId;
  billReleasedAt?: Date;
  billReleasedBy?: Types.ObjectId;
  billReference?: string;
  complaints: ShipmentComplaint[];
  restockIntervalDays?: number;
  restockBasis?: 'verified_usage' | 'purchase_history';
  restockExpectedAt?: Date;
  restockDueAt?: Date;
  restockTaskId?: Types.ObjectId;
  seasonalPeakMonths: number[];
  repeatDealId?: Types.ObjectId;
  createdBy: Types.ObjectId;
  requestDigest: string;
  createdAt: Date;
}

const embedded = { _id: false, skipTenant: true } as never;
const packed = new Schema<PackedLine>({
  line: { type: Number, required: true, min: 1 },
  productName: { type: String, required: true },
  sku: String,
  hsCode: String,
  quantity: { type: Number, required: true, min: 1 },
  carton: {
    lengthCm: Number, widthCm: Number, heightCm: Number, pcsPerCarton: Number, grossKg: Number, netKg: Number,
  },
  cartons: { type: Number, required: true },
  partialCartonPieces: { type: Number, required: true },
  cbm: { type: Number, required: true },
  grossKg: { type: Number, required: true },
  netKg: { type: Number, required: true },
  packingSource: { type: String, enum: ['catalog', 'verified'], required: true },
}, embedded);

const complaint = new Schema<ShipmentComplaint>({
  requestKey: { type: String, required: true },
  requestDigest: { type: String, required: true },
  category: { type: String, enum: ['quality', 'damage', 'shortage', 'delay', 'other'], required: true },
  description: { type: String, required: true, maxlength: 2000 },
  evidence: { type: String, maxlength: 200 },
  reportedAt: { type: Date, required: true },
  reportedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  disposition: { type: String, maxlength: 2000 },
  compensationMinor: { type: Number, min: 0, validate: Number.isSafeInteger },
  compensationReference: { type: String, maxlength: 160 },
  resolvedAt: Date,
  resolvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
}, { skipTenant: true } as never);

const schema = new Schema<ITradeShipment>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  accountId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
  dealId: { type: Schema.Types.ObjectId, ref: 'Deal', required: true },
  invoiceId: { type: Schema.Types.ObjectId, ref: 'ProformaInvoice', required: true },
  lines: { type: [packed], required: true },
  sellerAddress: { type: String, required: true, maxlength: 300 },
  buyerAddress: { type: String, required: true, maxlength: 300 },
  origin: { type: String, required: true, maxlength: 160 },
  destination: { type: String, required: true, maxlength: 160 },
  vessel: { type: String, maxlength: 120 },
  voyage: { type: String, maxlength: 120 },
  etd: { type: Date, required: true },
  eta: { type: Date, required: true },
  inspectionReference: { type: String, maxlength: 160 },
  dispatchedAt: Date,
  dispatchReference: { type: String, maxlength: 160 },
  dispatchedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  billRequestAt: Date,
  billRequestedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  billReleasedAt: Date,
  billReleasedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  billReference: { type: String, maxlength: 160 },
  complaints: { type: [complaint], default: [] },
  restockIntervalDays: Number,
  restockBasis: { type: String, enum: ['verified_usage', 'purchase_history'] },
  restockExpectedAt: Date,
  restockDueAt: Date,
  restockTaskId: { type: Schema.Types.ObjectId, ref: 'CustomerWorkbenchItem' },
  seasonalPeakMonths: { type: [Number], default: [] },
  repeatDealId: { type: Schema.Types.ObjectId, ref: 'Deal' },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  requestDigest: { type: String, required: true, select: false },
}, { timestamps: true, optimisticConcurrency: true });

schema.index({ organizationId: 1, projectId: 1, invoiceId: 1 }, { unique: true });
schema.index({ organizationId: 1, projectId: 1, accountId: 1, dispatchedAt: -1 });
schema.index({ restockDueAt: 1, _id: 1 }, { sparse: true });

export type TradeShipmentDocument = HydratedDocument<ITradeShipment>;
export const TradeShipment = model('TradeShipment', schema);
