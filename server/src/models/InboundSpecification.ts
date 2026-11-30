import './tenant-setup';
import { Schema, model, type Types } from 'mongoose';
import type { previewInboundSpecifications } from '../services/inbox-specification-preview.service';
import type { EncryptedSecret } from '../services/credential-crypto';

type SpecificationPreview = Awaited<ReturnType<typeof previewInboundSpecifications>>;

interface IInboundSpecification {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  sourceKind: 'mail' | 'channel';
  sourceId: Types.ObjectId;
  requestedBy: Types.ObjectId;
  status: 'pending' | 'running' | 'ready' | 'failed';
  attempts: number;
  nextAttemptAt?: Date;
  lease?: string;
  leaseUntil?: Date;
  preview?: SpecificationPreview;
  comparisonContext?: EncryptedSecret;
  adoptedRfqId?: Types.ObjectId;
  adoptedBy?: Types.ObjectId;
  adoptedAt?: Date;
}

const schema = new Schema<IInboundSpecification>({
  organizationId: { type: Schema.Types.ObjectId, required: true },
  projectId: { type: Schema.Types.ObjectId, required: true },
  sourceKind: { type: String, enum: ['mail', 'channel'], required: true },
  sourceId: { type: Schema.Types.ObjectId, required: true },
  requestedBy: { type: Schema.Types.ObjectId, required: true },
  status: { type: String, enum: ['pending', 'running', 'ready', 'failed'], required: true },
  attempts: { type: Number, min: 0, default: 0 },
  nextAttemptAt: Date,
  lease: String,
  leaseUntil: Date,
  preview: Schema.Types.Mixed,
  comparisonContext: { type: Schema.Types.Mixed, select: false },
  adoptedRfqId: Schema.Types.ObjectId,
  adoptedBy: Schema.Types.ObjectId,
  adoptedAt: Date,
}, { timestamps: true, versionKey: false });

schema.index({ organizationId: 1, projectId: 1, sourceKind: 1, sourceId: 1 }, { unique: true });
schema.index({ status: 1, nextAttemptAt: 1, leaseUntil: 1 });
export const InboundSpecification = model('InboundSpecification', schema);
