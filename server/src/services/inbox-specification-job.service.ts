import { randomUUID } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { CustomerRfq, Deal, Organization, Project, User } from '../models';
import { InboundSpecification } from '../models/InboundSpecification';
import { runWithTenant } from '../models/tenant-context';
import type { AuthUser } from '../types/express';
import { requireProjectId } from '../utils/access';
import { ApiError } from '../utils/ApiError';
import { canonicalSpecificationSource, inboundSpecificationIdentity, previewInboundSpecifications, type InboundComparisonEvidence, type InboundSpecificationKind } from './inbox-specification-preview.service';
import { createRfq } from './workbench-rfq.service';
import { enqueueInboundSpecification } from './inbox-specification-queue';
import { getCustomerByIdOrThrow } from './customer.service';
import { revalidateInboundHistory } from './inbox-history.service';
import { sealInboundComparison } from './inbound-comparison-context.service';

function sourceScope(actor: AuthUser, sourceKind: InboundSpecificationKind, sourceId: string) {
  if (!actor.organizationId || !Types.ObjectId.isValid(actor.organizationId)) throw ApiError.notFound('无权读取来信');
  return {
    organizationId: new Types.ObjectId(actor.organizationId), projectId: requireProjectId(actor), sourceKind, sourceId: new Types.ObjectId(sourceId),
  };
}

export async function getInboundSpecification(kind: InboundSpecificationKind, id: string, actor: AuthUser, request = false, retryFingerprint?: string) {
  ({ kind, id } = await canonicalSpecificationSource(kind, id, actor));
  const scope = sourceScope(actor, kind, id);
  const identity = await inboundSpecificationIdentity(kind, id, actor);
  let job = await InboundSpecification.findOne(scope);
  if (request && !job) {
    await enqueueInboundSpecification(scope.organizationId, scope.projectId, kind, scope.sourceId, actor.id);
    job = await InboundSpecification.findOne(scope);
  }
  if (retryFingerprint && (job?.adoptedRfqId || (job?.status === 'ready' && job.preview?.fingerprint !== retryFingerprint))) {
    throw ApiError.conflict('规格已被采纳或预览已变化，请重新打开');
  }
  if (request && job && !job.adoptedRfqId && (job.status === 'failed' || (job.status === 'ready' &&
      (retryFingerprint || job.preview?.sourceFingerprint !== identity.fingerprint)))) {
    const updated = await InboundSpecification.findOneAndUpdate({ ...scope, _id: job._id, status: job.status, adoptedRfqId: null,
      ...(job.preview ? { 'preview.fingerprint': job.preview.fingerprint } : {}) }, {
      $set: { status: 'pending', requestedBy: actor.id, attempts: 0, nextAttemptAt: new Date() }, $unset: { preview: 1, comparisonContext: 1 },
    }, { new: true });
    job = updated ?? await InboundSpecification.findOne(scope);
  }
  const preview = job?.status === 'ready' && job.preview?.sourceFingerprint === identity.fingerprint ? job.preview : undefined;
  const rfqId = job?.preview?.source.customerId === identity.customerId ? job.adoptedRfqId?.toString() : undefined;
  const visiblePreview = preview ? { ...preview, history: await revalidateInboundHistory(preview.history, identity.customerId, actor) } : undefined;
  return { status: job?.status === 'ready' && !preview ? 'stale' : job?.status ?? 'new', preview: visiblePreview, rfqId };
}

export async function runInboundSpecificationJob(now = new Date()) {
  const lease = randomUUID();
  const due = { $or: [{ status: 'pending', nextAttemptAt: { $lte: now } }, { status: 'running', leaseUntil: { $lte: now } }] };
  const job = await runWithTenant({ bypass: true, source: 'inbound-specification-dispatch' }, () =>
    InboundSpecification.findOneAndUpdate(due, { $set: { status: 'running', lease, leaseUntil: new Date(now.getTime() + 300_000) }, $inc: { attempts: 1 } },
      { new: true, sort: { nextAttemptAt: 1, _id: 1 } }),
  );
  if (!job) return false;
  await runWithTenant({ organizationId: String(job.organizationId), source: 'inbound-specification' }, async () => {
    const fence = { _id: job._id, projectId: job.projectId, organizationId: job.organizationId, status: 'running', lease };
    const heartbeat = setInterval(() => {
      void InboundSpecification.updateOne(fence, { $set: { leaseUntil: new Date(Date.now() + 300_000) } }).catch(() => undefined);
    }, 30_000).unref();
    try {
      const [user, project, organization] = await Promise.all([
        User.findOne({ _id: job.requestedBy, organizationId: job.organizationId, status: { $ne: 'disabled' } }),
        Project.exists({ _id: job.projectId, organizationId: job.organizationId, status: 'active' }),
        Organization.exists({ _id: job.organizationId, status: { $ne: 'suspended' } }),
      ]);
      if (!user || !project || !organization || (user.role !== 'admin' && !user.projectIds.some(id => id.equals(job.projectId)))) throw ApiError.notFound();
      if (job.attempts > 3) throw ApiError.conflict('提取重试次数已用完');
      const actor: AuthUser = { id: user.id, username: user.username, displayName: user.displayName, role: user.role,
        organizationId: String(job.organizationId), projectId: String(job.projectId) };
      const identity = await inboundSpecificationIdentity(job.sourceKind, String(job.sourceId), actor);
      if (identity.waitingForAttachment && job.attempts < 3) {
        await InboundSpecification.updateOne(fence, { $set: { status: 'pending', nextAttemptAt: new Date(now.getTime() + 15_000) }, $unset: { lease: 1, leaseUntil: 1 } });
        return;
      }
      let comparison: InboundComparisonEvidence | undefined;
      const preview = await previewInboundSpecifications(job.sourceKind, String(job.sourceId), actor, evidence => { comparison = evidence; });
      await InboundSpecification.updateOne(fence, { $set: { status: 'ready', preview,
        ...(comparison ? { comparisonContext: sealInboundComparison(String(job.organizationId), String(job.projectId), job.sourceKind,
          String(job.sourceId), preview.fingerprint, job.id, comparison) } : {}) }, $unset: { lease: 1, leaseUntil: 1, nextAttemptAt: 1 } });
    } catch (error) {
      const retry = job.attempts < 3 && (!(error instanceof ApiError) || error.statusCode === 409);
      await InboundSpecification.updateOne(fence, {
        $set: retry ? { status: 'pending', nextAttemptAt: new Date(now.getTime() + 15_000) } : { status: 'failed' },
        $unset: { lease: 1, leaseUntil: 1 },
      });
    } finally { clearInterval(heartbeat); }
  });
  return true;
}

export async function adoptInboundSpecification(kind: InboundSpecificationKind, id: string, fingerprint: string, actor: AuthUser, dealId?: string) {
  ({ kind, id } = await canonicalSpecificationSource(kind, id, actor));
  const scope = sourceScope(actor, kind, id);
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      const job = await InboundSpecification.findOne(scope).session(session);
      if (!job || job.status !== 'ready' || !job.preview) throw ApiError.conflict('来信规格尚未就绪');
      const current = await inboundSpecificationIdentity(kind, id, actor);
      if (!current.customerId || fingerprint !== job.preview.fingerprint || current.fingerprint !== job.preview.sourceFingerprint) {
        throw ApiError.conflict('请先关联客户并核对当前版本的规格');
      }
      const customer = await getCustomerByIdOrThrow(current.customerId, actor);
      if (customer.archivedAt) throw ApiError.conflict('请先恢复已归档客户');
      const deal = dealId ? await Deal.findOne({ _id: dealId, projectId: scope.projectId, organizationId: scope.organizationId,
        accountId: current.customerId, stage: { $in: ['inquiry', 'quoting', 'negotiating'] },
      }).select('_id').session(session) : null;
      if (dealId && !deal) throw ApiError.notFound('在谈商机不存在或与来信客户不符');
      if (job.adoptedRfqId) {
        const existing = await CustomerRfq.findOne({ _id: job.adoptedRfqId, projectId: scope.projectId,
          organizationId: scope.organizationId, customerId: current.customerId }).select('rfqNo dealId').session(session);
        if (!existing) throw ApiError.conflict('此来信已采纳，请核对核价记录');
        if (dealId && String(existing.dealId) !== dealId) throw ApiError.conflict('此来信已采纳到其他核价记录');
        return { id: existing.id, rfqNo: existing.rfqNo, replayed: true };
      }
      if (!job.preview.rfqLines.length) throw ApiError.conflict('尚未提取到明确产品，请手工补录');
      // Updating the job in the same transaction serializes adoption across users and retries.
      job.adoptedBy = new Types.ObjectId(actor.id);
      job.adoptedAt = new Date();
      await job.save({ session });
      const rfq = await createRfq({ customerId: current.customerId, title: job.preview.source.title.slice(0, 200),
        channel: kind === 'mail' ? 'Email' : 'Channel', lines: job.preview.rfqLines }, actor, {
        session, rfqNo: `RFQ-IN-${job.id}`.toUpperCase(), dealId: deal?._id,
      });
      job.adoptedRfqId = new Types.ObjectId(rfq.id);
      await job.save({ session });
      return { id: rfq.id, rfqNo: rfq.rfqNo, replayed: false };
    });
  } finally { await session.endSession(); }
}
