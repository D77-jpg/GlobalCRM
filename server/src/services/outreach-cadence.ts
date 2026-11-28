import { DevelopmentLetter } from '../models';
import type { OutreachAutomationConfig } from '../models/OutreachAutomation';

/** Compute next randomized staggered send interval (seconds) within [min, max]. */
export function nextRandomizedPacingMs(minSeconds = 90, maxSeconds = 240, rng = Math.random): number {
  const lo = Math.max(30, Math.trunc(minSeconds));
  const hi = Math.max(lo, Math.trunc(maxSeconds));
  const jitter = lo + Math.floor(rng() * (hi - lo + 1));
  return jitter * 1000;
}

/** Keep a randomized staggered interval between automatic sends, even if many rows are due. */
export async function campaignPacingReady(
  config: Pick<InstanceType<typeof OutreachAutomationConfig>, '_id' | 'nextPacingAt' | 'minPacingSeconds'>,
  now: Date,
): Promise<boolean> {
  if (config.nextPacingAt && now.getTime() < new Date(config.nextPacingAt).getTime()) return false;
  const last = await DevelopmentLetter.findOne({
    automationCampaignId: config._id,
    status: { $in: ['sent', 'opened', 'queued', 'scheduled', 'sending', 'retrying'] },
  }).sort({ sentAt: -1, createdAt: -1 }).select('createdAt sentAt').lean();
  const at = last?.sentAt ?? last?.createdAt;
  const minFloorMs = Math.max(60_000, Number(config.minPacingSeconds ?? 60) * 1000);
  return !at || now.getTime() - new Date(at).getTime() >= minFloorMs;
}
