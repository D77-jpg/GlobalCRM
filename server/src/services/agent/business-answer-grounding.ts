import { isNonFactualText, type SemanticVerifier } from './fact-verifier';

export interface BusinessReadEvidence { sourceId: string; text: string }

/** Keep internal CRM answers separate from customer-facing email fallback. */
export async function verifyBusinessAnswer(body: string, evidence: BusinessReadEvidence[], verifier?: SemanticVerifier) {
  const segments = body.split(/\n+/).map(text => text.trim()).filter(Boolean).map((text, index) => ({ id: `s${index}`, text }));
  const unavailable = { text: '这次没有完成资料核对，暂不展示未核实的回答。请稍后重试或缩小查询范围。', complete: false, supported: 0 };
  if (!verifier || !evidence.length || !segments.length || segments.length > 64 || body.length > 20000
      || JSON.stringify(evidence).length > 32000 || new Set(evidence.map(row => row.sourceId)).size !== evidence.length) return unavailable;
  try {
    const checks = await verifier.check({ segments, evidence });
    const sources = new Map(evidence.map(row => [row.sourceId, row.text]));
    const kept: string[] = [];
    let supported = 0;
    for (const segment of segments) {
      const matching = checks.filter(check => check.id === segment.id);
      if (matching.length !== 1) continue;
      const check = matching[0]!;
      if (check.status === 'non_claim' && !check.quotes.length && isNonFactualText(segment.text)) { kept.push(segment.text); continue; }
      if (check.status !== 'supported' || !check.quotes.length) continue;
      if (!check.quotes.every(quote => {
        const source = sources.get(quote.sourceId);
        return source !== undefined && quote.quote.length > 0 && Number.isInteger(quote.start) && Number.isInteger(quote.end)
          && quote.start >= 0 && quote.end > quote.start && Array.from(source).slice(quote.start, quote.end).join('') === quote.quote;
      })) continue;
      supported++;
      kept.push(segment.text);
    }
    if (!supported) return unavailable;
    const complete = kept.length === segments.length;
    return { text: kept.join('\n') + (complete ? '\n\n【已核对 CRM 资料】' : '\n\n【部分内容未通过核对，已暂不展示】'), complete, supported };
  } catch { return unavailable; }
}
