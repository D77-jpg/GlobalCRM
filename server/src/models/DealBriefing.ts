import './tenant-setup';
import { Schema, model, type HydratedDocument, type Types } from 'mongoose';

export interface IDealBriefingSchedule {
  organizationId: Types.ObjectId; projectId: Types.ObjectId; userId: Types.ObjectId;
  enabled: boolean; version: number; localTime?: string; timeZone?: string; weekdays: number[];
  nextCheckAt: Date; leaseToken?: string; leaseUntil?: Date; lastDay?: string; lastErrorCode?: string;
  createdAt: Date; updatedAt: Date;
}
const schedule = new Schema<IDealBriefingSchedule>({
  organizationId: { type: Schema.Types.ObjectId, required: true }, projectId: { type: Schema.Types.ObjectId, required: true },
  userId: { type: Schema.Types.ObjectId, required: true }, enabled: { type: Boolean, default: false, required: true },
  version: { type: Number, min: 1, default: 1, required: true }, localTime: { type: String, maxlength: 5 },
  timeZone: { type: String, maxlength: 80 }, weekdays: [{ type: Number, min: 0, max: 6 }],
  nextCheckAt: { type: Date, default: Date.now, required: true }, leaseToken: String, leaseUntil: Date,
  lastDay: String, lastErrorCode: { type: String, maxlength: 40 },
}, { timestamps: true, versionKey: false });
schedule.index({ organizationId: 1, projectId: 1, userId: 1 }, { unique: true, name: 'briefing_schedule_actor' });
schedule.index({ enabled: 1, nextCheckAt: 1, _id: 1 }, { name: 'briefing_schedule_due' });
export const DealBriefingSchedule = model<IDealBriefingSchedule>('DealBriefingSchedule', schedule);
export type DealBriefingScheduleDocument = HydratedDocument<IDealBriefingSchedule>;

export interface BriefingReference { dealId: string; kind: 'intent' | 'silence'; suggestionKey: string }
export interface IDealBriefing {
  organizationId: Types.ObjectId; projectId: Types.ObjectId; userId: Types.ObjectId;
  scheduleId: Types.ObjectId; scheduleVersion: number; localDay: string; timeZone: string;
  references: BriefingReference[]; generatedAt: Date; readAt?: Date;
}
const reference = new Schema<BriefingReference>({
  dealId: { type: String, required: true, maxlength: 24 }, kind: { type: String, enum: ['intent', 'silence'], required: true },
  suggestionKey: { type: String, required: true, maxlength: 64 },
}, { _id: false });
const briefing = new Schema<IDealBriefing>({
  organizationId: { type: Schema.Types.ObjectId, required: true }, projectId: { type: Schema.Types.ObjectId, required: true },
  userId: { type: Schema.Types.ObjectId, required: true }, scheduleId: { type: Schema.Types.ObjectId, required: true },
  scheduleVersion: { type: Number, required: true }, localDay: { type: String, required: true, maxlength: 10 },
  timeZone: { type: String, required: true, maxlength: 80 },
  references: { type: [reference], default: [], validate: (refs: unknown[]) => refs.length <= 20 },
  generatedAt: { type: Date, required: true }, readAt: Date,
}, { timestamps: false, versionKey: false });
briefing.index({ organizationId: 1, projectId: 1, userId: 1, localDay: 1 }, { unique: true, name: 'briefing_actor_day' });
briefing.index({ organizationId: 1, projectId: 1, userId: 1, generatedAt: -1, _id: -1 }, { name: 'briefing_actor_recent' });
export const DealBriefing = model<IDealBriefing>('DealBriefing', briefing);
