import './tenant-setup';
import { Schema, model, type Types } from 'mongoose';
import type { EncryptedSecret } from '../services/credential-crypto';

export interface IInboundReplyStrategySet {
  organizationId: Types.ObjectId; projectId: Types.ObjectId; userId: Types.ObjectId;
  sourceKind: 'mail' | 'channel'; sourceId: Types.ObjectId; customerId: Types.ObjectId;
  requestKey: string; fingerprint: string; comparisonFingerprint: string;
  status: 'generating' | 'ready' | 'unavailable' | 'failed' | 'uncertain';
  version: number; lease: string; leaseUntil: Date; runId?: Types.ObjectId;
  payload?: EncryptedSecret; errorCode?: string; selectedKey?: string; selectedAt?: Date;
  createdAt: Date; updatedAt: Date;
}
const schema = new Schema<IInboundReplyStrategySet>({
  organizationId: { type: Schema.Types.ObjectId, required: true }, projectId: { type: Schema.Types.ObjectId, required: true },
  userId: { type: Schema.Types.ObjectId, required: true }, customerId: { type: Schema.Types.ObjectId, required: true },
  sourceKind: { type: String, enum: ['mail', 'channel'], required: true }, sourceId: { type: Schema.Types.ObjectId, required: true },
  requestKey: { type: String, required: true, maxlength: 128 }, fingerprint: { type: String, required: true, maxlength: 64 },
  comparisonFingerprint: { type: String, required: true, maxlength: 64 },
  status: { type: String, enum: ['generating', 'ready', 'unavailable', 'failed', 'uncertain'], required: true },
  version: { type: Number, min: 1, default: 1, required: true }, lease: { type: String, required: true },
  leaseUntil: { type: Date, required: true }, runId: Schema.Types.ObjectId,
  payload: { type: Schema.Types.Mixed, select: false }, errorCode: { type: String, maxlength: 80 },
  selectedKey: { type: String, maxlength: 24 }, selectedAt: Date,
}, { timestamps: true, versionKey: false });
schema.index({ organizationId: 1, projectId: 1, userId: 1, requestKey: 1 }, { unique: true, name: 'reply_strategy_request' });
schema.index({ organizationId: 1, projectId: 1, userId: 1, sourceKind: 1, sourceId: 1, createdAt: -1 }, { name: 'reply_strategy_source' });
export const InboundReplyStrategySet = model<IInboundReplyStrategySet>('InboundReplyStrategySet', schema);
