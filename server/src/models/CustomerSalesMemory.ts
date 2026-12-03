import './tenant-setup';
import { Schema, model, type Types } from 'mongoose';

export const SALES_MEMORY_FIELDS = ['material', 'packaging', 'communication', 'payment_preference', 'target_price_band'] as const;

interface ICustomerSalesMemory {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  customerId: Types.ObjectId;
  field: typeof SALES_MEMORY_FIELDS[number];
  value: string;
  version: number;
  sourceKind: 'workbench' | 'mail' | 'channel' | 'followup';
  sourceId: Types.ObjectId;
  sourceFingerprint: string;
  actionId: Types.ObjectId;
  approvedBy: Types.ObjectId;
  revokedAt?: Date;
}

const schema = new Schema<ICustomerSalesMemory>({
  organizationId: { type: Schema.Types.ObjectId, required: true },
  projectId: { type: Schema.Types.ObjectId, required: true },
  customerId: { type: Schema.Types.ObjectId, required: true },
  field: { type: String, enum: SALES_MEMORY_FIELDS, required: true },
  value: { type: String, trim: true, maxlength: 300, required: true },
  version: { type: Number, min: 1, required: true },
  sourceKind: { type: String, enum: ['workbench', 'mail', 'channel', 'followup'], required: true },
  sourceId: { type: Schema.Types.ObjectId, required: true },
  sourceFingerprint: { type: String, maxlength: 64, required: true },
  actionId: { type: Schema.Types.ObjectId, required: true },
  approvedBy: { type: Schema.Types.ObjectId, required: true },
  revokedAt: Date,
}, { timestamps: true, versionKey: false });

schema.index({ organizationId: 1, projectId: 1, customerId: 1, field: 1 }, { unique: true, name: 'customer_sales_memory_field' });
export const CustomerSalesMemory = model('CustomerSalesMemory', schema);
