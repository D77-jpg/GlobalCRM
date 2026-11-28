import { Types } from 'mongoose';
import { Project, type ProjectTradePack } from '../models/Project';
import type { AuthUser } from '../types/express';
import { isProjectManager, requireProjectId } from '../utils/access';
import { ApiError } from '../utils/ApiError';

type TradePackFields = Omit<ProjectTradePack, 'version'>;

const packaging: TradePackFields = {
  requiredRfqFields: ['product', 'size', 'qty', 'logo', 'color'],
  minimumQuantity: 100,
  sizeDimensions: 2,
  packagingChecks: true,
  ownDomains: [],
  customsMaterials: [
    { label: 'Textile packaging', terms: ['velvet', 'microfiber', 'suede', 'cotton', 'linen', 'pouch', '织物', '棉'] },
    { label: 'Paper packaging', terms: ['paperboard', 'cardboard', 'kraft', 'rigid box', 'paper bag', '纸板', '礼盒'] },
  ],
};

const presets: Record<string, TradePackFields> = {
  packaging,
  fitness: {
    requiredRfqFields: ['product', 'qty', 'material', 'size'],
    minimumQuantity: 1, sizeDimensions: 0, packagingChecks: false, ownDomains: [],
    customsMaterials: [
      { label: 'Fitness equipment', terms: ['steel', 'cast iron', 'urethane', 'rubber', 'dumbbell', 'barbell', '杠铃', '哑铃'] },
    ],
  },
  homeDecor: {
    requiredRfqFields: ['product', 'qty', 'material', 'size', 'color', 'packaging'],
    minimumQuantity: 1, sizeDimensions: 2, packagingChecks: false, ownDomains: [],
    customsMaterials: [
      { label: 'Home decor', terms: ['glass', 'ceramic', 'wood frame', 'canvas', 'wall art', '玻璃', '陶瓷', '木框'] },
    ],
  },
};

export const legacyRfqRules = packaging;
export const legacyOwnDomains = ['genesisbags.com', 'genesisgroup.cn'];

function toTradePack({ version, requiredRfqFields, minimumQuantity, sizeDimensions, packagingChecks, ownDomains, customsMaterials }: ProjectTradePack): ProjectTradePack {
  return {
    version, requiredRfqFields, minimumQuantity, sizeDimensions, packagingChecks, ownDomains,
    customsMaterials: customsMaterials.map(({ label, terms }) => ({ label, terms })),
  };
}

export async function findProjectTradePack(projectId: Types.ObjectId | string) {
  const row = await Project.findOne({ _id: projectId, status: 'active' }).select('tradePack').lean();
  return row?.tradePack;
}

function projectTradeScope(actor: AuthUser) {
  if (!actor.organizationId || !Types.ObjectId.isValid(actor.organizationId)) throw ApiError.forbidden();
  return { _id: requireProjectId(actor), organizationId: actor.organizationId, status: 'active' };
}

export async function getProjectTradePack(actor: AuthUser) {
  const project = await Project.findOne(projectTradeScope(actor)).select('tradePack').lean();
  if (!project) throw ApiError.notFound('项目不存在或无权访问');
  const pack = project.tradePack ? toTradePack(project.tradePack) : { ...packaging, ownDomains: legacyOwnDomains, version: 0 };
  return { pack, presets: isProjectManager(actor) ? presets : undefined };
}

export async function updateProjectTradePack(actor: AuthUser, expectedVersion: number, value: TradePackFields) {
  if (!isProjectManager(actor)) throw ApiError.forbidden('只有项目管理员可以维护行业包');
  const scope = projectTradeScope(actor);
  const result = await Project.findOneAndUpdate({
    ...scope,
    ...(expectedVersion === 0 ? { 'tradePack.version': { $exists: false } } : { 'tradePack.version': expectedVersion }),
  }, { $set: { tradePack: { ...value, version: expectedVersion + 1 } } }, {
    new: true, runValidators: true,
  }).select('tradePack').lean();
  if (!result?.tradePack) {
    if (!await Project.exists(scope)) throw ApiError.notFound('项目不存在或无权访问');
    throw ApiError.conflict('行业包已更新，请刷新后重试');
  }
  return toTradePack(result.tradePack);
}
