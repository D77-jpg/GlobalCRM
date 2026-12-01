export interface DealBriefingSchedule {
  available: boolean; enabled: boolean; version: number;
  localTime: string | null; timeZone: string | null; weekdays: number[]; nextCheckAt: string | null;
}
export interface DealBriefingCard {
  dealId: string; accountId: string; title: string; buyer: string; kind: 'intent' | 'silence'; suggestionKey: string;
  score: number; reasons: { type: string; at?: string; count?: number; points: number }[];
  quote?: { id: string; number: string; baselineAt: string; quietDays: number; usd: number };
}
export interface DealBriefingItem {
  id: string; localDay: string; timeZone: string; generatedAt: string; readAt: string | null; asOf: string;
  intent: DealBriefingCard[]; silence: DealBriefingCard[];
}
export interface DealBriefingFeed { available: boolean; items: DealBriefingItem[] }
