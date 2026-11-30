import { createHash } from 'node:crypto';
import mongoose, { Types, type ClientSession } from 'mongoose';
import { z } from 'zod';
import { AgentAction, Customer, CustomerRfq, CustomerWorkbenchItem, Project, User, type AgentActionDocument } from '../../models';
import { CustomerSalesMemory, SALES_MEMORY_FIELDS } from '../../models/CustomerSalesMemory';
import type { AuthUser } from '../../types/express';
import { customerScope, isProjectManager, requireProjectId } from '../../utils/access';
import { ApiError } from '../../utils/ApiError';
import { getCustomerByIdOrThrow } from '../customer.service';
import { convertRfqToQuotation } from '../workbench-rfq.service';
import { createCustomerWorkbenchItem } from '../workbench-copilot.service';
import { createFollowUp } from '../followup.service';
import { readCustomerMemorySource } from './customer-memory-source';
import { MEMORY_SOURCE_KINDS } from './customer-memory-types';

const objectId = z.string().regex(/^[a-f\d]{24}$/i);
const requestKeySchema = z.string().min(16).max(128).regex(/^[a-zA-Z0-9_.:-]+$/);
const selector = { customerId: objectId, sourceId: objectId, requestKey: requestKeySchema };
export const controlledSalesActionInput = z.discriminatedUnion('kind', [
  z.object({ ...selector, kind: z.literal('quotation') }).strict(),
  z.object({ ...selector, kind: z.literal('followup'), dueAt: z.iso.datetime({ offset: true }) }).strict(),
  z.object({ ...selector, kind: z.literal('visit'), visitedAt: z.iso.datetime({ offset: true }) }).strict(),
  z.object({ ...selector, kind: z.literal('sequence'), steps: z.array(z.object({
    channel: z.enum(['email', 'whatsapp', 'alibaba', 'phone']), day: z.number().int().min(0).max(90),
    when: z.enum(['always', 'no_reply']),
  }).strict()).min(2).max(6).refine(steps => steps.every((step, index) => index === 0 || step.day > steps[index - 1].day), '步骤日期须按顺序递增') }).strict(),
  z.object({ ...selector, kind: z.literal('memory'), field: z.enum(SALES_MEMORY_FIELDS),
    value: z.string().trim().min(1).max(300), expectedVersion: z.number().int().min(0),
    sourceKind: z.enum(MEMORY_SOURCE_KINDS).optional(),
    expectedSourceFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional() }).strict(),
  z.object({ ...selector, kind: z.literal('memory_revoke'), field: z.enum(SALES_MEMORY_FIELDS),
    expectedVersion: z.number().int().positive() }).strict(),
]);
type ProposalInput = z.infer<typeof controlledSalesActionInput>;
const TOOL_NAME = 'controlled_sales_proposal';
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

function projectScope(actor: AuthUser) {
  if (!actor.organizationId || !Types.ObjectId.isValid(actor.organizationId)) throw ApiError.notFound();
  return { organizationId: new Types.ObjectId(actor.organizationId), projectId: requireProjectId(actor) };
}

export async function readControlledSalesSource(input: ProposalInput, actor: AuthUser, session?: ClientSession) {
  const scope = { ...projectScope(actor), customerId: new Types.ObjectId(input.customerId), _id: input.sourceId };
  const customer = await getCustomerByIdOrThrow(input.customerId, actor);
  if (customer.archivedAt) throw ApiError.conflict('请先恢复已归档客户');
  if (input.kind === 'quotation') {
    const rfq = await CustomerRfq.findOne(scope).session(session ?? null).lean();
    if (!rfq) throw ApiError.notFound('核价单不存在或无权访问');
    if (rfq.quotationId) throw ApiError.conflict('核价单已有报价草稿');
    const fingerprint = hash([rfq.updatedAt, rfq.lines, rfq.dealId, rfq.title, rfq.destination, rfq.incoterm]);
    const summary = rfq.lines.map(line => `${line.product} · ${line.qty || '待确认数量'} · ${line.pricingStatus === 'approved' && line.approvedUnitPrice
      ? `${line.approvedCurrency ?? 'USD'} ${line.approvedUnitPrice}` : '待核价'}`).join('\n').slice(0, 2000);
    return { title: rfq.title, fingerprint, updatedAt: rfq.updatedAt, summary };
  }
  if (input.kind === 'memory_revoke') {
    const memory = await CustomerSalesMemory.findOne({ ...scope, field: input.field, revokedAt: null }).session(session ?? null).lean();
    if (!memory) throw ApiError.notFound('有效客户记忆不存在');
    if (memory.version !== input.expectedVersion) throw ApiError.conflict('客户记忆版本已变化');
    return { title: '撤回买家偏好', fingerprint: hash([memory.version, memory.actionId]), updatedAt: new Date(0) };
  }
  if (input.kind === 'memory') {
    const source = await readCustomerMemorySource(input.customerId, input.sourceKind ?? 'workbench', input.sourceId, actor, session);
    if (!source.text.includes(input.value)) throw ApiError.conflict('买家偏好必须引用来源的准确文字');
    if (input.expectedSourceFingerprint && source.fingerprint !== input.expectedSourceFingerprint) throw ApiError.conflict('来源已更新，请重新提炼偏好');
    return { title: source.title, fingerprint: source.fingerprint, updatedAt: source.updatedAt };
  }
  const item = await CustomerWorkbenchItem.findOne(scope).session(session ?? null).lean();
  if (!item) throw ApiError.notFound('跟进依据不存在或无权访问');
  if (input.kind === 'followup' && new Date(input.dueAt).getTime() <= Date.now()) throw ApiError.conflict('跟进时间已过，请重新安排');
  if (input.kind === 'visit' && (item.status !== 'resolved' || !item.resultNote || Date.parse(input.visitedAt) > Date.now())) {
    throw ApiError.conflict('请核实拜访时间和已完成的拜访纪要');
  }
  return { title: item.title, fingerprint: hash([item.updatedAt, item.status, item.resultNote, item.title]), updatedAt: item.updatedAt,
    summary: input.kind === 'visit' ? item.resultNote : undefined };
}

function dto(action: AgentActionDocument) {
  const input = controlledSalesActionInput.parse(action.arguments.input);
  return { id: action.id, input, sourceFingerprint: String(action.arguments.sourceFingerprint), sourceTitle: String(action.arguments.sourceTitle),
    sourceSummary: typeof action.arguments.sourceSummary === 'string' ? action.arguments.sourceSummary : undefined,
    proposalDigest: action.proposalDigest!, businessKey: action.businessKey!, submittedBy: String(action.userId), approvalStatus: action.approvalStatus,
    executionStatus: action.executionStatus, approvedBy: action.approvedBy?.toString(), approvedAt: action.approvedAt,
    resultId: action.resultId?.toString(), createdAt: action.createdAt };
}

export async function proposeControlledSalesAction(input: ProposalInput, actor: AuthUser,
  provenance?: { expectedSourceFingerprint: string; sessionId: string; runId: string }) {
  input = { ...input, customerId: input.customerId.toLowerCase(), sourceId: input.sourceId.toLowerCase() };
  if (input.kind === 'followup') input = { ...input, dueAt: new Date(input.dueAt).toISOString() };
  if (input.kind === 'visit') input = { ...input, visitedAt: new Date(input.visitedAt).toISOString() };
  const scope = { ...projectScope(actor), userId: new Types.ObjectId(actor.id), toolName: TOOL_NAME, requestKey: input.requestKey };
  const previous = await AgentAction.findOne(scope);
  if (previous) {
    await getCustomerByIdOrThrow(input.customerId, actor);
    if (provenance || input.kind === 'memory' && input.sourceKind && input.sourceKind !== 'workbench') {
      const source = await readControlledSalesSource(input, actor);
      if (provenance && (source.fingerprint !== provenance.expectedSourceFingerprint || previous.arguments.sourceFingerprint !== provenance.expectedSourceFingerprint)) throw ApiError.conflict('来源已变化，请重新核对建议');
    }
    if (hash(previous.arguments.input) !== hash(input)) throw ApiError.conflict('提交标识已用于其他建议');
    return dto(previous);
  }
  const source = await readControlledSalesSource(input, actor);
  if (provenance && source.fingerprint !== provenance.expectedSourceFingerprint) throw ApiError.conflict('来源已变化，请重新核对建议');
  const { requestKey: _requestKey, ...businessInput } = input;
  const businessKey = hash([businessInput, source.fingerprint]);
  const proposalDigest = hash([input, source.fingerprint]);
  try {
    return dto(await AgentAction.create({ ...scope, ...(provenance ? { sessionId: provenance.sessionId, runId: provenance.runId } : {}), riskLevel: 'write', requiresApproval: true, approvalStatus: 'pending', executionStatus: 'pending',
      arguments: { input, sourceFingerprint: source.fingerprint, sourceTitle: source.title, sourceSummary: source.summary, customerId: input.customerId }, proposalDigest, businessKey }));
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
    const prior = await AgentAction.findOne(scope);
    if (prior) {
      if (prior.proposalDigest !== proposalDigest) throw ApiError.conflict('提交标识已用于其他建议');
      return dto(prior);
    }
    const sameBusinessAction = await AgentAction.findOne({ ...projectScope(actor), toolName: TOOL_NAME, businessKey });
    if (!sameBusinessAction) throw error;
    if (!sameBusinessAction.userId.equals(actor.id) && !isProjectManager(actor)) throw ApiError.conflict('此业务已有审核建议');
    return dto(sameBusinessAction);
  }
}

export async function listControlledSalesActions(actor: AuthUser) {
  const scope = projectScope(actor);
  const rows = await AgentAction.find({ ...scope, toolName: TOOL_NAME,
    ...(!isProjectManager(actor) ? { userId: actor.id } : {}),
  }).sort({ createdAt: -1 }).limit(50);
  const proposals = rows.map(dto);
  const visible = new Set((await Customer.distinct('_id', { ...customerScope(actor), ...scope,
    _id: { $in: proposals.map(row => row.input.customerId) }, archivedAt: null,
  })).map(String));
  const permitted = await Promise.all(proposals.filter(row => visible.has(row.input.customerId)).map(async row => {
    if (row.input.kind !== 'memory' || !row.input.sourceKind || row.input.sourceKind === 'workbench') return row;
    try { await readControlledSalesSource(row.input, actor); return row; }
    catch (error) { if (error instanceof ApiError && [403, 404, 409].includes(error.statusCode)) return null; throw error; }
  }));
  return permitted.filter((row): row is NonNullable<typeof row> => row !== null);
}

async function executeApproved(input: ProposalInput, source: Awaited<ReturnType<typeof readControlledSalesSource>>, action: AgentActionDocument,
  actor: AuthUser, session: ClientSession) {
  if (input.kind === 'quotation') return (await convertRfqToQuotation(input.sourceId, actor, { session, updatedAt: source.updatedAt })).quotation.id;
  if (input.kind === 'followup') {
    const item = await createCustomerWorkbenchItem({ customerId: input.customerId, kind: 'internal_task', title: source.title,
      ownerRole: 'Sales', dueAt: new Date(input.dueAt), sourceAnalysisId: action.id }, actor, session);
    return item.id;
  }
  if (input.kind === 'visit') {
    const followup = await createFollowUp(input.customerId, { method: 'other', result: 'other', followUpAt: new Date(input.visitedAt),
      content: `${source.title}\n${source.summary}` }, actor.id, actor.projectId, { session, agentActionKey: action.id });
    return followup.id;
  }
  if (input.kind === 'sequence') {
    const channelLabel = { email: '邮件', whatsapp: 'WhatsApp', alibaba: '阿里', phone: '电话' };
    const title = `多渠道跟进计划 · ${source.title}`.slice(0, 500);
    const resultNote = input.steps.map(step => `第 ${step.day} 天 · ${channelLabel[step.channel]} · ${step.when === 'no_reply' ? '仅在买家未回复时跟进' : '按计划核对后跟进'}`).join('\n');
    const item = await createCustomerWorkbenchItem({ customerId: input.customerId, kind: 'internal_task', title, resultNote,
      ownerRole: 'Sales', sourceAnalysisId: action.id }, actor, session);
    return item.id;
  }
  const scope = { ...projectScope(actor), customerId: new Types.ObjectId(input.customerId), field: input.field };
  const current = await CustomerSalesMemory.findOne(scope).session(session);
  if ((current?.version ?? 0) !== input.expectedVersion) throw ApiError.conflict('客户记忆版本已变化');
  if (input.kind === 'memory_revoke') {
    current!.revokedAt = new Date();
    current!.version++;
    await current!.save({ session });
    return current!.id;
  }
  const memory = current ?? new CustomerSalesMemory({ ...scope, version: 0 });
  memory.version++;
  memory.value = input.value;
  memory.sourceKind = input.sourceKind ?? 'workbench';
  memory.sourceId = new Types.ObjectId(input.sourceId);
  memory.sourceFingerprint = source.fingerprint;
  memory.actionId = action._id;
  memory.approvedBy = new Types.ObjectId(actor.id);
  memory.revokedAt = undefined;
  await memory.save({ session });
  return memory.id;
}

export async function decideControlledSalesAction(id: string, proposalDigest: string, decision: 'approve' | 'reject', actor: AuthUser) {
  if (!isProjectManager(actor)) throw ApiError.forbidden('请由项目主管审核');
  const scope = projectScope(actor);
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      const action = await AgentAction.findOne({ ...scope, _id: id, toolName: TOOL_NAME }).session(session);
      if (!action) throw ApiError.notFound('建议不存在或无权访问');
      const input = controlledSalesActionInput.parse(action.arguments.input);
      await getCustomerByIdOrThrow(input.customerId, actor);
      if (action.proposalDigest !== proposalDigest) throw ApiError.conflict('建议版本已变化');
      const status = decision === 'approve' ? 'approved' : 'rejected';
      if (action.approvalStatus === status) return dto(action);
      if (action.approvalStatus !== 'pending') throw ApiError.conflict('建议已审核');

      const source = decision === 'approve' ? await readControlledSalesSource(input, actor, session) : undefined;
      if (source && source.fingerprint !== action.arguments.sourceFingerprint) throw ApiError.conflict('来源已更新，请重建建议');
      if (source) {
        const submitted = await User.findOne({ _id: action.userId, organizationId: scope.organizationId, status: { $ne: 'disabled' } }).session(session);
        const project = await Project.exists({ _id: scope.projectId, organizationId: scope.organizationId, status: 'active' }).session(session);
        if (!submitted || !project || (submitted.role !== 'admin' && !submitted.projectIds.some(value => value.equals(scope.projectId)))) {
          throw ApiError.conflict('提交人已失去项目权限');
        }
        const owner = await getCustomerByIdOrThrow(input.customerId, { id: submitted.id, username: submitted.username,
          displayName: submitted.displayName, role: submitted.role, organizationId: String(scope.organizationId), projectId: String(scope.projectId) });
        if (owner.archivedAt) throw ApiError.conflict('客户已归档');
      }
      action.approvalStatus = status;
      action.approvedBy = new Types.ObjectId(actor.id);
      action.approvedAt = new Date();
      await action.save({ session });
      if (source) {
        action.resultId = new Types.ObjectId(await executeApproved(input, source, action, actor, session));
        action.executionStatus = 'succeeded';
        action.executedAt = new Date();
        action.resultSummary = '已执行审批后的内部操作';
      } else {
        action.executionStatus = 'rejected';
        action.resultSummary = '已拒绝建议';
      }
      await action.save({ session });
      return dto(action);
    });
  } finally { await session.endSession(); }
}

export async function listCustomerSalesMemory(customerId: string, actor: AuthUser) {
  await getCustomerByIdOrThrow(customerId, actor);
  const scope = { ...projectScope(actor), customerId: new Types.ObjectId(customerId) };
  const rows = await CustomerSalesMemory.find(scope).sort({ field: 1 }).lean();
  return Promise.all(rows.map(async row => {
    let current = false;
    try {
      const source = await readCustomerMemorySource(customerId, row.sourceKind, String(row.sourceId), actor);
      current = source.fingerprint === row.sourceFingerprint && source.text.includes(row.value);
    } catch (error) { if (!(error instanceof ApiError) || ![403, 404, 409].includes(error.statusCode)) throw error; }
    // Legacy workbench records keep the manager's audit view. Private source
    // excerpts are never exposed by being copied into a memory or proposal.
    const canReadValue = (current && !row.revokedAt) || row.sourceKind === 'workbench' && isProjectManager(actor);
    return { id: String(row._id), field: row.field, value: canReadValue ? row.value : '', version: row.version, sourceId: String(row.sourceId),
      ...(row.sourceKind !== 'workbench' ? { sourceKind: row.sourceKind } : {}),
      actionId: String(row.actionId), active: Boolean(current && !row.revokedAt), revoked: Boolean(row.revokedAt) };
  }));
}
