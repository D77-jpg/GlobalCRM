import { createHash, randomUUID } from 'node:crypto';
import mongoose, { Types, type Query } from 'mongoose';
import env from '../../config/env';
import { createLogger } from '../../config/logger';
import { trackBackgroundRun } from '../../background/in-flight';
import { AgentRun, ChannelMessage, Customer, CustomerWorkbenchItem, FollowUp, User } from '../../models';
import { MailMessage } from '../../models/MailMessage';
import { CustomerMemoryAutomation, CustomerMemoryJob, type CustomerMemoryAutomationDocument,
  type CustomerMemoryJobDocument, type MemoryCandidateReference } from '../../models/CustomerMemoryAutomation';
import { runWithTenant } from '../../models/tenant-context';
import type { AuthUser } from '../../types/express';
import { isReadOnly } from '../../utils/access';
import { ApiError } from '../../utils/ApiError';
import { listCustomerSalesMemory } from './controlled-sales-actions';
import { currentMemoryActor, extractCustomerMemory } from './customer-memory-extraction';
import { readCustomerMemorySource } from './customer-memory-source';
import { MEMORY_SOURCE_KINDS, type MemorySourceKind } from './customer-memory-types';
import type { AgentProvider } from './provider';

const SCAN_BATCH = 20, MODEL_BATCH = 15, LEASE_MS = 300_000;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const revoked = () => new ApiError(409, '自动整理已关闭或执行权已变化', 'CONFLICT', [{ field: 'agent', message: 'MEMORY_AUTOMATION_REVOKED' }]);
const sourceChanged = () => new ApiError(409, '整理来源已变化', 'CONFLICT', [{ field: 'agent', message: 'MEMORY_SOURCE_CHANGED' }]);
const codeIs = (error: unknown, code: string) => error instanceof ApiError && error.details?.some(detail => detail.message === code);

async function restoreActor(rule: CustomerMemoryAutomationDocument): Promise<AuthUser> {
  const user = await User.findOne({ _id: rule.userId, organizationId: rule.organizationId, status: { $ne: 'disabled' } });
  if (!user) throw ApiError.notFound();
  const actor = await currentMemoryActor({ id: user.id, username: user.username, displayName: user.displayName || user.username,
    role: user.role, organizationId: String(rule.organizationId), projectId: String(rule.projectId) });
  if (isReadOnly(actor)) throw ApiError.forbidden();
  return actor;
}
function ruleFence(rule: CustomerMemoryAutomationDocument) {
  return { _id: rule._id, organizationId: rule.organizationId, projectId: rule.projectId, userId: rule.userId,
    enabled: true, version: rule.version, scanLease: rule.scanLease };
}
type SourceRow = { _id: Types.ObjectId; customerId?: Types.ObjectId | null; sourceMailId?: Types.ObjectId };
async function captureSources(rule: CustomerMemoryAutomationDocument, actor: AuthUser) {
  // Personal automation processes owned accounts, including for a manager; it
  // does not fan out across the manager's whole team or other private boxes.
  const ids = await Customer.distinct('_id', { organizationId: rule.organizationId, projectId: rule.projectId,
    ownerId: rule.userId, archivedAt: null, publicPoolEnteredAt: null }).maxTimeMS(5000);
  const kind = rule.scanKind, cursor = rule.cursors[kind];
  const filter = { organizationId: rule.organizationId, projectId: rule.projectId, customerId: { $in: ids },
    ...(cursor ? { _id: { $gt: cursor } } : {}) };
  const query = (range: typeof filter) => (kind === 'workbench' ? CustomerWorkbenchItem.find({ ...range, status: 'resolved' })
    : kind === 'mail' ? MailMessage.find({ ...range, deleted: { $ne: true }, $or: [{ mailboxUserId: rule.userId }, { visibility: 'project_shared' }] })
    : kind === 'channel' ? ChannelMessage.find({ ...range, direction: 'inbound' }) : FollowUp.find(range)) as Query<SourceRow[], unknown>;
  const { _id: _cursor, ...recentFilter } = filter;
  const [rows, recent] = await Promise.all([
    query(filter).select('_id customerId sourceMailId').sort({ _id: 1 }).limit(SCAN_BATCH).lean<SourceRow[]>().maxTimeMS(5000),
    query(recentFilter).select('_id customerId sourceMailId').sort({ updatedAt: -1, _id: -1 }).limit(SCAN_BATCH).lean<SourceRow[]>().maxTimeMS(5000),
  ]);
  const prepared: { customerId: Types.ObjectId; kind: MemorySourceKind; id: Types.ObjectId; fingerprint: string; updatedAt: Date }[] = [];
  const combined = [...new Map([...recent, ...rows].map(row => [String(row._id), row])).values()];
  for (const row of combined) {
    if (!row.customerId) continue;
    const canonical = kind === 'channel' && row.sourceMailId ? { kind: 'mail' as const, id: row.sourceMailId } : { kind, id: row._id };
    try {
      const source = await readCustomerMemorySource(String(row.customerId), canonical.kind, String(canonical.id), actor);
      prepared.push({ customerId: row.customerId, ...canonical, fingerprint: source.fingerprint, updatedAt: source.updatedAt });
    } catch (error) { if (!(error instanceof ApiError) || ![403, 404, 409].includes(error.statusCode)) throw error; }
  }
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const set: Record<string, unknown> = { scanKind: MEMORY_SOURCE_KINDS[(MEMORY_SOURCE_KINDS.indexOf(kind) + 1) % MEMORY_SOURCE_KINDS.length] };
      const unset: Record<string, 1> = {};
      if (rows.length === SCAN_BATCH) set['cursors.' + kind] = rows[rows.length - 1]._id;
      else unset['cursors.' + kind] = 1;
      const locked = await CustomerMemoryAutomation.updateOne(ruleFence(rule), { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) }, { session });
      if (!locked.matchedCount) throw revoked();
      if (prepared.length) await CustomerMemoryJob.bulkWrite(prepared.map(source => {
        const key = { organizationId: rule.organizationId, projectId: rule.projectId, userId: rule.userId,
          customerId: source.customerId, sourceKind: source.kind, sourceId: source.id, sourceFingerprint: source.fingerprint };
        return { updateOne: { filter: key, update: { $setOnInsert: { ...key, automationId: rule._id, status: 'queued',
          sourceUpdatedAt: source.updatedAt, version: 1, attempts: 0, nextAttemptAt: new Date(), createdAt: new Date(), updatedAt: new Date() } }, upsert: true, timestamps: false } };
      }), { session, timestamps: false });
    });
  } finally { await session.endSession(); }
  return prepared.length;
}
async function recoverInterrupted(rule: CustomerMemoryAutomationDocument) {
  const stale = await CustomerMemoryJob.find({ automationId: rule._id, status: 'running',
    $or: [{ lease: { $ne: rule.scanLease } }, { leaseUntil: { $lte: new Date() } }] }).limit(MODEL_BATCH);
  const visited = new Set<string>();
  for (const row of stale) {
    const anchorId = String(row.resultGroupId ?? row._id);
    if (visited.has(anchorId)) continue;
    visited.add(anchorId);
    const anchor = await CustomerMemoryJob.findOne({ _id: anchorId, automationId: rule._id });
    if (!anchor) continue;
    const run = anchor.startedAt && await AgentRun.exists({ projectId: rule.projectId, userId: rule.userId,
      workflowId: anchor._id, kind: 'memory_extraction', createdAt: { $gte: anchor.startedAt } });
    const uncertain = Boolean(anchor.modelStartedAt || run);
    const members = { automationId: rule._id, status: 'running', lease: anchor.lease,
      $or: [{ _id: anchor._id }, { resultGroupId: anchor._id }] };
    await CustomerMemoryJob.updateMany(members, [
      { $set: { status: uncertain ? 'uncertain' : 'queued', nextAttemptAt: new Date(), version: { $add: ['$version', 1] },
        ...(!uncertain ? { attempts: { $max: [0, { $subtract: ['$attempts', 1] }] } }
          : { errorCode: 'MODEL_OUTCOME_UNKNOWN', issues: ['MANUAL_RECONCILIATION_REQUIRED'] }) } },
      { $unset: ['lease', 'leaseUntil', ...(!uncertain ? ['resultGroupId', 'runId', 'startedAt'] : [])] },
    ]);
  }
}

/** One bounded cycle. Mongo leases fence concurrent processes; automatic
 * results are previews only, never memory approval or customer contact. */
export async function runCustomerMemoryAutomationCycle(options?: { automationId?: string; provider?: AgentProvider }) {
  if (!env.AI_MEMORY_EXTRACTION_ENABLED) return false;
  const token = randomUUID(), now = new Date();
  const claimed = await runWithTenant({ bypass: true, source: 'memory-automation-dispatch' }, () => CustomerMemoryAutomation.findOneAndUpdate({
    enabled: true, nextScanAt: { $lte: now }, ...(options?.automationId ? { _id: options.automationId } : {}),
    $or: [{ scanLease: null }, { scanLeaseUntil: { $lte: now } }],
  }, { $set: { scanLease: token, scanLeaseUntil: new Date(now.getTime() + LEASE_MS) } }, { new: true, sort: { nextScanAt: 1, _id: 1 } }));
  if (!claimed) return false;
  const rule = claimed;
  await runWithTenant({ organizationId: String(rule.organizationId), source: 'memory-automation' }, async () => {
    let group: CustomerMemoryJobDocument[] = [], lost = false;
    const jobFence = () => ({ automationId: rule._id, _id: { $in: group.map(job => job._id) }, lease: token, status: 'running' as const });
    const heartbeat = setInterval(() => {
      void (async () => {
        const renewed = await CustomerMemoryAutomation.updateOne(ruleFence(rule), { $set: { scanLeaseUntil: new Date(Date.now() + LEASE_MS) } });
        if (!renewed.matchedCount) { lost = true; return; }
        if (group.length) await CustomerMemoryJob.updateMany(jobFence(), { $set: { leaseUntil: new Date(Date.now() + LEASE_MS) } });
      })().catch(() => { lost = true; });
    }, 30_000).unref();
    const check = async () => {
      if (!env.AI_MEMORY_EXTRACTION_ENABLED || lost || !await CustomerMemoryAutomation.exists(ruleFence(rule))) throw revoked();
      if (group.length && await CustomerMemoryJob.countDocuments(jobFence()) !== group.length) throw revoked();
      const actor = await restoreActor(rule);
      if (group.length && !await Customer.exists({ _id: group[0].customerId, organizationId: rule.organizationId,
        projectId: rule.projectId, ownerId: rule.userId, archivedAt: null, publicPoolEnteredAt: null })) throw ApiError.notFound();
      for (const job of group) {
        const source = await readCustomerMemorySource(String(job.customerId), job.sourceKind, String(job.sourceId), actor);
        if (source.fingerprint !== job.sourceFingerprint) throw sourceChanged();
      }
    };
    try {
      const actor = await restoreActor(rule);
      await captureSources(rule, actor);
      await recoverInterrupted(rule);
      if (rule.nextModelAt > new Date()) return;
      await CustomerMemoryJob.updateMany({ automationId: rule._id, status: { $in: ['queued', 'waiting_budget'] }, attempts: { $gte: 3 } }, {
        $set: { status: 'failed', errorCode: 'ATTEMPTS_EXHAUSTED' }, $inc: { version: 1 } });
      const first = await CustomerMemoryJob.findOne({ automationId: rule._id, status: { $in: ['queued', 'waiting_budget'] },
        nextAttemptAt: { $lte: new Date() } }).sort({ sourceUpdatedAt: -1, _id: 1 });
      if (!first) return;
      const rows = await CustomerMemoryJob.find({ automationId: rule._id, customerId: first.customerId,
        ...(first.errorCode === 'SINGLE_SOURCE_RETRY' ? { _id: first._id } : { errorCode: { $ne: 'SINGLE_SOURCE_RETRY' } }),
        status: { $in: ['queued', 'waiting_budget'] }, nextAttemptAt: { $lte: new Date() } }).sort({ sourceUpdatedAt: -1, _id: 1 }).limit(MODEL_BATCH);
      for (const job of rows) {
        try {
          const source = await readCustomerMemorySource(String(job.customerId), job.sourceKind, String(job.sourceId), actor);
          if (source.fingerprint !== job.sourceFingerprint) throw sourceChanged();
          group.push(job);
        } catch (error) {
          if (!(error instanceof ApiError) || ![403, 404, 409].includes(error.statusCode)) throw error;
          await CustomerMemoryJob.updateOne({ _id: job._id, version: job.version, status: job.status }, {
            $set: { status: 'blocked', errorCode: error.statusCode === 409 ? 'SOURCE_CHANGED' : 'ACCESS_CHANGED' }, $inc: { version: 1 } });
        }
      }
      if (!group.length) return;
      await checkRuleOnly();
      const selected = await CustomerMemoryJob.updateMany({ automationId: rule._id, _id: { $in: group.map(job => job._id) }, status: { $in: ['queued', 'waiting_budget'] } }, {
        $set: { status: 'running', lease: token, leaseUntil: new Date(Date.now() + LEASE_MS), automationVersion: rule.version, startedAt: new Date() },
        $inc: { version: 1, attempts: 1 }, $unset: { modelStartedAt: 1, modelSettledAt: 1, runId: 1, resultGroupId: 1, errorCode: 1 },
      });
      if (selected.matchedCount !== group.length) throw revoked();
      const anchor = group[0];
      if (group.length > 1) await CustomerMemoryJob.updateMany({ ...jobFence(), _id: { $in: group.slice(1).map(job => job._id) } }, { $set: { resultGroupId: anchor._id } });
      const inputs = group.map(job => ({ kind: job.sourceKind, id: String(job.sourceId) }));
      for (const memory of await listCustomerSalesMemory(String(anchor.customerId), actor)) if (memory.active &&
        !inputs.some(ref => ref.id === memory.sourceId && ref.kind === (memory.sourceKind ?? 'workbench'))) {
        inputs.push({ kind: memory.sourceKind ?? 'workbench', id: memory.sourceId });
      }
      const result = await extractCustomerMemory(String(anchor.customerId), { sources: inputs }, actor, options?.provider, {
        workflowId: anchor.id, check,
        async onModelStart(runId) {
          await check();
          const updated = await CustomerMemoryJob.updateMany(jobFence(), { $set: { runId, modelStartedAt: new Date() } });
          if (updated.matchedCount !== group.length) throw revoked();
        },
        async onModelSettled() {
          const updated = await CustomerMemoryJob.updateMany(jobFence(), { $set: { modelSettledAt: new Date() } });
          if (updated.matchedCount !== group.length) throw revoked();
        },
      });
      await check();
      const candidates: MemoryCandidateReference[] = [];
      for (const candidate of result.candidates) {
        const source = await readCustomerMemorySource(result.customerId, candidate.sourceKind, candidate.sourceId, await currentMemoryActor(actor));
        if (source.fingerprint !== candidate.expectedSourceFingerprint) throw sourceChanged();
        const start = source.text.indexOf(candidate.value);
        if (start < 0) throw sourceChanged();
        candidates.push({ field: candidate.field, sourceKind: candidate.sourceKind, sourceId: candidate.sourceId,
          fingerprint: source.fingerprint, start, end: start + candidate.value.length, valueHash: digest(candidate.value),
          expectedVersion: candidate.expectedVersion, needsChoice: candidate.needsChoice });
      }
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          const locked = await CustomerMemoryAutomation.updateOne(ruleFence(rule), { $set: { lastFinishedAt: new Date() }, $unset: { lastErrorCode: 1 } }, { session });
          if (!locked.matchedCount) throw revoked();
          const updated = await CustomerMemoryJob.updateMany(jobFence(), { $set: { status: 'ready', issues: result.issues },
            $inc: { version: 1 }, $unset: { lease: 1, leaseUntil: 1, errorCode: 1 } }, { session });
          if (updated.matchedCount !== group.length) throw revoked();
          await CustomerMemoryJob.updateOne({ _id: anchor._id, automationId: rule._id, status: 'ready' }, {
            $set: { sources: result.sources, candidates }, $unset: { resultGroupId: 1 },
          }, { session });
        });
      } finally { await session.endSession(); }
    } catch (error) {
      await CustomerMemoryAutomation.updateOne(ruleFence(rule), { $set: { lastErrorCode: error instanceof ApiError ? error.code : 'MEMORY_CYCLE_FAILED' } });
      if (group.length) {
        const started = await CustomerMemoryJob.findOne(jobFence()).select('modelStartedAt modelSettledAt attempts');
        if (started) {
          let status: 'queued' | 'waiting_budget' | 'blocked' | 'failed' | 'uncertain' = 'failed';
          let errorCode = 'MEMORY_AUTOMATION_FAILED', nextAttemptAt = new Date(Date.now() + 30_000), refundAttempt = false;
          if (started.modelStartedAt && !started.modelSettledAt) {
            status = 'uncertain'; errorCode = 'MODEL_OUTCOME_UNKNOWN';
          } else if (error instanceof ApiError && error.statusCode === 429) {
            status = 'waiting_budget'; errorCode = 'RATE_LIMITED'; refundAttempt = true;
            const tomorrow = new Date(); tomorrow.setUTCHours(24, 0, 0, 0); nextAttemptAt = tomorrow;
            await CustomerMemoryAutomation.updateOne(ruleFence(rule), { $set: { nextModelAt: tomorrow } });
          } else if (codeIs(error, 'MEMORY_AUTOMATION_REVOKED')) {
            status = 'queued'; errorCode = 'AUTOMATION_REVOKED'; refundAttempt = !started.modelStartedAt;
          } else if (error instanceof ApiError && error.statusCode === 413 && group.length > 1 && !started.modelStartedAt) {
            status = 'queued'; errorCode = 'SINGLE_SOURCE_RETRY'; refundAttempt = true;
          } else if (error instanceof ApiError && error.statusCode === 503 && !started.modelStartedAt) {
            status = 'queued'; errorCode = 'MODEL_UNAVAILABLE'; refundAttempt = true;
            nextAttemptAt = new Date(Date.now() + 60_000);
            await CustomerMemoryAutomation.updateOne(ruleFence(rule), { $set: { nextModelAt: nextAttemptAt } });
          } else if (error instanceof ApiError && [403, 404, 409, 413].includes(error.statusCode)) {
            status = 'blocked'; errorCode = error.statusCode === 413 ? 'INPUT_TOO_LARGE' : error.statusCode === 409 ? 'SOURCE_CHANGED' : 'ACCESS_CHANGED';
          } else if (started.attempts < 3) { status = 'queued'; errorCode = 'MODEL_OUTPUT_FAILED'; }
          if (codeIs(error, 'MEMORY_SOURCE_CHANGED') && status !== 'uncertain') {
            const actor = await restoreActor(rule).catch(() => null);
            for (const job of group) {
              let fresh = false;
              try { fresh = Boolean(actor && (await readCustomerMemorySource(String(job.customerId), job.sourceKind, String(job.sourceId), actor)).fingerprint === job.sourceFingerprint); }
              catch (reason) { if (!(reason instanceof ApiError) || ![403, 404, 409].includes(reason.statusCode)) throw reason; }
              await CustomerMemoryJob.updateOne({ ...jobFence(), _id: job._id }, { $set: { status: fresh ? 'queued' : 'blocked', errorCode: 'SOURCE_CHANGED', nextAttemptAt },
                $inc: { version: 1 }, $unset: { lease: 1, leaseUntil: 1, resultGroupId: 1 } });
            }
          } else await CustomerMemoryJob.updateMany(jobFence(), { $set: { status, errorCode, nextAttemptAt,
            ...(status === 'uncertain' ? { issues: ['MANUAL_RECONCILIATION_REQUIRED'] } : {}) },
            $inc: { version: 1, ...(refundAttempt ? { attempts: -1 } : {}) },
            $unset: { lease: 1, leaseUntil: 1, ...(status === 'queued' || status === 'waiting_budget' ? { resultGroupId: 1 } : {}) } });
        }
      }
    } finally {
      clearInterval(heartbeat);
      await CustomerMemoryAutomation.updateOne(ruleFence(rule), { $set: { nextScanAt: new Date(Date.now() + 15_000) },
        $unset: { scanLease: 1, scanLeaseUntil: 1 } });
    }
    async function checkRuleOnly() { if (lost || !await CustomerMemoryAutomation.exists(ruleFence(rule))) throw revoked(); }
  });
  return true;
}

let timer: NodeJS.Timeout | undefined;
let cycle: Promise<unknown> | undefined;
export function startCustomerMemoryAutomationWorker() {
  if (timer || !env.AI_MEMORY_EXTRACTION_ENABLED) return;
  const tick = () => {
    cycle ??= trackBackgroundRun(() => runCustomerMemoryAutomationCycle())
      .catch(() => createLogger('worker').warn('客户偏好整理本轮失败'))
      .finally(() => { cycle = undefined; });
  };
  tick();
  timer = setInterval(tick, 15_000).unref();
}
export function stopCustomerMemoryAutomationWorker() {
  if (timer) clearInterval(timer);
  timer = undefined;
}
