import './tenant-setup';
import { Schema, model, type Types } from 'mongoose';
import { QUOTATION_CURRENCY, type QuotationCurrency } from '../constants';
import { quotationExchangeRateDefinition, type QuotationExchangeRate } from './quotation-exchange-rate';

export const DEAL_STAGES = ['inquiry', 'quoting', 'negotiating', 'won', 'lost'] as const;

export interface IDeal {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  accountId: Types.ObjectId;
  contactId?: Types.ObjectId;
  source: 'inquiry' | 'repeat_order' | 'globalsite' | 'legacy';
  sourceKey: string;
  requestHash?: string;
  title: string;
  stage?: typeof DEAL_STAGES[number];
  expectedAmount?: number;
  currency?: QuotationCurrency;
  exchangeRate?: QuotationExchangeRate;
  expectedOrderDate?: Date;
  lossReason?: string;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const DealSchema = new Schema<IDeal>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  accountId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
  contactId: { type: Schema.Types.ObjectId, ref: 'Contact' },
  source: { type: String, enum: ['inquiry', 'repeat_order', 'globalsite', 'legacy'], required: true },
  sourceKey: { type: String, required: true, maxlength: 120 },
  requestHash: { type: String, select: false },
  title: { type: String, required: true, trim: true, maxlength: 200 },
  stage: { type: String, enum: DEAL_STAGES },
  expectedAmount: { type: Number, min: 0 },
  currency: { type: String, enum: QUOTATION_CURRENCY },
  exchangeRate: quotationExchangeRateDefinition,
  expectedOrderDate: Date,
  lossReason: { type: String, trim: true, maxlength: 500 },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true, versionKey: false });

DealSchema.index({ organizationId: 1, projectId: 1, accountId: 1, source: 1, sourceKey: 1 }, { unique: true });
DealSchema.index({ organizationId: 1, projectId: 1, accountId: 1, updatedAt: -1, _id: -1 });

export const Deal = model('Deal', DealSchema);
