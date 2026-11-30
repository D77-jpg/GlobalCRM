import { z } from 'zod';

export const replyStrategyRequest = z.object({ fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  requestKey: z.string().trim().min(8).max(128) }).strict();
export const replyStrategySelection = z.object({ key: z.enum(['A', 'B', 'C']), expectedVersion: z.number().int().positive() }).strict();
export const replyStrategySchema = z.object({
  key: z.enum(['A', 'B', 'C']), title: z.string().trim().min(1).max(80),
  objective: z.string().trim().min(1).max(600), rationale: z.string().trim().min(1).max(1000),
  nextStep: z.string().trim().min(1).max(600), tradeOff: z.string().trim().min(1).max(600),
  sourceIds: z.array(z.string().min(1).max(220)).min(1).max(16),
  bodyText: z.string().trim().min(1).max(8000),
}).strict();
export const replyStrategyOutput = z.object({
  status: z.enum(['ready', 'unavailable']), reason: z.string().max(1000),
  strategies: z.array(replyStrategySchema).max(3),
}).strict().superRefine((value, ctx) => {
  if (value.status === 'ready' ? value.strategies.length !== 3 || new Set(value.strategies.map(row => row.key)).size !== 3 : value.strategies.length !== 0) {
    ctx.addIssue({ code: 'custom', message: 'A ready result requires exactly A, B and C; unavailable results cannot contain usable drafts' });
  }
});
export type ReplyStrategy = z.infer<typeof replyStrategySchema>;
export const replyStrategyReview = z.object({
  replyAppropriate: z.boolean(), claimsAndBuyerRequirementsSupported: z.boolean(),
  strategies: z.array(z.object({ key: z.enum(['A', 'B', 'C']), actionable: z.boolean(),
    matchesBuyerConstraints: z.boolean(), bodyFollowsPlan: z.boolean() }).strict()).length(3),
  pairs: z.array(z.object({ left: z.enum(['A', 'B', 'C']), right: z.enum(['A', 'B', 'C']),
    differentBusinessDecision: z.boolean() }).strict()).length(3),
}).strict();
export function replyStrategiesApproved(review: z.infer<typeof replyStrategyReview>) {
  const pairs = review.pairs.map(row => [row.left, row.right].sort().join(''));
  return review.replyAppropriate && review.claimsAndBuyerRequirementsSupported &&
    new Set(review.strategies.map(row => row.key)).size === 3 &&
    review.strategies.every(row => row.actionable && row.matchesBuyerConstraints && row.bodyFollowsPlan) &&
    new Set(pairs).size === 3 && pairs.every(key => ['AB', 'AC', 'BC'].includes(key)) &&
    review.pairs.every(row => row.differentBusinessDecision);
}
