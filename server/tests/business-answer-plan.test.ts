import test from 'node:test';
import assert from 'node:assert/strict';
import Ajv from 'ajv';
import { businessAnswerPlanFor, renderBusinessAnswerPlan } from '../src/services/agent/business-answer-plan';
import { businessQueryEvidence } from '../src/services/agent/business-answer-verdict';

const customer = { sourceId: 'crm-record:1', text: JSON.stringify({ record: { id: 'fictional-customer', name: 'Different contact name', company: 'Fictional & Co.', quantity: null, zero: 0, enabled: false } }) };
const quotation = (id: string, currency: string, unitPrice: number) => ({ sourceId: id, text: JSON.stringify({ record: { quotationNo: id + '-quotation', currency, status: 'draft', items: [{ quantity: 73, unitPrice }] } }) });
const fact = (label: string, path: string, sourceId = customer.sourceId) => ({ label, path, sourceId });
const facts = (entries: ReturnType<typeof fact>[]) => ({ kind: 'facts', entries, columns: [], sourceIds: [], text: '' });
const prose = (text: string) => ({ kind: 'text', entries: [], columns: [], sourceIds: [], text });

test('registered business objects own their identifiers and saved status, regardless of model labels or number prefixes', () => {
  const queries = [{ name: 'get_customer_rfq', arguments: {}, sourceId: 'crm-record:rfq', snapshot: JSON.stringify({
    id: 'saved-request', rfqNo: 'QT-FICTIONAL-17', status: 'ready_for_costing', quotationId: 'linked-quotation',
    lines: [{ product: 'Fictional sleeve', qty: '317/634' }],
  }) }, { name: 'get_current_quotation', arguments: {}, sourceId: 'crm-record:quote', snapshot: JSON.stringify({
    id: 'linked-quotation', quotationNo: 'RFQ-FICTIONAL-29', status: 'draft', items: [],
  }) }];
  const evidence = businessQueryEvidence(queries);
  const request = JSON.parse(evidence.find(source => source.sourceId === 'crm-record:rfq')!.text);
  assert.equal(request.record.status, 'ready_for_costing');
  const query = JSON.parse(evidence.find(source => source.sourceId === 'crm-query:rfq')!.text);
  assert.equal(query.fieldMeanings.savedStatuses.ready_for_costing.zh, '待核价');
  assert(!('fieldMeanings' in request));
  assert.equal(request.businessObject, 'purchase_request');
  const body = renderBusinessAnswerPlan({ blocks: [facts([
    fact('报价单号', '/record/rfqNo', 'crm-record:rfq'), fact('订单状态', '/record/status', 'crm-record:rfq'),
    fact('采购需求编号', '/record/quotationNo', 'crm-record:quote'),
    fact('数量', '/record/qty', 'crm-record:rfq:line:1'),
  ])] }, evidence);
  assert.match(body, /采购需求编号：QT-FICTIONAL-17/);
  assert.match(body, /采购需求状态：待核价/);
  assert.match(body, /报价单号：RFQ-FICTIONAL-29/);
  assert.match(body, /数量：317\/634/);
  assert.doesNotMatch(body, /ready_for_costing|订单状态|报价单号：QT-/);
});

test('field presentation preserves English, table meaning, missing values and unknown saved statuses', () => {
  const evidence = businessQueryEvidence([{ name: 'get_customer_rfqs', arguments: {}, sourceId: 'crm-record:list', snapshot: JSON.stringify({
    items: [{ rfqNo: 'FICTIONAL-A', status: 'costing_done' }, { rfqNo: 'FICTIONAL-B', status: 'future_unknown_status' }],
  }) }]);
  const body = renderBusinessAnswerPlan({ blocks: [{ kind: 'table', columns: [
    { label: 'Quotation number', path: '/record/rfqNo' }, { label: 'Status', path: '/record/status' },
  ], sourceIds: ['crm-record:list:1', 'crm-record:list:2'] }] }, evidence);
  assert.match(body, /\| RFQ number \| RFQ status \|/);
  assert.match(body, /FICTIONAL-A \| Costed/);
  assert(body.includes(String.raw`FICTIONAL-B | future\_unknown\_status`));
  const missing = renderBusinessAnswerPlan({ blocks: [facts([fact('包装', '/record/packaging', 'crm-record:list:1')])] }, evidence);
  assert.match(missing, /本次查询未返回该字段/);
});

test('a mixed business-object table cannot use one misleading identity heading for different objects', () => {
  const evidence = businessQueryEvidence([
    { name: 'get_customer_rfq', arguments: {}, sourceId: 'crm-record:r', snapshot: '{"rfqNo":"Fictional request"}' },
    { name: 'get_current_quotation', arguments: {}, sourceId: 'crm-record:q', snapshot: '{"quotationNo":"Fictional quotation"}' },
  ]);
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [{ kind: 'table', columns: [{ label: '报价单号', path: '/record/rfqNo' }],
    sourceIds: ['crm-record:r', 'crm-record:q'] }] }, evidence), /AMBIGUOUS_BUSINESS_COLUMN/);
});

test('the server supplies exact record values, preserving distinct company/contact, zero, false and missing data', () => {
  const body = renderBusinessAnswerPlan({ blocks: [facts([fact('公司', '/record/company'), fact('联系人', '/record/name'), fact('数量', '/record/quantity'), fact('零值', '/record/zero'), fact('启用', '/record/enabled')])] }, [customer]);
  assert.match(body, /公司：Fictional & Co\./); assert.match(body, /联系人：Different contact name/);
  assert.match(body, /数量：当前返回记录为空值/); assert.match(body, /零值：0/); assert.match(body, /启用：否/);
});

test('table row currency and price come from the same selected record without model arithmetic', () => {
  const a = quotation('crm-record:2:1', 'EUR', 4.61), b = quotation('crm-record:2:2', 'USD', 7.83);
  const body = renderBusinessAnswerPlan({ blocks: [{ kind: 'table', entries: [], columns: [
    { label: '编号', path: '/record/quotationNo' }, { label: '币种', path: '/record/currency' }, { label: '单价', path: '/record/items/0/unitPrice' }, { label: '状态', path: '/record/status' },
  ], sourceIds: [a.sourceId, b.sourceId], text: '' }] }, [a, b]);
  assert.match(body, /crm-record:2:1-quotation \| EUR \| 4\.61 \| 草稿（draft）/);
  assert.match(body, /crm-record:2:2-quotation \| USD \| 7\.83 \| 草稿（draft）/);
  assert.match(body, /\| --- \| --- \| --- \| --- \|/);
});

test('a model cannot add its own factual value, extra action, duplicate row or foreign source', () => {
  const invented = { ...fact('公司', '/record/company'), value: 'Invented company' };
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [facts([invented])] }, [customer]));
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [facts([fact('公司', '/record/company')])], sendEmail: true }, [customer]));
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [facts([fact('公司', '/record/company', 'other-project:1')])] }, [customer]));
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [{ kind: 'table', entries: [], columns: [{ label: '公司', path: '/record/company' }], sourceIds: [customer.sourceId, customer.sourceId], text: '' }] }, [customer]));
});

test('a compatible provider may omit unused empty containers, but cannot omit required reference content', () => {
  const body = renderBusinessAnswerPlan({ blocks: [{ kind: 'facts', entries: [fact('公司', '/record/company')] }] }, [customer]);
  assert.match(body, /Fictional & Co\./);
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [{ kind: 'facts' }] }, [customer]));
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [{ kind: 'facts', entries: [{ label: '公司', sourceId: customer.sourceId }] }] }, [customer]));
});

test('lookup cannot traverse prototypes, dump objects, or interpret invalid pointers', () => {
  for (const path of ['/__proto__/secret', '/record/constructor/name', 'record/company', '/record~9company', '/record']) {
    assert.throws(() => renderBusinessAnswerPlan({ blocks: [facts([fact('字段', path)])] }, [customer]));
  }
});

test('an absent field is scoped to returned data and is never rendered as zero or no customer need', () => {
  const body = renderBusinessAnswerPlan({ blocks: [facts([fact('采购预算', '/record/budget')])] }, [customer]);
  assert.equal(body, '- 采购预算：本次查询未返回该字段');
  assert.doesNotMatch(body, /无需|没有需求|：0/);
});

test('absent, explicit null, blank, zero, false and empty list remain different in factual tables', () => {
  const values = [{}, { value: null }, { value: '' }, { value: 0 }, { value: false }, { value: [] }];
  const evidence = values.map((record, index) => ({ sourceId: 'crm-record:state:' + index, text: JSON.stringify({ record }) }));
  const answer = renderBusinessAnswerPlan({ blocks: [{ kind: 'table', entries: [], columns: [{ label: '本次字段', path: '/record/value' }], sourceIds: evidence.map(e => e.sourceId), text: '' }] }, evidence);
  for (const text of ['本次查询未返回该字段', '当前返回记录为空值', '当前返回记录为空白', '| 0 |', '| 否 |', '\\[\\]']) assert.ok(answer.includes(text), text);
  assert.doesNotMatch(answer, /数据库未填写|没有需求|全部历史/);
});

test('flat lists retain exact values and empty, absent and null remain distinct', () => {
  const lists = { sourceId: 'crm-record:17', text: JSON.stringify({ record: {
    labels: ['Packaging', '[not a link](https://example.invalid)\n# Injected | row'],
    dimensions: [20, 0, 25.5], mixed: [false, null, '0'], empty: [], unknown: null,
  } }) };
  const body = renderBusinessAnswerPlan({ blocks: [facts([
    fact('标签', '/record/labels', lists.sourceId), fact('尺寸', '/record/dimensions', lists.sourceId),
    fact('混合值', '/record/mixed', lists.sourceId), fact('空列表', '/record/empty', lists.sourceId),
    fact('未知值', '/record/unknown', lists.sourceId), fact('未填值', '/record/notProvided', lists.sourceId),
  ])] }, [lists]);
  assert.match(body, /尺寸：\\\[20,0,25\.5\\\]/);
  assert.match(body, /混合值：\\\[false,null,"0"\\\]/);
  assert.match(body, /空列表：\\\[\\\]/);
  assert.match(body, /未知值：当前返回记录为空值/);
  assert.match(body, /未填值：本次查询未返回该字段/);
  assert.doesNotMatch(body, /\n#|\]\(https|没有需求/);
});

test('list display cannot dump records, nested structures or exceed the existing field budget', () => {
  for (const value of [[{ supplierCost: 17 }], [['nested']], Array(33).fill('value'), ['x'.repeat(3001)]]) {
    const row = { sourceId: 'crm-record:19', text: JSON.stringify({ record: { value } }) };
    assert.throws(() => renderBusinessAnswerPlan({ blocks: [facts([fact('字段', '/record/value', row.sourceId)])] }, [row]), error => {
      assert.ok(error instanceof Error);
      assert.ok(['NON_SCALAR_BUSINESS_VALUE', 'BUSINESS_VALUE_LIMIT'].includes(error.message));
      return true;
    });
  }
});

test('an incorrect JSON root cannot disguise existing data as a missing business field', () => {
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [facts([fact('公司', '/company')])] }, [customer]), /INVALID_BUSINESS_POINTER_ROOT/);
  const format = businessAnswerPlanFor([customer]);
  const properties = format.schema.properties.blocks.items.properties;
  const pattern = (properties.columns.items.properties.path as { pattern?: string }).pattern!;
  assert.ok(new RegExp(pattern).test('/record/company'));
  assert.ok(new RegExp(pattern).test('/record/budget'));
  assert.equal(new RegExp(pattern).test('/company'), false);
  assert.deepEqual((properties.entries.items.properties.sourceId as { enum?: string[] }).enum, [customer.sourceId]);
  const next = businessAnswerPlanFor([{ sourceId: 'crm-context:9', text: '{"customer":{"name":"Fictional"}}' }]);
  assert.notDeepEqual(next, format);
});

test('the actual generated model schema accepts valid facts and tables while keeping labels, source ids and paths independent', () => {
  const operation = { sourceId: 'crm-operation:read-only', text: '{"sentOutboundMessages":false}' };
  const schema = businessAnswerPlanFor([customer, operation]).schema;
  const validate = new Ajv().compile(schema);
  const valid = { blocks: [facts([fact('客户名称', '/record/company')]),
    { kind: 'table', entries: [], columns: [{ label: '公司', path: '/record/company' }], sourceIds: [customer.sourceId], text: '' },
    { ...prose('本次没有发送消息。'), sourceIds: [operation.sourceId] },
  ] };
  assert.equal(validate(valid), true, JSON.stringify(validate.errors));
  const foreign = structuredClone(valid); foreign.blocks[0]!.entries[0]!.sourceId = 'other-project:1';
  assert.equal(validate(foreign), false);
  const wrongRoot = structuredClone(valid); wrongRoot.blocks[0]!.entries[0]!.path = '/company';
  assert.equal(validate(wrongRoot), false);
  const next = businessAnswerPlanFor([{ sourceId: 'crm-context:9', text: '{"customer":{"name":"Synthetic"}}' }]);
  assert.equal(new Ajv().compile(next.schema)(valid), false);
  assert.equal(validate(valid), true);
});

test('a partial operation catalogue exposes exact separate candidates and preserves scope without choosing one', () => {
  const record = { customer: { id: 'synthetic-customer', name: 'Synthetic' }, references: [
    { sourceId: 'synthetic-rfq-a', sourceKind: 'rfq', title: 'SYNTHETIC-A · Linen pouch', updatedAt: '2026-12-01T01:00:00.000Z' },
    { sourceId: 'synthetic-rfq-b', sourceKind: 'rfq', title: 'SYNTHETIC-B · Cotton cover', updatedAt: '2026-12-01T01:00:00.000Z' },
  ], hasMore: true, scope: { selectedSourcesOnly: true, proposalsCreated: 0, businessRecordsWritten: 0 } };
  const evidence = businessQueryEvidence([{ name: 'get_customer_operation_sources', arguments: { customerId: 'synthetic-customer' }, sourceId: 'crm-record:3', snapshot: JSON.stringify(record) }]);
  const candidates = evidence.filter(e => e.sourceId.includes(':reference:'));
  assert.equal(candidates.length, 2);
  assert.deepEqual(candidates.map(e => JSON.parse(e.text).record), record.references);
  const parent = JSON.parse(evidence.find(e => e.sourceId === 'crm-record:3')!.text).record;
  assert.equal(parent.hasMore, true); assert.deepEqual(parent.scope, record.scope); assert.equal(parent.references, undefined);
  const answer = { blocks: [{ kind: 'table', entries: [], columns: [{ label: '采购需求', path: '/record/title' }, { label: '更新于', path: '/record/updatedAt' }], sourceIds: candidates.map(e => e.sourceId), text: '' }] };
  assert.equal(new Ajv().compile(businessAnswerPlanFor(evidence).schema)(answer), true);
  const rendered = renderBusinessAnswerPlan(answer, evidence);
  assert.match(rendered, /SYNTHETIC-A/); assert.match(rendered, /SYNTHETIC-B/);
  assert.doesNotMatch(rendered, /已批准|已创建|全部历史/);
});

test('business values cannot turn into Markdown links, HTML, injected rows or new headings', () => {
  const source = { sourceId: 'crm-record:4', text: JSON.stringify({ record: { company: '[Fake](https://example.invalid)\n# Header | injected' } }) };
  const body = renderBusinessAnswerPlan({ blocks: [facts([fact('公司', '/record/company', source.sourceId)])] }, [source]);
  assert.doesNotMatch(body, /\n#|\]\(https/); assert.match(body, /\\\[Fake/); assert.match(body, /\\\| injected/);
});

test('a timeline answer retains its real last-contact value separately from limited event rows', () => {
  const lastContactAt = '2026-11-27T12:34:56.789Z';
  const snapshot = JSON.stringify({ items: [{ id: 'event-only', type: 'created', at: '2025-01-02T00:00:00.000Z' }], lastContactAt });
  const queries = [{ name: 'get_customer_timeline', arguments: { customerId: 'synthetic-only', limit: 1 }, sourceId: 'crm-record:timeline', snapshot }];
  const evidence = businessQueryEvidence(queries);
  const metadata = evidence.find(source => source.sourceId === 'crm-record:timeline');
  assert(metadata, 'lastContactAt is returned by the tool and must remain available to the answer');
  assert.deepEqual(JSON.parse(metadata.text), { queryId: 'crm-query:timeline', recordScope: 'returned_query_metadata', record: { lastContactAt } });
  const rendered = renderBusinessAnswerPlan({ blocks: [facts([fact('最近联系时间', '/record/lastContactAt', metadata.sourceId)])] }, evidence, queries);
  assert(rendered.includes(lastContactAt)); assert(!rendered.includes('2025-01-02')); assert(!rendered.includes('未返回'));
  assert.equal(queries[0].snapshot, snapshot, 'authority revalidation must retain the untouched original snapshot');
});

test('empty result metadata retains explicit null and bounded scope rather than inventing an exhaustive history', () => {
  const data = { items: [], lastContactAt: null, hasMore: false, selectedCount: 0, completeHistory: false };
  const evidence = businessQueryEvidence([{ name: 'get_customer_timeline', arguments: { customerId: 'synthetic-only', limit: 2 }, sourceId: 'crm-record:empty', snapshot: JSON.stringify(data) }]);
  const metadata = evidence.find(source => source.sourceId === 'crm-record:empty'); assert(metadata);
  assert.deepEqual(JSON.parse(metadata.text).record, { lastContactAt: null, hasMore: false, selectedCount: 0, completeHistory: false });
  const rendered = renderBusinessAnswerPlan({ blocks: [facts([fact('最近联系时间', '/record/lastContactAt', metadata.sourceId)])] }, evidence);
  assert(rendered.includes('当前返回记录为空值')); assert(!rendered.includes('未返回该字段'));
  const query = JSON.parse(evidence.find(source => source.sourceId === 'crm-query:empty')!.text);
  assert.equal(query.returnedRecords, 0); assert.equal(query.coverage.completeCustomerHistory, false);
});

test('only an already authorized matching customer identity can frame an answer', () => {
  const query = { name: 'get_current_customer', arguments: { customerId: 'fictional-customer' }, sourceId: customer.sourceId, snapshot: JSON.stringify(JSON.parse(customer.text).record) };
  const parsed = { blocks: [facts([fact('数量', '/record/quantity')])] };
  const own = renderBusinessAnswerPlan(parsed, [customer], [query], 'fictional-customer');
  assert.ok(own.startsWith('公司：Fictional & Co.\n\n'));
  const different = renderBusinessAnswerPlan(parsed, [customer], [query], 'another-customer');
  assert.equal(different, '- 数量：当前返回记录为空值');
});

test('prose remains separate for entailment, and unrelated state enums do not become customer stages', () => {
  const task = { sourceId: 'crm-record:5', text: JSON.stringify({ record: { status: 'pending', kind: 'payment' } }) };
  const body = renderBusinessAnswerPlan({ blocks: [facts([fact('记录状态', '/record/status', task.sourceId)]), prose('这部分解释仍须通过完整事实核对。')] }, [task]);
  assert.match(body, /记录状态：pending/); assert.doesNotMatch(body, /待开发/);
  assert.match(body, /\n\n这部分解释/);
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [prose('a'), prose('b'), prose('c')] }, [task]));
});

test('several queried customers cannot be silently framed as just the current customer', () => {
  const queries = ['customer-a', 'customer-b'].map(id => ({ name: 'get_customer_quotations', arguments: { customerId: id, limit: 2 }, sourceId: id,
    snapshot: JSON.stringify({ customer: { id, name: id, company: id + ' Company' }, items: [] }) }));
  const body = renderBusinessAnswerPlan({ blocks: [prose('两个客户的记录须分别对照。')] }, [customer], queries, 'customer-a');
  assert.equal(body, '两个客户的记录须分别对照。');
});

test('prose may identify existing evidence but unknown or repeated references still fail', () => {
  const block = { ...prose('这只是待核查的解释。'), sourceIds: [customer.sourceId] };
  const body = renderBusinessAnswerPlan({ blocks: [block] }, [customer]);
  assert.equal(body, '这只是待核查的解释。');
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [{ ...block, sourceIds: ['other-project:1'] }] }, [customer]));
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [{ ...block, sourceIds: [customer.sourceId, customer.sourceId] }] }, [customer]));
});

test('facts can carry valid redundant evidence references without changing selected values', () => {
  const block = { ...facts([fact('公司', '/record/company')]), sourceIds: [customer.sourceId] };
  assert.match(renderBusinessAnswerPlan({ blocks: [block] }, [customer]), /公司：Fictional & Co\./);
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [{ ...block, sourceIds: ['foreign:1'] }] }, [customer]));
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [{ ...block, sourceIds: [customer.sourceId, customer.sourceId] }] }, [customer]));
});

test('an exact schema-root type echo is harmless but unknown keys and action fields remain forbidden', () => {
  const block = facts([fact('公司', '/record/company')]);
  assert.match(renderBusinessAnswerPlan({ blocks: [block], type: 'object' }, [customer]), /Fictional & Co\./);
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [block], type: 'send_email' }, [customer]));
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [block], type: 'object', send: true }, [customer]));
});

test('a nested quotation timeline status uses the original quotation label, not another record enum', () => {
  const source = { sourceId: 'crm-record:8:1', text: JSON.stringify({ record: { type: 'quotation', quotation: { quotationNo: 'ISOLATED-NESTED', status: 'draft' } } }) };
  const body = renderBusinessAnswerPlan({ blocks: [facts([fact('状态', '/record/quotation/status', source.sourceId)])] }, [source]);
  assert.equal(body, '- 状态：草稿（draft）');
});

test('a bound saved quote scopes every block and foreign quote values visibly identify their actual origin', () => {
  const current = { sourceId: 'crm-record:1', text: JSON.stringify({ record: { id: 'quote-a', quotationNo: 'QUOTE-A', sourceScope: { kind: 'saved_quotation' }, currency: 'USD', items: [{ quantity: 7, unitPrice: 4.61 }] } }) };
  const other = { sourceId: 'crm-record:2', text: JSON.stringify({ record: { id: 'quote-b', quotationNo: 'QUOTE-B', currency: 'EUR', items: [{ quantity: 9, unitPrice: 7.83 }] } }) };
  const query = { name: 'get_current_quotation', arguments: { quotationId: 'quote-a' }, sourceId: current.sourceId, snapshot: JSON.stringify(JSON.parse(current.text).record) };
  const body = renderBusinessAnswerPlan({ blocks: [facts([fact('参考单价', '/record/items/0/unitPrice', other.sourceId)]), { kind: 'table', columns: [{ label: '币种', path: '/record/currency' }, { label: '单价', path: '/record/items/0/unitPrice' }], sourceIds: [current.sourceId, other.sourceId] }] }, [current, other], [query], undefined, 'quote-a');
  assert.match(body, /### 当前报价：QUOTE-A（已保存记录）/);
  assert.match(body, /报价 QUOTE-B · 参考单价：7\.83/);
  assert.match(body, /\| 来源报价 \| 币种 \| 单价 \|/);
  assert.match(body, /\| QUOTE-A \| USD \| 4\.61 \|/); assert.match(body, /\| QUOTE-B \| EUR \| 7\.83 \|/);
  assert.throws(() => renderBusinessAnswerPlan({ blocks: [facts([fact('币种', '/record/currency', current.sourceId)])] }, [current], [], undefined, 'quote-a'), /MISSING_CURRENT_QUOTATION/);
});

test('quotation, customer and line-item business fields present clean zh/en labels without raw internal enums', () => {
  const queries = [
    {
      name: 'get_current_customer',
      arguments: { customerId: 'fictional-customer' },
      sourceId: 'crm-record:cust',
      snapshot: JSON.stringify({ id: 'fictional-customer', name: 'Avery', company: 'Fictional Co', status: 'negotiating', priority: 'high' }),
    },
    {
      name: 'get_current_quotation',
      arguments: { quotationId: 'quote-1' },
      sourceId: 'crm-record:quote',
      snapshot: JSON.stringify({
        id: 'quote-1', quotationNo: 'QT-FICTIONAL-1', customerId: 'fictional-customer', sourceScope: { kind: 'saved_quotation' },
        status: 'sent', approvalStatus: 'pending_approval', shippingMethod: 'sea', currency: 'USD', version: 2,
        items: [{ productName: 'Box', pricingStatus: 'pending', quantity: 500, unitPrice: 3.2 }],
      }),
    },
    {
      name: 'get_customer_rfq',
      arguments: { rfqId: 'rfq-1' },
      sourceId: 'crm-record:rfq',
      snapshot: JSON.stringify({
        id: 'rfq-1', rfqNo: 'RFQ-FICTIONAL-1', customerId: 'fictional-customer', status: 'ready_for_costing',
        lines: [{ product: 'Pouch', qty: '500', pricingStatus: 'approved' }],
      }),
    },
  ];
  const evidence = businessQueryEvidence(queries);
  const zhBody = renderBusinessAnswerPlan({
    blocks: [facts([
      fact('状态', '/record/status', 'crm-record:cust'),
      fact('跟进级别', '/record/priority', 'crm-record:cust'),
      fact('状态', '/record/status', 'crm-record:quote'),
      fact('审批', '/record/approvalStatus', 'crm-record:quote'),
      fact('方式', '/record/shippingMethod', 'crm-record:quote'),
      fact('核价', '/record/pricingStatus', 'crm-record:quote:line:1'),
      fact('核价', '/record/pricingStatus', 'crm-record:rfq:line:1'),
    ])],
  }, evidence);
  assert.match(zhBody, /客户阶段：谈判中/);
  assert.match(zhBody, /优先级：高/);
  assert.match(zhBody, /报价状态：已发送/);
  assert.match(zhBody, /审批状态：待主管审批/);
  assert.match(zhBody, /运输方式：海运/);
  assert.match(zhBody, /核价状态：待核价/);
  assert.match(zhBody, /核价状态：已核价/);
  assert.doesNotMatch(zhBody, /pending_approval|negotiating|（sent）|ready_for_costing/);

  const enBody = renderBusinessAnswerPlan({
    blocks: [facts([
      fact('Stage', '/record/status', 'crm-record:cust'),
      fact('Priority', '/record/priority', 'crm-record:cust'),
      fact('Approval', '/record/approvalStatus', 'crm-record:quote'),
      fact('Shipping', '/record/shippingMethod', 'crm-record:quote'),
    ])],
  }, evidence);
  assert.match(enBody, /Customer stage：Negotiating/);
  assert.match(enBody, /Priority：High/);
  assert.match(enBody, /Approval status：Pending approval/);
  assert.match(enBody, /Shipping method：Sea/);
});

test('internal protocol identifiers cannot leak into rendered answer prose or field labels', () => {
  assert.throws(
    () => renderBusinessAnswerPlan({ blocks: [prose('根据 crm-record:1 显示客户公司为 Fictional & Co.')] }, [customer]),
    /INTERNAL_PROTOCOL_TEXT/,
  );
  assert.throws(
    () => renderBusinessAnswerPlan({ blocks: [prose('本次 returned_query_metadata 包含最近联系时间。')] }, [customer]),
    /INTERNAL_PROTOCOL_TEXT/,
  );
  assert.throws(
    () => renderBusinessAnswerPlan({ blocks: [facts([fact('crm-query:1 公司', '/record/company')])] }, [customer]),
    /INTERNAL_PROTOCOL_TEXT/,
  );
  assert.throws(
    () => renderBusinessAnswerPlan({
      blocks: [{ kind: 'table', entries: [], columns: [{ label: 'crm-record:1', path: '/record/company' }], sourceIds: [customer.sourceId], text: '' }],
    }, [customer]),
    /INTERNAL_PROTOCOL_TEXT/,
  );
});
