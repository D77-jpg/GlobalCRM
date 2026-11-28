import './tenant-setup';
import { Schema, model, type HydratedDocument, type Types } from 'mongoose';
import { QUOTATION_CURRENCY, type QuotationCurrency } from '../constants';

export interface IPaymentLedger {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  invoiceId: Types.ObjectId;
  reference: string;
  slipSha256: string;
  slipKey: string;
  slipMime: string;
  slipSize: number;
  submittedBy: Types.ObjectId;
  status: 'pending' | 'confirmed' | 'rejected';
  reviewedBy?: Types.ObjectId;
  reviewedAt?: Date;
  reviewNote?: string;
  currency?: QuotationCurrency;
  grossMinor?: number;
  feeMinor?: number;
  rateToInvoice?: string;
  netInvoiceMinor?: number;
  feeInvoiceMinor?: number;
  actualCostMinor?: number;
  costReference?: string;
  createdAt: Date;
  updatedAt: Date;
}

const optionalMinor = { type: Number, min: 0, validate: Number.isSafeInteger };
const schema = new Schema<IPaymentLedger>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  invoiceId: { type: Schema.Types.ObjectId, ref: 'ProformaInvoice', required: true },
  reference: { type: String, required: true, maxlength: 100 },
  slipSha256: { type: String, required: true, select: false },
  slipKey: { type: String, required: true, select: false },
  slipMime: { type: String, required: true },
  slipSize: { type: Number, required: true },
  submittedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  status: { type: String, enum: ['pending', 'confirmed', 'rejected'], default: 'pending', required: true },
  reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: Date,
  reviewNote: { type: String, maxlength: 500 },
  currency: { type: String, enum: QUOTATION_CURRENCY },
  grossMinor: optionalMinor,
  feeMinor: optionalMinor,
  rateToInvoice: String,
  netInvoiceMinor: optionalMinor,
  feeInvoiceMinor: optionalMinor,
  actualCostMinor: { ...optionalMinor, select: false },
  costReference: { type: String, maxlength: 160, select: false },
}, { timestamps: true, optimisticConcurrency: true });

schema.index({ organizationId: 1, slipSha256: 1 }, { unique: true });
schema.index({ organizationId: 1, reference: 1 }, { unique: true });
schema.index({ organizationId: 1, projectId: 1, invoiceId: 1, createdAt: -1, _id: -1 });
schema.index({ organizationId: 1, projectId: 1, status: 1, createdAt: 1, _id: 1 });
export type PaymentLedgerDocument = HydratedDocument<IPaymentLedger>;
export const PaymentLedger = model('PaymentLedger', schema);
