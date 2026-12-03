const MAX_TIMER_MS = 2_147_483_647;

export function retryAfterMilliseconds(value: unknown, now = Date.now()): number {
  if (typeof value !== 'string' && typeof value !== 'number') return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(MAX_TIMER_MS, Math.ceil(seconds * 1000));
  const date = Date.parse(String(value));
  return Number.isFinite(date) ? Math.min(MAX_TIMER_MS, Math.max(0, date - now)) : 0;
}

/** Only callers that already poll GETs schedule another read. Never retry a write. */
export function pollingDelay(error: unknown, normalMs: number): number {
  if (!error || typeof error !== 'object' || !('status' in error) || error.status !== 429) return normalMs;
  const wait = 'retryAfterMs' in error && typeof error.retryAfterMs === 'number' && Number.isFinite(error.retryAfterMs) ? error.retryAfterMs : 0;
  return Math.max(normalMs, wait > 0 ? wait : 60_000);
}
