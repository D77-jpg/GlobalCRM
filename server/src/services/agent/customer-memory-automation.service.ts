import { createHash } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { z } from 'zod';
import env from '../../config/env';
import { AgentAction } from '../../models';
import { CustomerMemoryAutomation, CustomerMemoryJob, type CustomerMemoryJobDocument } from '../../models/CustomerMemoryAutomation';
import { CustomerSalesMemory } from '../../models/CustomerSalesMemory';
import type { AuthUser } from '../../types/express';
import { isReadOnly, isProjectManager, requireProjectId } from '../../utils/access';
import { ApiError } from '../../utils/ApiError';
import { controlledSalesActionInput, listCustomerSalesMemory, proposeControlledSalesAction } from './controlled-sales-actions';
import { currentMemoryActor } from './customer-memory-extraction';
import { readCustomerMemorySource } from './customer-memory-source';

export const memoryAutomationInput = z.object({ enabled: z.boolean(), expectedVersion: z.number().int().nonnegative() }).strict();
export const memoryJobListInput = z.object({ before: z.string().regex(/^[a-f\d]{24}$/i).optional() }).strict();
export const memoryJobProposalInput = z.object({ candidate: z.number().int().min(0).max(11) }).strict();
export const memoryJobRetryInput = z.object({ expectedVersion: z.number().int().positive(), acknowledgeUncertain: z.boolean().optional() }).strict();
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
export function memoryActorScope(actor: AuthUser) {
  if (!actor.organizationId || !Types.ObjectId.isValid(actor.organizationId)) throw ApiError.notFound();
  return { organizationId: new Types.ObjectId(actor.organizationId), projectId: requireProjectId(actor), userId: new Types.ObjectId(actor.id) };
}
export function memoryAutomationUnavailable(): never {
  throw new ApiError(503, '客户偏好自动整理尚未启用', 'INTERNAL_ERROR', [{ field: 'agent', message: 'MEMORY_EXTRACTION_DISABLED' }]);
}
export async function getCustomerMemoryAutomation(actor: AuthUser) {
  const current = await currentMemoryActor(actor), row = await CustomerMemoryAutomation.findOne(memoryActorScope(current)).lean();
  return { enabled: row?.enabled ?? false, version: row?.version ?? 0, available: env.AI_MEMORY_EXTRACTION_ENABLED,
    effectiveEnabled: Boolean(row?.enabled && env.AI_MEMORY_EXTRACTION_ENABLED), lastErrorCode: row?.lastErrorCode ?? null };
}
export async function saveCustomerMemoryAutomation(input: z.infer<typeof memoryAutomationInput>, actor: AuthUser) {
  input = memoryAutomationInput.parse(input);
  const current = await currentMemoryActor(actor);
  if (isReadOnly(current)) throw ApiError.forbidden();
  if (input.enabled && !env.AI_MEMORY_EXTRACTION_ENABLED) memoryAutomationUnavailable();
  const scope = memoryActorScope(current), now = new Date();
  let saved;
  if (input.expectedVersion === 0) {
    try { saved = await CustomerMemoryAutomation.create({ ...scope, enabled: input.enabled, version: 1, nextScanAt: now, nextModelAt: now }); }
    catch (error) { if ((error as { code?: number }).code === 11000) throw ApiError.conflict('设置已由其他页面创建，请重新载入'); throw error; }
  } else saved = await CustomerMemoryAutomation.findOneAndUpdate({ ...scope, version: input.expectedVersion }, {
    $set: { enabled: input.enabled, nextScanAt: now, nextModelAt: now },
    $inc: { version: 1 }, $unset: { scanLease: 1, scanLeaseUntil: 1 },
  }, { new: true });
  if (!saved) throw ApiError.conflict('设置已变化，请重新载入');
  return getCustomerMemoryAutomation(current);
}
function jobMetadata(job: CustomerMemoryJobDocument) {
  return { id: job.id, customerId: String(job.customerId), source: { kind: job.sourceKind, id: String(job.sourceId) },
    status: job.status as string, version: job.version, attempts: job.attempts, nextAttemptAt: job.nextAttemptAt,
    issues: job.issues, errorCode: job.errorCode ?? null, candidateCount: job.candidates.length,
    createdAt: job.createdAt, updatedAt: job.updatedAt };
}
async function ownJob(id: string, actor: AuthUser) {
  const scope = memoryActorScope(actor);
  let job = await CustomerMemoryJob.findOne({ ...scope, _id: id });
  if (!job) throw ApiError.notFound('整理任务不存在或无权访问');
  if (job.resultGroupId) job = await CustomerMemoryJob.findOne({ ...scope, _id: job.resultGroupId, customerId: job.customerId });
  if (!job) throw ApiError.notFound('整理任务不存在或无权访问');
  await readCustomerMemorySource(String(job.customerId), job.sourceKind, String(job.sourceId), actor);
  return job;
}
export async function listCustomerMemoryJobs(actor: AuthUser, before?: string) {
  const current = await currentMemoryActor(actor);
  const rows = await CustomerMemoryJob.find({ ...memoryActorScope(current), resultGroupId: null,
    ...(before ? { _id: { $lt: new Types.ObjectId(before) } } : {}) }).sort({ _id: -1 }).limit(31);
  const items = [];
  for (const row of rows.slice(0, 30)) {
    try { await readCustomerMemorySource(String(row.customerId), row.sourceKind, String(row.sourceId), current); items.push(jobMetadata(row)); }
    catch (error) { if (!(error instanceof ApiError) || ![403, 404, 409].includes(error.statusCode)) throw error; }
  }
  return { items, nextCursor: rows.length > 30 ? rows[29].id : null };
}
export async function getCustomerMemoryJob(id: string, actor: AuthUser, includeReviewPolicy = false) {
  const current = await currentMemoryActor(actor), job = await ownJob(id, current);
  const candidates: { field: typeof job.candidates[number]['field']; value: string; sourceKind: typeof job.sourceKind; sourceId: string;
    expectedSourceFingerprint: string; expectedVersion: number; needsChoice: boolean;
    reviewAccess?: 'customer_scope' | 'private_source_owner' }[] = [];
  const metadata = jobMetadata(job);
  const primary = await readCustomerMemorySource(String(job.customerId), job.sourceKind, String(job.sourceId), current);
  if (primary.fingerprint !== job.sourceFingerprint) return { ...metadata, status: 'stale', candidates, issues: ['SOURCE_CHANGED'] };
  if (job.status !== 'ready') return { ...metadata, candidates };
  const sources = new Map<string, Awaited<ReturnType<typeof readCustomerMemorySource>>>();
  for (const ref of job.sources) {
    const source = await readCustomerMemorySource(String(job.customerId), ref.kind, ref.id, current);
    if (source.fingerprint !== ref.fingerprint) return { ...metadata, status: 'stale', candidates, issues: ['SOURCE_CHANGED'] };
    sources.set(`${ref.kind}:${ref.id}`, source);
  }
  const memories = await CustomerSalesMemory.find({ organizationId: current.organizationId, projectId: requireProjectId(current), customerId: job.customerId })
    .select('field version').lean();
  for (const ref of job.candidates) {
    const source = sources.get(`${ref.sourceKind}:${ref.sourceId}`);
    if (!source || !Number.isInteger(ref.start) || !Number.isInteger(ref.end) || ref.start < 0 || ref.end <= ref.start || ref.end > source.text.length) throw ApiError.conflict('候选来源需要重新核对');
    const value = source.text.slice(ref.start, ref.end);
    if (hash(value) !== ref.valueHash || source.fingerprint !== ref.fingerprint) throw ApiError.conflict('候选来源需要重新核对');
    const expectedVersion = memories.find(memory => memory.field === ref.field)?.version ?? 0;
    candidates.push({ field: ref.field, value, sourceKind: ref.sourceKind, sourceId: ref.sourceId,
      expectedSourceFingerprint: ref.fingerprint, expectedVersion, needsChoice: ref.needsChoice || expectedVersion > 0,
      ...(includeReviewPolicy ? { reviewAccess: source.reviewAccess } : {}) });
  }
  return { ...metadata, candidates };
}
export async function proposeCustomerMemoryCandidate(id: string, index: number, actor: AuthUser) {
  const current = await currentMemoryActor(actor);
  if (isReadOnly(current)) throw ApiError.forbidden();
  const detail = await getCustomerMemoryJob(id, current, true), candidate = detail.candidates[index];
  if (detail.status !== 'ready' || !candidate) throw ApiError.conflict('请先核对当前有效的候选');
  if (candidate.reviewAccess === 'private_source_owner' && !isProjectManager(current)) throw ApiError.conflict('个人来信仍属私有，请先人工核实并整理成可共享记录，再提交主管审核');
  const requestKey = 'memory-job-' + hash(`${detail.id}:${index}:${current.id}`);
  const previous = await AgentAction.findOne({ ...memoryActorScope(current), toolName: 'controlled_sales_proposal', requestKey });
  if (previous) return { proposal: await proposeControlledSalesAction(controlledSalesActionInput.parse(previous.arguments.input), current), replayed: true, memory: null };
  const applied = (await listCustomerSalesMemory(detail.customerId, current)).find(row => row.active && row.field === candidate.field &&
    row.value === candidate.value && row.sourceId === candidate.sourceId && (row.sourceKind ?? 'workbench') === candidate.sourceKind);
  if (applied) return { proposal: null, replayed: true, memory: { id: applied.id, version: applied.version } };
  const { needsChoice: _needsChoice, reviewAccess: _reviewAccess, ...input } = candidate;
  return { proposal: await proposeControlledSalesAction(controlledSalesActionInput.parse({ ...input, kind: 'memory', customerId: detail.customerId, requestKey }), current), replayed: false, memory: null };
}
export async function retryCustomerMemoryJob(id: string, input: z.infer<typeof memoryJobRetryInput>, actor: AuthUser) {
  input = memoryJobRetryInput.parse(input);
  const current = await currentMemoryActor(actor);
  if (isReadOnly(current)) throw ApiError.forbidden();
  if (!env.AI_MEMORY_EXTRACTION_ENABLED) memoryAutomationUnavailable();
  const job = await ownJob(id, current), source = await readCustomerMemorySource(String(job.customerId), job.sourceKind, String(job.sourceId), current);
  if (source.fingerprint !== job.sourceFingerprint) throw ApiError.conflict('来源已更新，请等待新版本任务');
  if (job.status === 'uncertain' && !input.acknowledgeUncertain) throw ApiError.conflict('上次模型调用结果未决，请先核对后明确确认重新整理');
  if (!['uncertain', 'blocked', 'failed', 'waiting_budget'].includes(job.status) || job.attempts >= 3) throw ApiError.conflict('当前任务不能自动重试，请人工核对');
  const rule = await CustomerMemoryAutomation.findOne({ ...memoryActorScope(current), _id: job.automationId, enabled: true });
  if (!rule) throw ApiError.conflict('请先启用个人自动整理');
  const members = await CustomerMemoryJob.find({ ...memoryActorScope(current), automationId: rule._id,
    $or: [{ _id: job._id }, { resultGroupId: job._id }] });
  for (const member of members) {
    const fresh = await readCustomerMemorySource(String(member.customerId), member.sourceKind, String(member.sourceId), current);
    if (fresh.fingerprint !== member.sourceFingerprint || member.attempts >= 3 || member.status !== job.status) throw ApiError.conflict('同批来源或任务状态已变化，请重新核对');
  }
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const active = await CustomerMemoryAutomation.updateOne({ ...memoryActorScope(current), _id: rule._id, enabled: true, version: rule.version },
        { $set: { nextScanAt: new Date() } }, { session });
      if (!active.matchedCount) throw ApiError.conflict('自动整理设置已变化');
      // Keep nextModelAt: a manual retry cannot bypass the original quota wait.
      const selected = await CustomerMemoryJob.updateOne({ ...memoryActorScope(current), _id: job._id, version: input.expectedVersion, status: job.status }, {
        $set: { status: 'queued', nextAttemptAt: new Date() }, $inc: { version: 1 },
        $unset: { lease: 1, leaseUntil: 1, resultGroupId: 1, modelStartedAt: 1, modelSettledAt: 1, runId: 1, errorCode: 1, issues: 1 },
      }, { session });
      if (!selected.matchedCount) throw ApiError.conflict('任务版本已变化');
      for (const member of members.filter(row => !row._id.equals(job._id))) {
        const updated = await CustomerMemoryJob.updateOne({ _id: member._id, automationId: rule._id, version: member.version, status: job.status, resultGroupId: job._id }, {
          $set: { status: 'queued', nextAttemptAt: new Date(), issues: [] }, $inc: { version: 1 },
          $unset: { lease: 1, leaseUntil: 1, resultGroupId: 1, modelStartedAt: 1, modelSettledAt: 1, runId: 1, errorCode: 1 },
        }, { session });
        if (!updated.matchedCount) throw ApiError.conflict('同批任务已变化');
      }
    });
  } finally { await session.endSession(); }
  return getCustomerMemoryJob(id, current);
}
