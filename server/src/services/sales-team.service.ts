import { Types } from 'mongoose';
import { Project, User } from '../models';
import type { AuthUser } from '../types/express';
import { ApiError } from '../utils/ApiError';
import { isProjectManager, requireProjectId } from '../utils/access';

export interface SalesTeamInput {
  id?: string;
  name: string;
  leadId: string;
  memberIds: string[];
}

function managerScope(actor: AuthUser) {
  if (!isProjectManager(actor) || !actor.organizationId) throw ApiError.forbidden();
  return { _id: requireProjectId(actor), organizationId: new Types.ObjectId(actor.organizationId), status: 'active' };
}

function eligibleUsers(scope: ReturnType<typeof managerScope>) {
  return { organizationId: scope.organizationId, status: { $ne: 'disabled' }, projectIds: scope._id, role: 'user' };
}

export async function listSalesTeams(actor: AuthUser) {
  const scope = managerScope(actor);
  const [project, users] = await Promise.all([
    Project.findOne(scope).select('+salesTeams +salesTeamsVersion').lean(),
    User.find(eligibleUsers(scope)).select('displayName username').sort({ username: 1 }).lean(),
  ]);
  if (!project) throw ApiError.notFound('项目不存在或无权访问');
  return {
    version: project.salesTeamsVersion ?? 0,
    teams: (project.salesTeams ?? []).map(team => ({
      id: String(team._id), name: team.name, leadId: String(team.leadId), memberIds: team.memberIds.map(String),
    })),
    users: users.map(user => ({ id: String(user._id), name: user.displayName || user.username })),
  };
}

export async function replaceSalesTeams(actor: AuthUser, version: number, input: SalesTeamInput[]) {
  const scope = managerScope(actor);
  const current = await Project.findOne(scope).select('+salesTeams +salesTeamsVersion').lean();
  if (!current) throw ApiError.notFound('项目不存在或无权访问');
  if ((current.salesTeamsVersion ?? 0) !== version) throw ApiError.conflict('销售组已变更，请刷新后重试');
  const ids = new Set((current.salesTeams ?? []).map(team => String(team._id)));
  const updatedIds = new Set<string>();
  const users = new Set<string>();
  const names = new Set<string>();
  for (const team of input) {
    const key = team.name.toLowerCase();
    if (names.has(key)) throw ApiError.badRequest('销售组名称不能重复');
    names.add(key);
    if (team.id) {
      if (!ids.has(team.id) || updatedIds.has(team.id)) throw ApiError.badRequest('无效的销售组编号');
      updatedIds.add(team.id);
    }
    for (const id of [team.leadId, ...team.memberIds]) {
      if (users.has(id)) throw ApiError.badRequest('同一销售人员在项目内只能属于一个销售组');
      users.add(id);
    }
  }
  const active = users.size ? await User.countDocuments({ ...eligibleUsers(scope), _id: { $in: [...users] } }) : 0;
  if (active !== users.size) throw ApiError.badRequest('销售组成员必须是当前项目和组织的有效销售账号');
  const salesTeams = input.map(team => ({
    _id: team.id ? new Types.ObjectId(team.id) : new Types.ObjectId(),
    name: team.name, leadId: new Types.ObjectId(team.leadId), memberIds: team.memberIds.map(id => new Types.ObjectId(id)),
  }));
  const result = await Project.updateOne({
    ...scope, salesTeamsVersion: version === 0 ? { $in: [null, 0] } : version,
  }, { $set: { salesTeams, salesTeamsVersion: version + 1 } }, { runValidators: true });
  if (!result.matchedCount) throw ApiError.conflict('销售组已变更，请刷新后重试');
  return listSalesTeams(actor);
}
