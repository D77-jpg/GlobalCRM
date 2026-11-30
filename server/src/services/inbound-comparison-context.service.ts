import { createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { z } from 'zod';
import { InboundSpecification } from '../models/InboundSpecification';
import type { AuthUser } from '../types/express';
import { requireProjectId } from '../utils/access';
import { ApiError } from '../utils/ApiError';
import { decryptInboundContext, encryptInboundContext } from './credential-crypto';
import { canonicalSpecificationSource, inboundComparisonIdentity, loadInboundComparisonEvidence,
  type InboundComparisonEvidence, type InboundSpecificationKind } from './inbox-specification-preview.service';

const evidenceSchema = z.object({
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/), complete: z.boolean(), retryable: z.boolean(), issues: z.array(z.string()).max(100),
  sources: z.array(z.object({ id: z.string(), title: z.string(), text: z.string(), page: z.number().optional(), reviewRequired: z.boolean().optional() }).strict()).max(256),
}).strict();
const payloadSchema = z.object({ binding: z.string(), evidence: evidenceSchema }).strict();

export function sealInboundComparison(organizationId: string, projectId: string, kind: InboundSpecificationKind, id: string,
  previewFingerprint: string, jobId: string, evidence: InboundComparisonEvidence) {
  return encryptInboundContext(JSON.stringify({ binding: comparisonBinding(organizationId, projectId, kind, id, previewFingerprint, jobId), evidence }));
}

function comparisonBinding(organizationId: string, projectId: string, kind: InboundSpecificationKind, id: string, previewFingerprint: string, jobId: string) {
  return createHash('sha256').update(JSON.stringify(['comparison-binding-v1', organizationId, projectId, kind, id, previewFingerprint, jobId])).digest('hex');
}

/** Private supplementary cache; never part of the specification preview DTO. */
export async function getInboundComparisonContext(kind: InboundSpecificationKind, id: string, fingerprint: string, actor: AuthUser) {
  ({ kind, id } = await canonicalSpecificationSource(kind, id, actor));
  const projectId = requireProjectId(actor), organizationId = actor.organizationId;
  if (!organizationId || !Types.ObjectId.isValid(organizationId)) throw ApiError.notFound();
  const scope = { organizationId, projectId, sourceKind: kind, sourceId: id, status: 'ready', 'preview.fingerprint': fingerprint };
  const [job, identity] = await Promise.all([
    InboundSpecification.findOne(scope).select('+comparisonContext'), inboundComparisonIdentity(kind, id, actor),
  ]);
  if (!job?.preview || job.preview.sourceFingerprint !== identity.specificationSourceFingerprint) throw ApiError.conflict('来信规格已变化，请重新核对');
  const binding = comparisonBinding(organizationId, String(projectId), kind, id, fingerprint, job.id);
  if (job.comparisonContext) {
    try {
      const cached = payloadSchema.parse(JSON.parse(decryptInboundContext(job.comparisonContext)));
      if (cached.binding === binding && cached.evidence.fingerprint === identity.fingerprint && !cached.evidence.retryable) return cached.evidence;
    } catch { /* Invalid/cross-source ciphertext never becomes evidence. Read only the current authorized source again. */ }
  }
  const evidence = evidenceSchema.parse(await loadInboundComparisonEvidence(kind, id, actor));
  const current = await inboundComparisonIdentity(kind, id, actor);
  if (current.fingerprint !== identity.fingerprint || evidence.fingerprint !== current.fingerprint ||
    current.specificationSourceFingerprint !== job.preview.sourceFingerprint) throw ApiError.conflict('来信或附件已变化，请重新核对');
  const result = await InboundSpecification.updateOne({ ...scope, _id: job._id, 'preview.sourceFingerprint': current.specificationSourceFingerprint },
    { $set: { comparisonContext: sealInboundComparison(organizationId, String(projectId), kind, id, fingerprint, job.id, evidence) } }, { timestamps: false });
  if (!result.matchedCount) throw ApiError.conflict('来信规格已变化，请重新核对');
  return evidence;
}
