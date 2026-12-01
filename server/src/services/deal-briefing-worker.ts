import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import env from '../config/env';
import { trackBackgroundRun } from '../background/in-flight';
import { DealBriefing, DealBriefingSchedule, type IDealBriefingSchedule } from '../models/DealBriefing';
import { User } from '../models/User';
import { runWithTenant } from '../models/tenant-context';
import { getDealRadar } from './deal-radar.service';
import { briefingScope, currentBriefingActor } from './deal-briefing.service';
import { ApiError } from '../utils/ApiError';

/** Same-local-day catch-up. Repeated DST hours share the durable day key;
 * nonexistent times can catch up after the clock advances. Invalid zones fail. */
export function dueBriefingDay(schedule: Pick<IDealBriefingSchedule, 'localTime' | 'timeZone' | 'weekdays'>, now: Date): string | undefined {
  if (!schedule.localTime || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(schedule.localTime) || !schedule.timeZone) return;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: schedule.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
    const get = (key: string) => parts.find(part => part.type === key)!.value;
    const day = `${get('year')}-${get('month')}-${get('day')}`;
    const weekday = new Date(day + 'T00:00:00Z').getUTCDay();
    const minutes = +get('hour') * 60 + +get('minute'), [hour, minute] = schedule.localTime.split(':').map(Number);
    if (!schedule.weekdays.includes(weekday) || minutes < hour! * 60 + minute! || minutes > hour! * 60 + minute! + 180) return;
    return day;
  } catch { return; }
}

export async function tickDealBriefings(now = new Date(), build: typeof getDealRadar = getDealRadar) {
  if (!env.DEAL_BRIEFING_ENABLED) return 0;
  let prepared = 0;
  await runWithTenant({ bypass: true, source: 'deal-briefing-worker' }, async () => {
    for (let count = 0; count < 20; count++) {
      const token = randomUUID();
      const claimedAt = Date.now();
      const schedule = await DealBriefingSchedule.findOneAndUpdate({ enabled: true, nextCheckAt: { $lte: now },
        $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }] }, {
        // Schedules have minute precision. Preserve that boundary so a scan at
        // hh:mm:57 cannot postpone the requested hh:mm+1 until :57 again.
        $set: { leaseToken: token, leaseUntil: new Date(+now + 120_000), nextCheckAt: new Date(Math.floor(+now / 60_000) * 60_000 + 60_000) },
      }, { new: true, sort: { nextCheckAt: 1, _id: 1 } });
      if (!schedule) break;
      const fence = { _id: schedule._id, organizationId: schedule.organizationId, projectId: schedule.projectId,
        userId: schedule.userId, enabled: true, version: schedule.version, leaseToken: token };
      try {
        const localDay = dueBriefingDay(schedule, now);
        if (!localDay) continue;
        await runWithTenant({ organizationId: String(schedule.organizationId), source: 'deal-briefing-actor' }, async () => {
          const user = await User.findOne({ _id: schedule.userId, organizationId: schedule.organizationId, status: 'active' });
          if (!user || user.role === 'viewer') throw ApiError.notFound();
          let actor = await currentBriefingActor({ id: user.id, username: user.username, displayName: user.displayName, role: user.role,
            organizationId: String(schedule.organizationId), projectId: String(schedule.projectId) });
          const scope = briefingScope(actor);
          if (await DealBriefing.exists({ ...scope, localDay })) return;
          const radar = await build(actor);
          const fresh = await currentBriefingActor(actor);
          if (JSON.stringify(fresh) !== JSON.stringify(actor)) throw ApiError.conflict('早会权限已变化');
          actor = fresh;
          const references = [...radar.intent, ...radar.silence].map(card => ({ dealId: card.dealId, kind: card.kind, suggestionKey: card.suggestionKey }));
          if (!env.DEAL_BRIEFING_ENABLED) throw ApiError.conflict('早会已关闭');
          const session = await mongoose.startSession();
          try {
            await session.withTransaction(async () => {
              const locked = await DealBriefingSchedule.updateOne({ ...fence, leaseUntil: { $gt: new Date(+now + Date.now() - claimedAt) } },
                { $set: { lastDay: localDay }, $unset: { lastErrorCode: 1 } }, { session });
              if (!locked.matchedCount) throw ApiError.conflict('早会设置或执行权已变化');
              await DealBriefing.create([{ ...briefingScope(actor), scheduleId: schedule._id, scheduleVersion: schedule.version,
                localDay, timeZone: schedule.timeZone!, generatedAt: now, references }], { session });
            });
            prepared++;
          } finally { await session.endSession(); }
        });
      } catch (error) {
        const code = error instanceof ApiError && [403, 404, 409].includes(error.statusCode) ? 'ACCESS_OR_SETTINGS_CHANGED' : 'READ_FAILED';
        await DealBriefingSchedule.updateOne(fence, { $set: { lastErrorCode: code, nextCheckAt: new Date(+now + 300_000) } });
      } finally {
        await DealBriefingSchedule.updateOne(fence, { $unset: { leaseToken: 1, leaseUntil: 1 } });
      }
    }
  });
  return prepared;
}

let timer: NodeJS.Timeout | undefined, busy = false;
export function startDealBriefingWorker() {
  if (timer || !env.DEAL_BRIEFING_ENABLED) return;
  const tick = () => {
    if (busy || mongoose.connection.readyState !== 1) return;
    busy = true;
    void trackBackgroundRun(() => tickDealBriefings()).catch(() => undefined).finally(() => { busy = false; });
  };
  tick(); timer = setInterval(tick, 15_000); timer.unref();
}
export function stopDealBriefingWorker() { if (timer) clearInterval(timer); timer = undefined; }
