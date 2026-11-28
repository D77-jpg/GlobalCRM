import './tenant-setup';
import { Schema, model, type Types } from 'mongoose';

export const CONTACT_ROLES = ['procurement', 'design', 'decision_maker', 'freight', 'brand', 'other'] as const;

export interface IContact {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  accountId: Types.ObjectId;
  source: 'legacy_primary' | 'legacy_alternate' | 'manual';
  sourceKey: string;
  name?: string;
  email?: string;
  phone?: string;
  whatsapp?: string;
  title?: string;
  role?: typeof CONTACT_ROLES[number];
  discoverySource?: string;
  discoveredAt?: Date;
  confidence?: number;
  createdBy?: Types.ObjectId;
}

const ContactSchema = new Schema<IContact>({
  organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true },
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', required: true },
  accountId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
  source: { type: String, enum: ['legacy_primary', 'legacy_alternate', 'manual'], required: true },
  sourceKey: { type: String, required: true, maxlength: 256 },
  name: { type: String, trim: true, maxlength: 120 },
  email: { type: String, trim: true, lowercase: true, maxlength: 200 },
  phone: { type: String, trim: true, maxlength: 60 },
  whatsapp: { type: String, trim: true, maxlength: 200 },
  title: { type: String, trim: true, maxlength: 120 },
  role: { type: String, enum: CONTACT_ROLES },
  discoverySource: String,
  discoveredAt: Date,
  confidence: Number,
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true, versionKey: false });

ContactSchema.index({ organizationId: 1, projectId: 1, accountId: 1, sourceKey: 1 }, { unique: true });
ContactSchema.index({ organizationId: 1, projectId: 1, source: 1, email: 1 }, {
  partialFilterExpression: { source: 'manual', email: { $type: 'string' } },
});

export const Contact = model('Contact', ContactSchema);
