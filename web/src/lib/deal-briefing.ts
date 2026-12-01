import type { DealBriefingFeed, DealBriefingItem } from '@/types/deal-briefing';

export function briefingDay(timeZone: string, now = new Date()): string | null {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
    const value = (key: string) => parts.find(p => p.type === key)?.value;
    return `${value('year')}-${value('month')}-${value('day')}`;
  } catch { return null; }
}
export const briefingCardCount = (item: DealBriefingItem) => item.intent.length + item.silence.length;
export function unreadBriefing(feed: DealBriefingFeed | null, enabled: boolean, now = new Date()): DealBriefingItem | undefined {
  if (!enabled || !feed?.available) return;
  return feed.items.find(item => !item.readAt && item.localDay === briefingDay(item.timeZone, now) && briefingCardCount(item) > 0);
}
export function briefingDestination(card: { accountId: string; quote?: { id: string } }): string | null {
  const id = card.quote ? card.quote.id : card.accountId;
  if (typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id)) return null;
  return card.quote ? `/quotations?quotationId=${encodeURIComponent(id)}` : `/customers/${encodeURIComponent(id)}`;
}
