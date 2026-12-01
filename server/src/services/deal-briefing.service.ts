import { Types } from 'mongoose';
import { z } from 'zod';
import env from '../config/env';
import { DealBriefing, DealBriefingSchedule, type DealBriefingScheduleDocument } from '../models/DealBriefing';
import { User } from '../models/User';
import { Project } from '../models/Project';
import { Organization } from '../models/Organization';
import { Customer } from '../models/Customer';
import { Deal } from '../models/Deal';
import type { AuthUser } from '../types/express';
import { ApiError } from '../utils/ApiError';
import { isReadOnly, requireProjectId, salesCustomerScope } from '../utils/access';
import { isValidIanaTimezone } from '../utils/timezone';
import { getDealRadar } from './deal-radar.service';

const version = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const dealBriefingScheduleInput = z.discriminatedUnion('enabled', [
  z.object({ enabled: z.literal(false), expectedVersion: version }).strict(),
  z.object({ enabled: z.literal(true), expectedVersion: version,
    localTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
    timeZone: z.string().trim().min(1).max(80).refine(isValidIanaTimezone, '无效IANA时区'),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7).refine(days => new Set(days).size === days.length),
  }).strict(),
]);

export function briefingScope(actor: AuthUser) {
  if (!actor.organizationId || !Types.ObjectId.isValid(actor.organizationId) || !Types.ObjectId.isValid(actor.id)) throw ApiError.notFound();
  return { organizationId: new Types.ObjectId(actor.organizationId), projectId: requireProjectId(actor), userId: new Types.ObjectId(actor.id) };
}

/** Restore current authority for HTTP and background reads; no cached role or
 * saved digest can grant a user's former team/project/mail access. */
export async function currentBriefingActor(actor: AuthUser): Promise<AuthUser> {
  const scope = briefingScope(actor);
  const [user, project, organization] = await Promise.all([
    User.findOne({ _id: scope.userId, organizationId: scope.organizationId, status: 'active' }),
    Project.findOne({ _id: scope.projectId, organizationId: scope.organizationId, status: 'active' }).select('+salesTeams'),
    Organization.exists({ _id: scope.organizationId, status: { $ne: 'suspended' } }),
  ]);
  if (!user || !project || !organization || user.role !== actor.role ||
    (user.role !== 'admin' && !user.projectIds.some(id => id.equals(scope.projectId)))) throw ApiError.notFound('项目或业务权限已变化');
  const team = project.salesTeams?.find(row => String(row.leadId) === user.id);
  return { id: user.id, username: user.username, displayName: user.displayName, role: user.role,
    organizationId: String(scope.organizationId), projectId: String(scope.projectId),
    managedSalesUserIds: team && user.role === 'user' ? [user.id, ...team.memberIds.map(String)] : undefined };
}

export function briefingScheduleDto(row?: DealBriefingScheduleDocument | null) {
  return { available: env.DEAL_BRIEFING_ENABLED, enabled: row?.enabled ?? false, version: row?.version ?? 0,
    localTime: row?.localTime ?? null, timeZone: row?.timeZone ?? null, weekdays: row?.weekdays ?? [],
    nextCheckAt: row?.nextCheckAt ?? null };
}

export async function getDealBriefingSchedule(actor: AuthUser) {
  const current = await currentBriefingActor(actor);
  return briefingScheduleDto(await DealBriefingSchedule.findOne(briefingScope(current)));
}

export async function saveDealBriefingSchedule(input: z.infer<typeof dealBriefingScheduleInput>, actor: AuthUser) {
  input = dealBriefingScheduleInput.parse(input);
  const current = await currentBriefingActor(actor);
  if (isReadOnly(current)) throw ApiError.forbidden();
  if (input.enabled && !env.DEAL_BRIEFING_ENABLED) throw new ApiError(503, '定时早会尚未启用', 'INTERNAL_ERROR');
  const scope = briefingScope(current), { expectedVersion, ...settings } = input;
  if (expectedVersion === 0) {
    try { return briefingScheduleDto(await DealBriefingSchedule.create({ ...scope, ...settings, version: 1, nextCheckAt: new Date() })); }
    catch (error) { if ((error as { code?: number }).code !== 11000) throw error; }
  } else {
    const row = await DealBriefingSchedule.findOneAndUpdate({ ...scope, version: expectedVersion }, {
      $set: { ...settings, nextCheckAt: new Date() }, $inc: { version: 1 },
      $unset: { leaseToken: 1, leaseUntil: 1, lastErrorCode: 1 },
    }, { new: true, runValidators: true });
    if (row) return briefingScheduleDto(row);
  }
  throw ApiError.conflict('早会设置已变化，请刷新后重试');
}

/** Store references only. Historical visibility is always recomputed, never
 * inferred from the permissions held when the worker prepared a briefing. */
export async function listDealBriefings(actor: AuthUser) {
  let current = await currentBriefingActor(actor);
  if (!env.DEAL_BRIEFING_ENABLED) return { available: false, items: [] };
  const rows = await DealBriefing.find(briefingScope(current)).sort({ generatedAt: -1, _id: -1 }).limit(20);
  if (!rows.length) return { available: true, items: [] };
  let radar = await getDealRadar(current);
  const fresh = await currentBriefingActor(actor);
  if (JSON.stringify(current) !== JSON.stringify(fresh)) { current = fresh; radar = await getDealRadar(current); }
  if (JSON.stringify(current) !== JSON.stringify(await currentBriefingActor(current))) throw ApiError.conflict('早会权限已变化，请刷新');
  const cards = [...radar.intent, ...radar.silence];
  const accounts = await Customer.find({ ...salesCustomerScope(current), _id: { $in: cards.map(card => card.accountId) },
    archivedAt: null, publicPoolEnteredAt: null, status: { $ne: 'lost' } }).select('_id').lean().maxTimeMS(8000);
  const { organizationId, projectId } = briefingScope(current);
  const deals = await Deal.find({ organizationId, projectId,
    _id: { $in: cards.map(card => card.dealId) }, accountId: { $in: accounts.map(account => account._id) },
    stage: { $in: ['inquiry', 'quoting', 'negotiating'] } }).select('_id').lean().maxTimeMS(8000);
  if (JSON.stringify(current) !== JSON.stringify(await currentBriefingActor(current))) throw ApiError.conflict('早会权限已变化，请刷新');
  const accessible = new Set(deals.map(deal => String(deal._id)));
  const present = new Map(cards.filter(card => accessible.has(card.dealId)).map(card => [`${card.kind}:${card.dealId}:${card.suggestionKey}`, card]));
  return { available: true, items: rows.map(row => {
    const cards = row.references.flatMap(ref => { const card = present.get(`${ref.kind}:${ref.dealId}:${ref.suggestionKey}`); return card ? [card] : []; });
    return { id: row.id, localDay: row.localDay, timeZone: row.timeZone, generatedAt: row.generatedAt, readAt: row.readAt ?? null,
      asOf: radar.asOf, intent: cards.filter(card => card.kind === 'intent'), silence: cards.filter(card => card.kind === 'silence') };
  }) };
}

export async function readDealBriefing(id: string, actor: AuthUser) {
  if (!Types.ObjectId.isValid(id)) throw ApiError.notFound();
  const current = await currentBriefingActor(actor);
  if (isReadOnly(current)) throw ApiError.forbidden();
  const filter = { ...briefingScope(current), _id: id };
  let row = await DealBriefing.findOneAndUpdate({ ...filter, readAt: { $exists: false } }, { $set: { readAt: new Date() } }, { new: true });
  row ??= await DealBriefing.findOne(filter);
  if (!row) throw ApiError.notFound();
  return { id: row.id, readAt: row.readAt! };
}
