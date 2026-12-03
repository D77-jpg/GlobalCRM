import './tenant-setup';
import { Schema, model, Types, type HydratedDocument } from 'mongoose';
export const SALES_WORK_CHECKS = ['profile', 'signals', 'fit', 'approach'] as const;
export type SalesWorkCheck = typeof SALES_WORK_CHECKS[number];
export type SalesWorkStatus = 'pending' | 'in_progress' | 'completed';
export interface SalesWorkEvent {
  at: Date; by: Types.ObjectId; action: 'arranged' | 'start' | 'save' | 'complete' | 'defer';
  day: string; note: string; checks: SalesWorkCheck[]; nextAction?: string; nextDay?: string;
  requestKey?: string; requestHash?: string;
}
export interface ISalesWorkTask {
  organizationId?: Types.ObjectId; projectId: Types.ObjectId; customerId: Types.ObjectId; assignedTo: Types.ObjectId;
  sourceKey: string; sourceKind: 'automation' | 'next_step' | 'precision'; campaignId?: Types.ObjectId; sourceTaskId?: Types.ObjectId;
  title: string; reason: string; originDay: string; plannedDay: string; timezone: string;
  status: SalesWorkStatus; version: number; checks: SalesWorkCheck[]; note: string; nextAction: string;
  nextDay?: string; analysisId?: Types.ObjectId; completedDay?: string; completedAt?: Date;
  history: SalesWorkEvent[]; createdAt: Date; updatedAt: Date;
}
const schema = new Schema<ISalesWorkTask>({
  projectId: {type: Schema.Types.ObjectId, required: true}, customerId: {type: Schema.Types.ObjectId, required: true},
  assignedTo: {type: Schema.Types.ObjectId, required: true}, sourceKey: {type: String, required: true, maxlength: 180},
  sourceKind: {type: String, enum: ['automation','next_step','precision'], required: true}, campaignId: Schema.Types.ObjectId, sourceTaskId: Schema.Types.ObjectId,
  title: {type: String, required: true, maxlength: 300}, reason: {type: String, required: true, maxlength: 1000},
  originDay: {type: String, required: true}, plannedDay: {type: String, required: true}, timezone: {type: String, required: true},
  status: {type: String, enum: ['pending','in_progress','completed'], default: 'pending'}, version: {type: Number, default: 0},
  checks: [{type: String, enum: SALES_WORK_CHECKS}], note: {type: String, maxlength: 5000, default: ''},
  nextAction: {type: String, maxlength: 1000, default: ''}, nextDay: String, analysisId: Schema.Types.ObjectId,
  completedDay: String, completedAt: Date,
  history: [{_id: false, at: Date, by: Schema.Types.ObjectId, action: {type:String,enum:['arranged','start','save','complete','defer']},
    day: String, note: String, checks: [{type:String,enum:SALES_WORK_CHECKS}], nextAction: String, nextDay: String, requestKey: String, requestHash: String}],
}, {timestamps: true, versionKey: false});
schema.index({organizationId:1,projectId:1,sourceKey:1},{unique:true,name:'sales_work_source_unique'});
schema.index({organizationId:1,projectId:1,assignedTo:1,plannedDay:1,status:1});
schema.index({organizationId:1,projectId:1,assignedTo:1,originDay:1,status:1});
schema.index({organizationId:1,projectId:1,customerId:1,status:1});
export type SalesWorkTaskDocument = HydratedDocument<ISalesWorkTask>;
export const SalesWorkTask = model<ISalesWorkTask>('SalesWorkTask',schema);
