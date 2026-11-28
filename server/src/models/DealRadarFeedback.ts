import './tenant-setup';
import { Schema, model, type Types } from 'mongoose';

export const RADAR_OUTCOMES = ['accepted', 'false_positive'] as const;

interface IDealRadarFeedback {
  organizationId: Types.ObjectId;
  projectId: Types.ObjectId;
  userId: Types.ObjectId;
  dealId: Types.ObjectId;
  suggestionKey: string;
  kind: 'intent' | 'silence';
  outcome: typeof RADAR_OUTCOMES[number];
}

const schema = new Schema<IDealRadarFeedback>({
  organizationId: { type: Schema.Types.ObjectId, required: true },
  projectId: { type: Schema.Types.ObjectId, required: true },
  userId: { type: Schema.Types.ObjectId, required: true },
  dealId: { type: Schema.Types.ObjectId, required: true },
  suggestionKey: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  kind: { type: String, required: true, enum: ['intent', 'silence'] },
  outcome: { type: String, required: true, enum: RADAR_OUTCOMES },
}, { timestamps: true, versionKey: false });

schema.index({ organizationId: 1, projectId: 1, userId: 1, suggestionKey: 1 }, { unique: true, name: 'deal_radar_feedback_key' });
export const DealRadarFeedback = model('DealRadarFeedback', schema);
