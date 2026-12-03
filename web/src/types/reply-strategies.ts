export type ReplyStrategyKey = 'A' | 'B' | 'C';
export interface BusinessReplyStrategy {
  key: ReplyStrategyKey; title: string; objective: string; rationale: string; nextStep: string; tradeOff: string;
  sourceIds: string[]; subject: string; bodyText: string;
  checks: { id: string; text: string; status: string; sourceIds: string[]; reason?: string;
    quotes?: { sourceId: string; quote: string; start: number; end: number }[] }[];
}
export interface BusinessReplySet {
  id: string; version: number; status: 'generating' | 'ready' | 'unavailable' | 'failed' | 'uncertain';
  source: { kind: 'mail' | 'channel'; id: string; customerId: string; fingerprint: string };
  strategies: BusinessReplyStrategy[]; selectedKey: ReplyStrategyKey | null; errorCode: string | null;
  scope: { preparationOnly: true; businessRecordsWritten: 0; externalMessagesSent: 0 };
}
