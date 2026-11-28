import './tenant-setup';
import { Schema, model, type Types } from 'mongoose';
import { QUOTATION_CURRENCY, type QuotationCurrency } from '../constants';

export const SAMPLE_CREDIT_MODES = ['before_split', 'balance_only'] as const;
export const PAYMENT_METHODS = ['bank_transfer', 'paypal', 'trade_assurance'] as const;
export interface PaymentTemplate {
  key: string;
  label: string;
  currency: QuotationCurrency;
  method: typeof PAYMENT_METHODS[number];
  paymentInstructions: string;
  depositBps: number;
  sampleCreditMode: typeof SAMPLE_CREDIT_MODES[number];
}

export interface IProjectPaymentProfile {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  version: number;
  reviewers: Types.ObjectId[];
  templates: PaymentTemplate[];
  updatedBy: Types.ObjectId;
  lastReviewAt?: Date;
}

export const paymentTemplateSchema = new Schema<PaymentTemplate>({
  key: { type: String, required: true, maxlength: 80 },
  label: { type: String, required: true, maxlength: 120 },
  currency: { type: String, enum: QUOTATION_CURRENCY, required: true },
  method: { type: String, enum: PAYMENT_METHODS, required: true },
  paymentInstructions: { type: String, required: true, maxlength: 1200 },
  depositBps: { type: Number, required: true, min: 0, max: 10_000, validate: Number.isSafeInteger },
  sampleCreditMode: { type: String, required: true, enum: SAMPLE_CREDIT_MODES },
}, { _id: false, skipTenant: true } as never);

const schema = new Schema<IProjectPaymentProfile>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  version: { type: Number, min: 1, required: true },
  reviewers: { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], default: [] },
  templates: { type: [paymentTemplateSchema], default: [] },
  updatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  lastReviewAt: Date,
}, { timestamps: true, versionKey: false });

schema.index({ organizationId: 1, projectId: 1 }, { unique: true });
export const ProjectPaymentProfile = model('ProjectPaymentProfile', schema);
