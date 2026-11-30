import test from 'node:test';
import assert from 'node:assert/strict';
import { checkedBusinessAnswer } from '../src/services/agent/business-answer-response';
import { businessAnswerChecks, businessAnswerVerdictFor } from '../src/services/agent/business-answer-verdict';
import type { SemanticVerifier } from '../src/services/agent/fact-verifier';

const source = { sourceId: 'crm-record:1', text: JSON.stringify({ record: { company: 'Fictional Evidence Company' } }) };
const query = { name: 'get_current_customer', arguments: {}, sourceId: source.sourceId, snapshot: '{"company":"Fictional Evidence Company"}' };
const valid = JSON.stringify({ blocks: [{ kind: 'facts', entries: [{ label: '公司', sourceId: source.sourceId, path: '/record/company' }] }] });
const bad = JSON.stringify({ blocks: [{ kind: 'text', text: 'We guarantee delivery tomorrow.' }] });
const verifier: SemanticVerifier = { model: 'isolated-test', check: async input => businessAnswerChecks({ checks: input.segments.map(part => ({
  id: part.id, status: part.text.includes('guarantee') ? 'unsupported' : 'supported',
  sourceIds: part.text.includes('guarantee') ? [] : [source.sourceId], reason: 'Controlled synthetic entailment',
})) }, [source]) };

test('a malformed plan receives one complete repair and all resulting facts are verified again', async () => {
  let repairs = 0;
  const result = await checkedBusinessAnswer({ rawPlan: '{"blocks":[]}', evidence: [source], queries: [query], verifier,
    revalidate: async () => {}, repair: async failure => { repairs++; assert.equal(failure.issues[0]!.status, 'invalid_format'); return valid; } });
  assert.equal(repairs, 1); assert.match(result, /Fictional Evidence Company/); assert.match(result, /已核对 CRM 资料/);
});

test('unsupported prose is not rescued; a fresh complete plan must pass verification', async () => {
  let repairs = 0, checks = 0;
  const counted: SemanticVerifier = { model: verifier.model, check: input => { checks++; return verifier.check(input); } };
  const result = await checkedBusinessAnswer({ rawPlan: bad, evidence: [source], queries: [query], verifier: counted,
    revalidate: async () => {}, repair: async failure => { repairs++; assert.match(failure.renderedText!, /guarantee/); return valid; } });
  assert.equal(repairs, 1); assert.equal(checks, 2); assert.match(result, /Fictional Evidence Company/); assert.doesNotMatch(result, /guarantee|tomorrow/);
});

test('a second content failure terminates without looping or claiming completion', async () => {
  let repairs = 0, checks = 0;
  const counted: SemanticVerifier = { model: verifier.model, check: input => { checks++; return verifier.check(input); } };
  const result = await checkedBusinessAnswer({ rawPlan: bad, evidence: [source], queries: [query], verifier: counted,
    revalidate: async () => {}, repair: async () => { repairs++; return bad; } });
  assert.equal(repairs, 1); assert.equal(checks, 2); assert.doesNotMatch(result, /已核对 CRM 资料|guarantee|tomorrow/);
});

test('an unavailable checker is not repaired by inventing another answer', async () => {
  let repairs = 0;
  const result = await checkedBusinessAnswer({ rawPlan: valid, evidence: [source], queries: [query],
    verifier: { model: 'isolated-offline', check: async () => { throw Error('synthetic unavailable'); } },
    revalidate: async () => {}, repair: async () => { repairs++; return valid; } });
  assert.equal(repairs, 0); assert.doesNotMatch(result, /Fictional Evidence Company|已核对 CRM 资料/);
});

test('revoked or changed source permission stops before a repair can resend old context', async () => {
  let allowed = true, repairs = 0;
  const changing: SemanticVerifier = { model: verifier.model, check: async input => { allowed = false; return verifier.check(input); } };
  await assert.rejects(() => checkedBusinessAnswer({ rawPlan: bad, evidence: [source], queries: [query], verifier: changing,
    revalidate: async () => { if (!allowed) throw Error('Source access changed'); }, repair: async () => { repairs++; return valid; } }), /Source access changed/);
  assert.equal(repairs, 0);
});

test('a second malformed plan stops after exactly one repair', async () => {
  let repairs = 0;
  await assert.rejects(() => checkedBusinessAnswer({ rawPlan: '{"blocks":[]}', evidence: [source], queries: [query], verifier,
    revalidate: async () => {}, repair: async () => { repairs++; return '{"blocks":[]}'; } }), /INVALID_BUSINESS_PLAN/);
  assert.equal(repairs, 1);
});

test('a malformed repair preserves only the earlier verified partial answer with its explicit warning', async () => {
  const mixed = JSON.stringify({ blocks: [{ kind: 'facts', entries: [{ label: '公司', sourceId: source.sourceId, path: '/record/company' }] }, { kind: 'text', text: 'We guarantee delivery tomorrow.' }] });
  const result = await checkedBusinessAnswer({ rawPlan: mixed, evidence: [source], queries: [query], verifier,
    revalidate: async () => {}, repair: async () => '{"blocks":[],"sendEmail":true}' });
  assert.match(result, /Fictional Evidence Company/); assert.match(result, /部分内容未通过核对/);
  assert.doesNotMatch(result, /guarantee|tomorrow|已核对 CRM 资料|sendEmail/);
});

test('the checker format names only current evidence and blocks without mutating the next request', () => {
  const first = businessAnswerVerdictFor([source], [{ id: 's0' }]);
  const next = businessAnswerVerdictFor([{ sourceId: 'other-current-source' }], [{ id: 's9' }]);
  const ids = (value: typeof first) => value.schema.properties.checks.items.properties.sourceIds.items as { type: string; enum?: string[] };
  assert.deepEqual(ids(first).enum, ['crm-record:1']); assert.deepEqual(ids(next).enum, ['other-current-source']);
});
