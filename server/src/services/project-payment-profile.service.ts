import { Types, type ClientSession } from 'mongoose';
import { Project, User } from '../models';
import { ProjectPaymentProfile, type PaymentTemplate } from '../models/ProjectPaymentProfile';
import type { AuthUser } from '../types/express';
import { isProjectManager, requireProjectId } from '../utils/access';
import { ApiError } from '../utils/ApiError';

export function billingScope(actor: AuthUser) {
  if (!actor.organizationId || !Types.ObjectId.isValid(actor.organizationId)) throw ApiError.forbidden();
  return { organizationId: new Types.ObjectId(actor.organizationId), projectId: requireProjectId(actor) };
}

function eligibleReviewers(scope: ReturnType<typeof billingScope>) {
  return { organizationId: scope.organizationId, status: { $ne: 'disabled' },
    $or: [{ role: 'admin' }, { role: { $ne: 'viewer' }, projectIds: scope.projectId }] };
}

export async function paymentProfile(actor: AuthUser) {
  const scope = billingScope(actor);
  const profile = await ProjectPaymentProfile.findOne(scope).lean();
  const isReviewer = profile?.reviewers.some(id => String(id) === actor.id) ?? false;
  const manage = isProjectManager(actor);
  const users = manage ? await User.find(eligibleReviewers(scope)).select('username displayName').sort({ username: 1 }).lean() : undefined;
  return {
    version: profile?.version ?? 0, canReview: isReviewer, canManage: manage,
    reviewerIds: manage ? profile?.reviewers.map(String) ?? [] : undefined,
    users: users?.map(user => ({ id: String(user._id), name: user.displayName || user.username })),
    templates: profile?.templates.map(template => {
      if (manage) return template;
      const { paymentInstructions: _privateInstructions, ...summary } = template;
      return summary;
    }) ?? [],
  };
}

export async function savePaymentProfile(actor: AuthUser, input: {
  expectedVersion: number; reviewerIds: string[]; templates: PaymentTemplate[];
}) {
  if (!isProjectManager(actor)) throw ApiError.forbidden('仅项目管理员可维护收款模板');
  const scope = billingScope(actor);
  if (!await Project.exists({ organizationId: scope.organizationId, _id: scope.projectId, status: 'active' })) {
    throw ApiError.notFound('项目不存在或无权访问');
  }
  const ids = input.reviewerIds.map(id => new Types.ObjectId(id));
  if (ids.length && await User.countDocuments({
    ...eligibleReviewers(scope), _id: { $in: ids },
  }) !== ids.length) throw ApiError.badRequest('核款人须为当前项目的有效可写账号');
  try {
    const profile = await ProjectPaymentProfile.findOneAndUpdate({
      ...scope, version: input.expectedVersion,
    }, {
      $set: { reviewers: ids, templates: input.templates, updatedBy: new Types.ObjectId(actor.id),
        version: input.expectedVersion + 1 },
    }, { new: true, upsert: input.expectedVersion === 0, runValidators: true });
    if (!profile) throw ApiError.conflict('收款模板已更新，请刷新后重试');
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw ApiError.conflict('收款模板已更新，请刷新后重试');
    throw error;
  }
  return paymentProfile(actor);
}

export async function requirePaymentReviewer(actor: AuthUser, session?: ClientSession) {
  const scope = billingScope(actor);
  const filter = { ...scope, reviewers: new Types.ObjectId(actor.id) };
  const current = session
    ? await ProjectPaymentProfile.findOneAndUpdate(filter, { $set: { lastReviewAt: new Date() } }, { session, timestamps: false })
    : await ProjectPaymentProfile.exists(filter);
  if (!current) throw ApiError.forbidden('仅本项目指定的财务核款人可以核款');
  return scope;
}
