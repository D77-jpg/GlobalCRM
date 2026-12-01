import { parseVerifierJson, type SemanticVerifier } from './fact-verifier';
import { verifyBusinessAnswer, type BusinessAnswerIssue, type BusinessReadEvidence } from './business-answer-grounding';
import { BusinessAnswerReferenceError, renderBusinessAnswerPlan } from './business-answer-plan';
import { AgentProviderError } from './provider';

interface Query { name: string; arguments: unknown; sourceId: string; snapshot: string }
export interface AnswerRepairInput { previousPlan: string; renderedText?: string; issues: BusinessAnswerIssue[] }

/** At most one complete re-composition. Never approve a failed clause,
 * accept guessed values, replay a write or loop until a test happens to pass. */
export async function checkedBusinessAnswer(input: {
  rawPlan: string; evidence: BusinessReadEvidence[]; queries: Query[]; customerId?: string; quotationId?: string; verifier?: SemanticVerifier;
  revalidate: () => Promise<void>; repair: (failure: AnswerRepairInput) => Promise<string>;
  onChecked?: (result: Awaited<ReturnType<typeof verifyBusinessAnswer>>) => void;
}): Promise<string> {
  let raw = input.rawPlan;
  let previousChecked: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    await input.revalidate();
    let rendered: string | undefined;
    let issues: BusinessAnswerIssue[];
    try {
      rendered = renderBusinessAnswerPlan(parseVerifierJson(raw), input.evidence, input.queries, input.customerId, input.quotationId);
      issues = [];
    } catch (error) {
      const code = error instanceof Error && /^[A-Z_]{1,80}$/.test(error.message) ? error.message : 'INVALID_BUSINESS_PLAN';
      issues = [{ id: 'plan', status: 'invalid_format', reason: code,
        ...(error instanceof BusinessAnswerReferenceError ? { sourceId: error.sourceId, path: error.path } : {}) }];
      if (attempt > 0) {
        if (previousChecked) return previousChecked;
        throw new AgentProviderError('BUSINESS_ANSWER_PLAN_INVALID');
      }
    }
    if (rendered !== undefined) {
      const result = await verifyBusinessAnswer(rendered, input.evidence, input.verifier);
      await input.revalidate();
      input.onChecked?.(result);
      previousChecked = result.text;
      if (result.complete || !result.repairable || attempt > 0) return result.text;
      issues = result.issues;
    }
    // Unavailable evidence/provider is not fixed by inventing another answer.
    const hasFacts = input.evidence.some(source => !source.sourceId.startsWith('crm-query:') && !source.sourceId.startsWith('crm-operation:'));
    if (!input.verifier || !hasFacts) throw new AgentProviderError('BUSINESS_ANSWER_PLAN_INVALID');
    await input.revalidate();
    raw = await input.repair({ previousPlan: raw, ...(rendered !== undefined ? { renderedText: rendered } : {}), issues });
  }
  throw new AgentProviderError('BUSINESS_ANSWER_PLAN_INVALID');
}
