import { parseVerifierJson, type SemanticVerifier } from './fact-verifier';
import { verifyBusinessAnswer, type BusinessAnswerIssue, type BusinessReadEvidence } from './business-answer-grounding';
import { renderBusinessAnswerPlan } from './business-answer-plan';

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
      issues = [{ id: 'plan', status: 'invalid_format', reason: code }];
      if (attempt > 0) {
        if (previousChecked) return previousChecked;
        throw Error('INVALID_BUSINESS_PLAN');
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
    if (!input.verifier || !hasFacts) throw Error('INVALID_BUSINESS_PLAN');
    await input.revalidate();
    raw = await input.repair({ previousPlan: raw, ...(rendered !== undefined ? { renderedText: rendered } : {}), issues });
  }
  throw Error('INVALID_BUSINESS_PLAN');
}
