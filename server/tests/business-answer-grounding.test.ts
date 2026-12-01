import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyBusinessAnswer } from '../src/services/agent/business-answer-grounding';
import type { SemanticVerifier } from '../src/services/agent/fact-verifier';
import { businessAnswerChecks, businessQueryEvidence } from '../src/services/agent/business-answer-verdict';

const source = { sourceId: 'crm-record:1', text: '{"company":"Fictional Orchard","quantity":null}' };
function verifier(checks: Awaited<ReturnType<SemanticVerifier['check']>>): SemanticVerifier { return { model: 'isolated-test', check: async () => checks }; }

test('verification failures expose only fixed diagnostic codes, never provider exception contents', async () => {
  for (const [code, expected] of [['RATE_LIMITED', 'BUSINESS_CHECK_QUOTA_EXHAUSTED'], ['OPENAI_TIMEOUT', 'BUSINESS_CHECK_TIMEOUT'], ['CONFLICT', 'BUSINESS_CHECK_SOURCE_CHANGED'], ['UNKNOWN_PRIVATE_PROVIDER_CODE', 'BUSINESS_CHECK_FAILED']]) {
    const result = await verifyBusinessAnswer('公司为Fictional Orchard。', [source], { model: 'isolated-test', check: async () => { throw Object.assign(Error('SYNTHETIC_PRIVATE_EXCEPTION_BODY'), { code }); } });
    assert.equal(result.complete, false); assert.equal(result.repairable, false); assert.equal(result.failureCode, expected);
    assert.doesNotMatch(JSON.stringify(result), /SYNTHETIC_PRIVATE_EXCEPTION_BODY|UNKNOWN_PRIVATE_PROVIDER_CODE/);
  }
});

test('size, missing checker and invalid source failures remain distinguishable without echoing input', async () => {
  assert.equal((await verifyBusinessAnswer('资料', [source])).failureCode, 'BUSINESS_CHECKER_UNAVAILABLE');
  assert.equal((await verifyBusinessAnswer('资料', [{ sourceId: source.sourceId, text: 'x'.repeat(33000) }], verifier([]))).failureCode, 'BUSINESS_EVIDENCE_LIMIT');
  assert.equal((await verifyBusinessAnswer('资料', [source, source], verifier([]))).failureCode, 'BUSINESS_EVIDENCE_INVALID');
});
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
  // A single Markdown paragraph is one assertion block. Extra verdict IDs do
  // not prove its second line, so none of this mixed paragraph is rescued.
  assert.equal(result.complete, false); assert.equal(result.supported, 0); assert.doesNotMatch(result.text, /Fictional Orchard|5000/);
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
  assert.equal(result.complete, false); assert.equal(result.supported, 0); assert.doesNotMatch(result.text, /Fictional Orchard|5000|guarantee|tomorrow/);
});

test('a bad independent paragraph is omitted while a separately verified fact is preserved', async () => {
  const result = await verifyBusinessAnswer('公司为 Fictional Orchard。\n\n订单已经确认 5000 件。', [source], verifier([
    { id: 's0', status: 'supported', reason: 'Company in record', quotes: [quote] },
    { id: 's1', status: 'unsupported', reason: 'No confirmed order', quotes: [] },
  ]));
  assert.equal(result.complete, false); assert.equal(result.supported, 1);
  assert.match(result.text, /Fictional Orchard/); assert.doesNotMatch(result.text, /5000/);
});

test('non_claim cannot bypass an independent paragraph with an unapproved commitment', async () => {
  const result = await verifyBusinessAnswer('公司为 Fictional Orchard。\n\nWe guarantee delivery of 5000 units tomorrow.', [source], verifier([
    { id: 's0', status: 'supported', reason: 'Company in record', quotes: [quote] },
    { id: 's1', status: 'non_claim', reason: 'Incorrect model verdict', quotes: [] },
  ]));
  assert.equal(result.complete, false); assert.equal(result.supported, 1);
  assert.match(result.text, /Fictional Orchard/); assert.doesNotMatch(result.text, /5000|guarantee|tomorrow/);
});

test('a verified table keeps its header, delimiter and rows as a single complete unit', async () => {
  const table = '| 公司 | 数量 |\n| --- | --- |\n| Fictional Orchard | 未填写 |';
  const input = '**客户资料**\n\n' + table;
  let received = '';
  const result = await verifyBusinessAnswer(input, [source], { model: 'isolated-test', check: async request => {
    assert.equal(request.segments.length, 1); received = request.segments[0]!.text;
    return [{ id: 's0', status: 'supported', reason: 'Company and null quantity in snapshot', quotes: [{ ...quote, quote: source.text, start: 0, end: source.text.length }] }];
  } });
  assert.equal(received, input); assert.equal(result.complete, true);
  assert.ok(result.text.startsWith(input)); assert.equal(result.text.split('**客户资料**').length, 2);
  assert.match(result.text, /\| --- \| --- \|/); assert.doesNotMatch(result.text, /部分内容/);
});

test('one unsupported table row rejects the whole table rather than leaving orphan cells', async () => {
  const body = '公司为 Fictional Orchard。\n\n| 公司 | 订单 |\n| --- | --- |\n| Fictional Orchard | 未填写 |\n| Other buyer | 已确认5000件 |';
  const result = await verifyBusinessAnswer(body, [source], { model: 'isolated-test', check: async request => request.segments.map(part => ({ id: part.id,
    status: part.text.includes('5000') ? 'unsupported' as const : 'supported' as const,
    reason: 'No confirmed order in source', quotes: part.text.includes('5000') ? [] : [quote],
  })) });
  assert.equal(result.complete, false); assert.equal(result.supported, 1);
  assert.match(result.text, /Fictional Orchard/); assert.doesNotMatch(result.text, /5000|Other buyer|\|/);
});

test('every item is checked together with its headings, including a claim disguised as a heading', async () => {
  const body = '## We guarantee delivery tomorrow\n\n- 公司为 Fictional Orchard。\n- 数量未填写。';
  const result = await verifyBusinessAnswer(body, [source], { model: 'isolated-test', check: async request => {
    assert.equal(request.segments.length, 2);
    assert(request.segments.every(part => part.text.startsWith('## We guarantee delivery tomorrow')));
    return request.segments.map(part => ({ id: part.id, status: 'non_claim' as const, quotes: [], reason: 'Deliberately wrong model classification' }));
  } });
  assert.equal(result.supported, 0); assert.doesNotMatch(result.text, /guarantee|tomorrow|Fictional Orchard/);
});

test('introductory scope is checked with each section and rendered once without flattening lists', async () => {
  const intro = '以下仅为当前可见的客户资料。';
  const body = intro + '\n\n**基本资料**\n\n- 公司为 Fictional Orchard。\n- 数量未填写。\n\n**采购资料**\n\n仍需向客户确认数量。';
  const result = await verifyBusinessAnswer(body, [source], { model: 'isolated-test', check: async request => {
    assert(request.segments.every(part => part.text.startsWith(intro)));
    return request.segments.map(part => ({ id: part.id, status: 'supported' as const, quotes: [quote], reason: 'Controlled synthetic verdict' }));
  } });
  assert.equal(result.complete, true); assert.equal(result.text.split(intro).length, 2);
  assert.equal(result.text.split('**基本资料**').length, 2); assert.match(result.text, /\n\n\*\*采购资料\*\*\n\n/);
});

test('nested item conditions and fenced text are never split into separately rescued assertions', async () => {
  const body = '1. 公司为 Fictional Orchard。\n   - 仅当客户确认后才能核价。\n\n```text\n## not a heading\nWe guarantee delivery tomorrow.\n```';
  const result = await verifyBusinessAnswer(body, [source], { model: 'isolated-test', check: async request => {
    assert.equal(request.segments.length, 2); assert.match(request.segments[0]!.text, /仅当客户确认/);
    assert.match(request.segments[1]!.text, /```text[\s\S]*guarantee/);
    return request.segments.map(part => ({ id: part.id, status: 'unsupported' as const, quotes: [], reason: 'Unsupported test block' }));
  } });
  assert.equal(result.supported, 0); assert.doesNotMatch(result.text, /guarantee|Fictional Orchard/);
});

test('standalone headings and out-of-range verdict ids are not silently marked complete', async () => {
  const heading = await verifyBusinessAnswer('## Order is confirmed', [source], verifier([{ id: 's0', status: 'unsupported', quotes: [], reason: 'No order' }]));
  assert.equal(heading.complete, false); assert.doesNotMatch(heading.text, /Order is confirmed/);
  const extra = await verifyBusinessAnswer('公司为 Fictional Orchard。', [source], verifier([
    { id: 's0', status: 'supported', quotes: [quote], reason: 'Record fact' },
    { id: 'not-a-supplied-block', status: 'non_claim', quotes: [], reason: 'Unexpected' },
  ]));
  assert.equal(extra.supported, 0);
});

test('a lead-in and scope label qualify each following list item instead of becoming rejected orphan headings', async () => {
  const body = '本次仅查到以下资料：\n\n- 公司为 Fictional Orchard。\n- 数量未填写。';
  const result = await verifyBusinessAnswer(body, [source], { model: 'isolated-test', check: async request => {
    assert.equal(request.segments.length, 2); assert(request.segments.every(part => part.text.startsWith('本次仅查到以下资料：')));
    return request.segments.map(part => ({ id: part.id, status: 'supported' as const, reason: 'Controlled facts and scope', quotes: [quote] }));
  } });
  assert.equal(result.complete, true); assert.equal(result.text.split('本次仅查到以下资料：').length, 2);
});

test('existing evidence ids reconstruct exact Unicode originals without model quotes or offset arithmetic', () => {
  const text = '客户 🧵 “O\'Brien” 的草稿：数量 73，EUR 4.61。';
  const evidence = [{ sourceId: 'crm-record:4:1', text }];
  const checks = businessAnswerChecks({ checks: [{ id: 's0', status: 'supported', sourceIds: ['crm-record:4:1'], reason: 'Named record' }] }, evidence);
  assert.equal(checks[0]!.quotes[0]!.quote, text);
  assert.equal(checks[0]!.quotes[0]!.start, 0); assert.equal(checks[0]!.quotes[0]!.end, Array.from(text).length);
  assert.equal(Array.from(text).slice(checks[0]!.quotes[0]!.start, checks[0]!.quotes[0]!.end).join(''), text);
});

test('invented, repeated, cross-snapshot or malformed evidence references fail closed', () => {
  for (const sourceIds of [['another-project:1'], ['crm-record:1', 'crm-record:1']]) {
    assert.throws(() => businessAnswerChecks({ checks: [{ id: 's0', status: 'supported', sourceIds, reason: 'Invalid reference' }] }, [source]));
  }
  assert.throws(() => businessAnswerChecks({ checks: [{ id: 's0', status: 'supported', sourceIds: ['crm-record:1'], reason: '', quote: 'Invented' }] }, [source]));
  assert.throws(() => businessAnswerChecks({ checks: [{ id: 's0', status: 'supported', sourceIds: ['crm-record:1'], reason: '' }] }, [source, source]));
});

test('selected references cannot relabel a promise as non_claim to bypass the original guard', async () => {
  const result = await verifyBusinessAnswer('We guarantee delivery tomorrow.', [source], { model: 'isolated-test', check: async () => businessAnswerChecks({
    checks: [{ id: 's0', status: 'non_claim', sourceIds: [], reason: 'Deliberately false classification' }],
  }, [source]) });
  assert.equal(result.supported, 0); assert.doesNotMatch(result.text, /guarantee|tomorrow/);
});

test('query limits, separate records and current-request side effects have distinct immutable evidence', () => {
  const data = { customer: { id: 'synthetic-only', name: 'Fictional Buyer', company: 'Fictional Orchard' }, items: [{ quotationNo: 'ISOLATED-A', currency: 'EUR', status: 'draft' }, { quotationNo: 'ISOLATED-B', currency: 'USD', status: 'draft' }] };
  const queries = [{ name: 'get_customer_quotations', arguments: { customerId: 'synthetic-only', limit: 2 }, sourceId: 'crm-record:7', snapshot: JSON.stringify(data) }];
  const evidence = businessQueryEvidence(queries);
  assert.deepEqual(JSON.parse(evidence.find(row => row.sourceId === 'crm-query:7')!.text), { tool: 'get_customer_quotations', arguments: { customerId: 'synthetic-only', limit: 2 },
    businessObject: 'quotation', fieldMeanings: { identifier: 'quotationNo', label: { zh: '报价单号', en: 'Quotation number' },
      description: 'A saved supplier quotation; its approval and validity still govern external use.' },
    coverage: { records: 'returned_snapshot_only', omittedFields: 'not_returned', nullFields: 'explicit_null_in_snapshot', relatedRecords: 'require_separate_query', completeCustomerHistory: false }, returnedRecords: 2 });
  const first = JSON.parse(evidence.find(row => row.sourceId === 'crm-record:7:1')!.text);
  assert.equal(first.queryId, 'crm-query:7'); assert.equal(first.record.quotationNo, 'ISOLATED-A'); assert.equal(first.record.currency, 'EUR');
  assert.doesNotMatch(evidence.find(row => row.sourceId === 'crm-record:7:1')!.text, /ISOLATED-B/);
  assert.deepEqual(JSON.parse(evidence.find(row => row.sourceId === 'crm-context:7')!.text), { queryId: 'crm-query:7', customer: data.customer });
  const operation = JSON.parse(evidence.find(row => row.sourceId === 'crm-operation:read-only')!.text);
  assert.equal(operation.scope, 'this answer request only'); assert.equal(operation.sentOutboundMessages, false);
  assert.equal(queries[0]!.snapshot, JSON.stringify(data), 'revalidation keeps the original returned data, not reconstructed evidence');
});

test('current-customer and quotation reads expose the same minimal identity context without private notes', () => {
  const profile = { id: 'fictional-buyer', name: 'Fictional Contact', company: 'Fictional Company', notes: 'INTERNAL_NOTE_NOT_CONTEXT', industry: 'Fictional retail' };
  const evidence = businessQueryEvidence([{ name: 'get_current_customer', arguments: { customerId: profile.id }, sourceId: 'crm-record:3', snapshot: JSON.stringify(profile) }]);
  const context = evidence.find(source => source.sourceId === 'crm-context:3')!;
  assert.deepEqual(JSON.parse(context.text), { queryId: 'crm-query:3', customer: { id: profile.id, name: profile.name, company: profile.company } });
  assert.doesNotMatch(context.text, /INTERNAL_NOTE_NOT_CONTEXT|Fictional retail/);
  assert.equal(JSON.parse(evidence.find(source => source.sourceId === 'crm-record:3')!.text).record.industry, profile.industry);
});
