import './tenant-setup';
import { Schema, model, type Types, type HydratedDocument } from 'mongoose';
import { MEMORY_SOURCE_KINDS, type MemorySourceKind } from '../services/agent/customer-memory-types';
import { SALES_MEMORY_FIELDS } from './CustomerSalesMemory';

export interface ICustomerMemoryAutomation {
  organizationId: Types.ObjectId; projectId: Types.ObjectId; userId: Types.ObjectId;
  enabled: boolean; version: number; scanKind: MemorySourceKind;
  cursors: { workbench?: Types.ObjectId; mail?: Types.ObjectId; channel?: Types.ObjectId; followup?: Types.ObjectId };
  nextScanAt: Date; nextModelAt: Date; scanLease?: string; scanLeaseUntil?: Date; lastFinishedAt?: Date; lastErrorCode?: string;
  createdAt: Date; updatedAt: Date;
}
const cursorSchema = new Schema({ workbench: Schema.Types.ObjectId, mail: Schema.Types.ObjectId,
  channel: Schema.Types.ObjectId, followup: Schema.Types.ObjectId }, { _id: false });
const automation = new Schema<ICustomerMemoryAutomation>({
  organizationId: { type: Schema.Types.ObjectId, required: true }, projectId: { type: Schema.Types.ObjectId, required: true },
  userId: { type: Schema.Types.ObjectId, required: true }, enabled: { type: Boolean, default: false, required: true },
  version: { type: Number, default: 1, min: 1, required: true },
  scanKind: { type: String, enum: MEMORY_SOURCE_KINDS, default: 'workbench', required: true },
  cursors: { type: cursorSchema, default: () => ({}) }, nextScanAt: { type: Date, default: Date.now, required: true },
  nextModelAt: { type: Date, default: Date.now, required: true },
  scanLease: String, scanLeaseUntil: Date, lastFinishedAt: Date, lastErrorCode: { type: String, maxlength: 80 },
}, { timestamps: true, versionKey: false });
automation.index({ organizationId: 1, projectId: 1, userId: 1 }, { unique: true, name: 'memory_automation_actor' });
automation.index({ enabled: 1, nextScanAt: 1, _id: 1 }, { name: 'memory_automation_due' });
export const CustomerMemoryAutomation = model<ICustomerMemoryAutomation>('CustomerMemoryAutomation', automation);
export type CustomerMemoryAutomationDocument = HydratedDocument<ICustomerMemoryAutomation>;

export const MEMORY_JOB_STATUSES = ['queued', 'running', 'waiting_budget', 'ready', 'blocked', 'failed', 'uncertain'] as const;
export interface MemorySourceReference { kind: MemorySourceKind; id: string; fingerprint: string }
export interface MemoryCandidateReference {
  field: typeof SALES_MEMORY_FIELDS[number]; sourceKind: MemorySourceKind; sourceId: string; fingerprint: string;
  start: number; end: number; valueHash: string; expectedVersion: number; needsChoice: boolean;
}
export interface ICustomerMemoryJob {
  organizationId: Types.ObjectId; projectId: Types.ObjectId; userId: Types.ObjectId; customerId: Types.ObjectId;
  automationId: Types.ObjectId; sourceKind: MemorySourceKind; sourceId: Types.ObjectId; sourceFingerprint: string; sourceUpdatedAt?: Date;
  status: typeof MEMORY_JOB_STATUSES[number]; version: number; attempts: number; nextAttemptAt: Date;
  lease?: string; leaseUntil?: Date; automationVersion?: number; startedAt?: Date; modelStartedAt?: Date; modelSettledAt?: Date;
  runId?: Types.ObjectId; resultGroupId?: Types.ObjectId;
  sources: MemorySourceReference[]; candidates: MemoryCandidateReference[]; issues: string[]; errorCode?: string;
  createdAt: Date; updatedAt: Date;
}
const sourceRef = new Schema({ kind: { type: String, enum: MEMORY_SOURCE_KINDS, required: true },
  id: { type: String, required: true }, fingerprint: { type: String, required: true } }, { _id: false });
const candidateRef = new Schema({ field: { type: String, enum: SALES_MEMORY_FIELDS, required: true },
  sourceKind: { type: String, enum: MEMORY_SOURCE_KINDS, required: true }, sourceId: { type: String, required: true },
  fingerprint: { type: String, required: true }, start: { type: Number, min: 0, required: true },
  end: { type: Number, min: 1, required: true }, valueHash: { type: String, required: true },
  expectedVersion: { type: Number, min: 0, required: true }, needsChoice: { type: Boolean, required: true } }, { _id: false });
const job = new Schema<ICustomerMemoryJob>({
  organizationId: { type: Schema.Types.ObjectId, required: true }, projectId: { type: Schema.Types.ObjectId, required: true },
  userId: { type: Schema.Types.ObjectId, required: true }, customerId: { type: Schema.Types.ObjectId, required: true },
  automationId: { type: Schema.Types.ObjectId, required: true },
  sourceKind: { type: String, enum: MEMORY_SOURCE_KINDS, required: true }, sourceId: { type: Schema.Types.ObjectId, required: true },
  sourceFingerprint: { type: String, required: true }, sourceUpdatedAt: Date,
  status: { type: String, enum: MEMORY_JOB_STATUSES, default: 'queued', required: true },
  version: { type: Number, default: 1, min: 1, required: true }, attempts: { type: Number, default: 0, min: 0, required: true },
  nextAttemptAt: { type: Date, default: Date.now, required: true }, lease: String, leaseUntil: Date,
  automationVersion: Number, startedAt: Date, modelStartedAt: Date, modelSettledAt: Date,
  runId: Schema.Types.ObjectId, resultGroupId: Schema.Types.ObjectId,
  sources: { type: [sourceRef], default: [] }, candidates: { type: [candidateRef], default: [] },
  issues: { type: [String], default: [] }, errorCode: { type: String, maxlength: 80 },
}, { timestamps: true, versionKey: false });
job.index({ organizationId: 1, projectId: 1, userId: 1, customerId: 1, sourceKind: 1, sourceId: 1, sourceFingerprint: 1 },
  { unique: true, name: 'memory_job_source_revision' });
job.index({ automationId: 1, status: 1, nextAttemptAt: 1, _id: 1 }, { name: 'memory_job_due' });
export const CustomerMemoryJob = model<ICustomerMemoryJob>('CustomerMemoryJob', job);
export type CustomerMemoryJobDocument = HydratedDocument<ICustomerMemoryJob>;
