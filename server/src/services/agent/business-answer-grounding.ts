import { isNonFactualText, type SemanticVerifier } from './fact-verifier';
import { businessAnswerBlocks, renderBusinessAnswer, type BusinessAnswerBlock } from './business-answer-blocks';

export interface BusinessReadEvidence { sourceId: string; text: string }
export interface BusinessAnswerIssue { id: string; status: string; reason: string; sourceId?: string; path?: string }

/** Fixed internal codes only. Never persist a provider exception, body, key,
 * model explanation or source text as a diagnostic. */
function checkerFailureCode(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  if (code === 'RATE_LIMITED') return 'BUSINESS_CHECK_QUOTA_EXHAUSTED';
  if (code === 'OPENAI_TIMEOUT') return 'BUSINESS_CHECK_TIMEOUT';
  if (code === 'OPENAI_INVALID_RESPONSE') return 'BUSINESS_CHECK_RESPONSE_INVALID';
  if (['CONFLICT', 'UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND'].includes(String(code))) return 'BUSINESS_CHECK_SOURCE_CHANGED';
  if (error instanceof Error && ['UNKNOWN_BUSINESS_REFERENCE', 'DUPLICATE_BUSINESS_REFERENCE', 'DUPLICATE_BUSINESS_EVIDENCE'].includes(error.message)) return 'BUSINESS_CHECK_REFERENCE_INVALID';
  return 'BUSINESS_CHECK_FAILED';
}

/** Keep internal CRM answers separate from customer-facing email fallback. */
export async function verifyBusinessAnswer(body: string, evidence: BusinessReadEvidence[], verifier?: SemanticVerifier) {
  const unavailable = { text: '这次没有完成资料核对，暂不展示未核实的回答。请稍后重试或缩小查询范围。', complete: false, supported: 0,
    issues: [] as BusinessAnswerIssue[], repairable: false, failureCode: 'BUSINESS_ANSWER_UNVERIFIED' as string | undefined };
  if (!verifier) return { ...unavailable, failureCode: 'BUSINESS_CHECKER_UNAVAILABLE' };
  if (!evidence.length) return { ...unavailable, failureCode: 'BUSINESS_EVIDENCE_UNAVAILABLE' };
  if (!body.trim() || body.length > 20000) return { ...unavailable, failureCode: 'BUSINESS_ANSWER_INVALID' };
  if (JSON.stringify(evidence).length > 32000) return { ...unavailable, failureCode: 'BUSINESS_EVIDENCE_LIMIT' };
  if (new Set(evidence.map(row => row.sourceId)).size !== evidence.length) return { ...unavailable, failureCode: 'BUSINESS_EVIDENCE_INVALID' };
  try {
    const blocks = businessAnswerBlocks(body);
    if (!blocks.length || blocks.length > 64 || blocks.reduce((size, block) => size + block.text.length, 0) > 20000) return { ...unavailable, failureCode: 'BUSINESS_BLOCK_LIMIT' };
    const checks = await verifier.check({ segments: blocks.map(({ id, text }) => ({ id, text })), evidence });
    const blockIds = new Set(blocks.map(block => block.id));
    if (checks.some(check => !blockIds.has(check.id))) return { ...unavailable, failureCode: 'BUSINESS_CHECK_RESPONSE_INVALID' };
    const sources = new Map(evidence.map(row => [row.sourceId, row.text]));
    const kept: BusinessAnswerBlock[] = [];
    const issues: BusinessAnswerIssue[] = [];
    let supported = 0;
    for (const segment of blocks) {
      const matching = checks.filter(check => check.id === segment.id);
      if (matching.length !== 1) { issues.push({ id: segment.id, status: 'unverifiable', reason: '核验未完整覆盖该段或返回重复结果' }); continue; }
      const check = matching[0]!;
      if (check.status === 'non_claim' && !check.quotes.length && isNonFactualText(segment.text)) { kept.push(segment); continue; }
      if (check.status !== 'supported' || !check.quotes.length) { issues.push({ id: segment.id, status: check.status, reason: check.reason }); continue; }
      if (!check.quotes.every(quote => {
        const source = sources.get(quote.sourceId);
        return source !== undefined && quote.quote.length > 0 && Number.isInteger(quote.start) && Number.isInteger(quote.end)
          && quote.start >= 0 && quote.end > quote.start && Array.from(source).slice(quote.start, quote.end).join('') === quote.quote;
      })) { issues.push({ id: segment.id, status: 'unverifiable', reason: '引用不属于本次授权原文或位置不正确' }); continue; }
      supported++;
      kept.push(segment);
    }
    if (!supported) return { ...unavailable, issues, repairable: issues.length > 0 };
    const complete = kept.length === blocks.length;
    return { text: renderBusinessAnswer(kept) + (complete ? '\n\n【已核对 CRM 资料】' : '\n\n【部分内容未通过核对，已暂不展示】'), complete, supported,
      issues, repairable: !complete && issues.length > 0, failureCode: complete ? undefined : 'BUSINESS_ANSWER_PARTIAL' };
  } catch (error) { return { ...unavailable, failureCode: checkerFailureCode(error) }; }
}
