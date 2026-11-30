import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyBusinessAnswer } from '../src/services/agent/business-answer-grounding';
import type { SemanticVerifier } from '../src/services/agent/fact-verifier';

const source = { sourceId: 'crm-record:1', text: '{"company":"Fictional Orchard","quantity":null}' };
function verifier(checks: Awaited<ReturnType<SemanticVerifier['check']>>): SemanticVerifier { return { model: 'isolated-test', check: async () => checks }; }
const quote = { sourceId: source.sourceId, quote: 'Fictional Orchard', start: 12, end: 29 };

test('authorized CRM records support internal answers without published product knowledge or email fallback', async () => {
  const result = await verifyBusinessAnswer('公司为 Fictional Orchard。', [source], verifier([{ id: 's0', status: 'supported', reason: 'Company in record', quotes: [quote] }]));
  assert.equal(result.complete, true);
  assert.match(result.text, /Fictional Orchard/);
  assert.doesNotMatch(result.text, /Hello|Thank you|specifications/);
});

test('missing or foreign evidence and invalid quote boundaries cannot approve a record answer', async () => {
  for (const bad of [{ ...quote, sourceId: 'other-project:1' }, { ...quote, start: -1 }, { ...quote, end: 30 }, { ...quote, quote: 'Different company' }]) {
    const result = await verifyBusinessAnswer('公司为 Fictional Orchard。', [source], verifier([{ id: 's0', status: 'supported', reason: 'Invalid citation', quotes: [bad] }]));
    assert.equal(result.supported, 0);
    assert.doesNotMatch(result.text, /Fictional Orchard/);
  }
});

test('unverified assertions and duplicate or omitted verdicts are not included with a valid answer', async () => {
  const result = await verifyBusinessAnswer('公司为 Fictional Orchard。\n订单已经确认 5000 件。', [source], verifier([
    { id: 's0', status: 'supported', reason: 'Record fact', quotes: [quote] },
    { id: 's1', status: 'unsupported', reason: 'Quantity is unknown', quotes: [] },
  ]));
  assert.equal(result.complete, false); assert.match(result.text, /Fictional Orchard/); assert.doesNotMatch(result.text, /5000/);
  const duplicate = await verifyBusinessAnswer('公司为 Fictional Orchard。', [source], verifier([
    { id: 's0', status: 'supported', reason: '', quotes: [quote] }, { id: 's0', status: 'supported', reason: '', quotes: [quote] },
  ]));
  assert.equal(duplicate.supported, 0);
});

test('unavailable verification and oversized or duplicated sources fail explicitly without returning the original', async () => {
  const raw = 'PRIVATE_UNVERIFIED_ANSWER';
  for (const evidence of [[], [source], [source, source], [{ sourceId: 'crm-record:1', text: 'x'.repeat(32001) }]]) {
    const result = await verifyBusinessAnswer(raw, evidence);
    assert.equal(result.complete, false); assert.doesNotMatch(result.text, /PRIVATE_UNVERIFIED_ANSWER|Hello|Thank you/);
  }
  const failed = await verifyBusinessAnswer(raw, [source], { model: 'isolated-test', check: async () => { throw Error('synthetic unavailable'); } });
  assert.equal(failed.complete, false); assert.doesNotMatch(failed.text, /PRIVATE_UNVERIFIED_ANSWER/);
});

test('a model cannot relabel a commercial promise as non_claim to bypass evidence', async () => {
  const result = await verifyBusinessAnswer('公司为 Fictional Orchard。\nWe guarantee delivery of 5000 units tomorrow.', [source], verifier([
    { id: 's0', status: 'supported', reason: 'Record fact', quotes: [quote] },
    { id: 's1', status: 'non_claim', reason: 'Incorrect model verdict', quotes: [] },
  ]));
  assert.equal(result.complete, false); assert.match(result.text, /Fictional Orchard/); assert.doesNotMatch(result.text, /5000|guarantee|tomorrow/);
});
