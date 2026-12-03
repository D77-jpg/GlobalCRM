import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { AuthUser } from '../src/types/express';

let memory: MongoMemoryServer, http: Server, base: string;
let models: typeof import('../src/models');
let tools: typeof import('../src/services/agent/tool-registry');
let service: typeof import('../src/services/agent/agent.service');
let tenant: typeof import('../src/models/tenant-context');
let actor: AuthUser, stranger: AuthUser, otherProject: string, otherOrg: string;
const password = 'synthetic-rfq-read-password';
const origin = 'http://127.0.0.1:5191';
const own = <T>(fn: () => Promise<T>) => tenant.runWithTenant({ organizationId: actor.organizationId! }, fn);

before(async () => {
  process.env.CORS_ORIGIN = origin;
  memory = await MongoMemoryServer.create(); await mongoose.connect(memory.getUri('rfq_agent_read_only'));
  models = await import('../src/models'); tenant = await import('../src/models/tenant-context');
  const org = await (await import('../src/services/organization.service')).ensureDefaultOrganization();
  otherOrg = (await models.Organization.create({ name: 'Synthetic second org', slug: 'rfq-second-org' })).id;
  await tenant.runWithTenant({ organizationId: org.id }, async () => {
    const project = await models.Project.create({ name: 'Synthetic RFQ project', slug: 'rfq-read', code: 'RFR', companyName: 'Fictional Seller', mailProfileKey: 'fixture' });
    otherProject = (await models.Project.create({ name: 'Synthetic other project', slug: 'rfq-other', code: 'RF2', companyName: 'Fictional Other', mailProfileKey: 'fixture' })).id;
    const owner = await models.User.create({ username: 'rfq-read-owner', passwordHash: await models.hashPassword(password), role: 'user', projectIds: [project._id, otherProject] });
    const second = await models.User.create({ username: 'rfq-read-other', passwordHash: 'synthetic-unused', role: 'user', projectIds: [project._id] });
    actor = { id: owner.id, username: owner.username, displayName: 'Synthetic RFQ owner', role: 'user', projectId: project.id, organizationId: org.id };
    stranger = { ...actor, id: second.id, username: second.username, displayName: 'Synthetic RFQ other' };
    await Promise.all([models.Customer.init(), models.CustomerRfq.init(), models.AgentRun.init(), models.AgentAction.init(), models.AgentSession.init(), models.AgentMessage.init(), models.AgentQuotaBucket.init()]);
  });
  tools = await import('../src/services/agent/tool-registry'); service = await import('../src/services/agent/agent.service');
  http = createServer((await import('../src/app')).createApp()); await new Promise<void>(done => http.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(http.address() as import('node:net').AddressInfo).port}/api`;
});
after(async () => { if (http) await new Promise<void>(done => http.close(() => done())); await mongoose.disconnect(); await memory?.stop(); });

async function fixture() {
  const customer = await models.Customer.create({ projectId: actor.projectId, ownerId: actor.id, name: 'Synthetic buyer', company: 'Fictional Birch Packaging' });
  const rfq = await models.CustomerRfq.create({ projectId: actor.projectId, customerId: customer._id, createdBy: actor.id, rfqNo: 'ARF-' + new Types.ObjectId().toHexString(),
    title: 'Fictional mixed sleeve request', status: 'draft', destination: 'Synthetic destination', incoterm: 'FOB', notes: 'Buyer asks for artwork approval first.', lines: [
      { product: 'Cotton sleeve', material: 'cotton', size: '17 x 29 cm', qty: '730/1460', color: 'PMS 300', print: 'one side', packaging: 'bulk', pricingStatus: 'pending', approvedUnitPrice: 0 },
      { product: 'Linen cover', material: 'linen', size: '21 x 34 cm', qty: '815', logo: 'woven label', pricingStatus: 'approved', approvedUnitPrice: 3.17, approvedCurrency: 'EUR' },
    ] });
  return { customer, rfq };
}

test('one saved RFQ returns every exact specification without recomputing status or granting an offer', async () => own(async () => {
  const f = await fixture(), { readAgentRfq } = await import('../src/services/agent/rfq-context');
  const before = JSON.stringify((await models.CustomerRfq.findById(f.rfq.id).lean()));
  const result = await readAgentRfq(f.customer.id, f.rfq.id, actor);
  assert.equal(result.status, 'draft'); assert.equal(result.rfqNo, f.rfq.rfqNo);
  assert.deepEqual(result.lines.map(line => [line.product, line.qty, line.size, line.approvedUnitPrice, line.approvedCurrency]), [
    ['Cotton sleeve', '730/1460', '17 x 29 cm', 0, undefined], ['Linen cover', '815', '21 x 34 cm', 3.17, 'EUR'],
  ]);
  assert.equal(result.destination, 'Synthetic destination'); assert.equal(result.incoterm, 'FOB');
  assert.equal(result.sourceScope.supplierOfferAuthorized, false); assert.equal(result.sourceScope.grantsWriteOrSendPermission, false);
  assert.equal(JSON.stringify(await models.CustomerRfq.findById(f.rfq.id).lean()), before);
}));

test('binding cannot cross customers, owners, projects or organizations, including forged organization context', async () => own(async () => {
  const f = await fixture(), other = await fixture(), { readAgentRfq, listAgentRfqs } = await import('../src/services/agent/rfq-context');
  for (const [customerId, rfqId, user] of [[other.customer.id, f.rfq.id, actor], [f.customer.id, f.rfq.id, stranger],
    [f.customer.id, f.rfq.id, { ...actor, projectId: otherProject }], [f.customer.id, f.rfq.id, { ...actor, organizationId: otherOrg }]] as const) {
    await assert.rejects(() => readAgentRfq(customerId, rfqId, user), (e: unknown) => (e as { statusCode?: number }).statusCode === 404);
  }
  await assert.rejects(() => listAgentRfqs(f.customer.id, 5, stranger));
  await tenant.runWithTenant({ organizationId: otherOrg }, async () => { await assert.rejects(() => readAgentRfq(f.customer.id, f.rfq.id, { ...actor, organizationId: otherOrg })); });
  await models.Customer.updateOne({ _id: f.customer._id }, { $set: { archivedAt: new Date() } });
  await assert.rejects(() => readAgentRfq(f.customer.id, f.rfq.id, actor));
}));

test('discovery is bounded and stable, preserves hasMore and still finds RFQs already linked to quotes', async () => own(async () => {
  const f = await fixture(), { listAgentRfqs, readAgentRfq } = await import('../src/services/agent/rfq-context');
  const stamp = new Date(); await models.CustomerRfq.updateOne({ _id: f.rfq._id }, { $set: { updatedAt: stamp } }, { timestamps: false });
  const second = await models.CustomerRfq.create({ projectId: actor.projectId, customerId: f.customer._id, rfqNo: 'ARF-' + new Types.ObjectId().toHexString(), title: 'Already quoted synthetic request', status: 'quoted', quotationId: new Types.ObjectId(), lines: [] });
  await models.CustomerRfq.updateOne({ _id: second._id }, { $set: { updatedAt: stamp } }, { timestamps: false });
  const page = await listAgentRfqs(f.customer.id, 1, actor);
  assert.equal(page.hasMore, true); assert.equal(page.items.length, 1); assert.equal(page.items[0]!.id, second.id);
  assert.equal(page.sourceScope.includesSpecifications, false); assert.equal(page.sourceScope.completeCustomerHistory, false);
  assert.equal((await readAgentRfq(f.customer.id, second.id, actor)).status, 'quoted');
  const { businessQueryEvidence } = await import('../src/services/agent/business-answer-verdict');
  const e = businessQueryEvidence([{ name: 'get_customer_rfqs', arguments: { customerId: f.customer.id, limit: 1 }, sourceId: 'crm-record:1', snapshot: JSON.stringify(page) }]);
  const query = JSON.parse(e.find(row => row.sourceId === 'crm-query:1')!.text);
  assert.equal(query.hasMore, true); assert.equal(query.sourceScope.includesSpecifications, false);
}));

test('a complete business number resolves beyond the directory window and ambiguous identifiers fail closed', async () => own(async () => {
  const f = await fixture(), { readAgentRfq, listAgentRfqs } = await import('../src/services/agent/rfq-context');
  for (let i = 0; i < 21; i++) await models.CustomerRfq.create({ projectId: actor.projectId, customerId: f.customer._id, rfqNo: 'ARF-' + new Types.ObjectId().toHexString(), title: 'Newer synthetic request', lines: [] });
  assert.equal((await listAgentRfqs(f.customer.id, 20, actor)).items.some(row => row.id === f.rfq.id), false);
  assert.equal((await readAgentRfq(f.customer.id, f.rfq.rfqNo.toLowerCase(), actor)).id, f.rfq.id);
  await models.CustomerRfq.create({ projectId: actor.projectId, customerId: f.customer._id, rfqNo: f.rfq.id.toUpperCase(), title: 'Synthetic ambiguous business number', lines: [] });
  await assert.rejects(() => readAgentRfq(f.customer.id, f.rfq.id, actor), (e: unknown) => (e as { statusCode?: number }).statusCode === 409);
}));

test('line evidence keeps RFQ identity and quantity tiers bound, with full saved lines rather than directory limits', async () => own(async () => {
  const f = await fixture(), { readAgentRfq } = await import('../src/services/agent/rfq-context');
  const { businessQueryEvidence } = await import('../src/services/agent/business-answer-verdict');
  const data = await readAgentRfq(f.customer.id, f.rfq.id, actor);
  const e = businessQueryEvidence([{ name: 'get_customer_rfq', arguments: { customerId: f.customer.id, rfqId: f.rfq.id }, sourceId: 'crm-record:4', snapshot: JSON.stringify(data) }]);
  const lines = e.filter(row => row.sourceId.startsWith('crm-record:4:line:')).map(row => JSON.parse(row.text).record);
  assert.deepEqual(lines.map(row => [row.rfqId, row.customerId, row.qty]), [[f.rfq.id, f.customer.id, '730/1460'], [f.rfq.id, f.customer.id, '815']]);
  const forty = Array.from({ length: 40 }, (_, i) => ({ product: 'Saved line ' + i, qty: String(1000 + i) }));
  await models.CustomerRfq.updateOne({ _id: f.rfq._id }, { $set: { lines: forty } });
  assert.equal((await readAgentRfq(f.customer.id, f.rfq.id, actor)).lines.length, 40);
}));

test('invalid tool inputs cannot inject scope, writes or unbounded listing', async () => own(async () => {
  const f = await fixture();
  for (const input of [{ customerId: f.customer.id, limit: 21 }, { customerId: f.customer.id, limit: 1, projectId: otherProject }, { customerId: 'invalid', limit: 1 }]) await assert.rejects(() => tools.executeAgentTool('get_customer_rfqs', { actor }, input));
  for (const input of [{ customerId: f.customer.id, rfqId: f.rfq.id, approve: true }, { customerId: f.customer.id, rfqId: 'invalid' }]) await assert.rejects(() => tools.executeAgentTool('get_customer_rfq', { actor }, input));
  assert.equal(tools.canRefreshAgentCustomerRead('get_customer_rfq', { customerId: f.customer.id, rfqId: f.rfq.id }, f.customer.id), true);
  assert.equal(tools.canRefreshAgentCustomerRead('get_customer_rfq', { customerId: f.customer.id, rfqId: f.rfq.id }, 'different'), false);
}));

test('RFQ changes while the model is waiting invalidate old output before it can be delivered', async () => own(async () => {
  const f = await fixture(), { MockAgentProvider } = await import('../src/services/agent/mock-provider');
  const session = await service.createAgentSession({ context: { type: 'customer', resourceId: f.customer.id } }, actor);
  const provider = new MockAgentProvider(); Object.defineProperty(provider, 'name', { value: 'openai' }); let calls = 0;
  provider.createTurn = async () => {
    if (++calls === 1) return { text: '', output: [], toolCalls: [{ callId: 'rfq-read', name: 'get_customer_rfq', arguments: JSON.stringify({ customerId: f.customer.id, rfqId: f.rfq.id }) }], usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
    await models.CustomerRfq.updateOne({ _id: f.rfq._id }, { $set: { 'lines.0.qty': '2910' } });
    return { text: JSON.stringify({ blocks: [{ kind: 'facts', entries: [{ label: '数量', sourceId: 'crm-record:1:line:1', path: '/record/qty' }] }] }), output: [], toolCalls: [], usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
  };
  const answer = await service.sendAgentMessage(session.id, '只核对这份采购需求的数量。', actor, 'rfq-wait-change', provider);
  assert.equal(answer.degraded, true); assert.doesNotMatch(answer.assistantMessage.content, /730|1460|2910/);
  assert.equal(await models.Quotation.countDocuments({ customerId: f.customer._id }), 0);
}));

test('a follow-up rereads the bound RFQ and renders updated quantities instead of the old answer', async () => own(async () => {
  const f = await fixture(), { MockAgentProvider } = await import('../src/services/agent/mock-provider');
  const session = await service.createAgentSession({ context: { type: 'customer', resourceId: f.customer.id } }, actor);
  const provider = new MockAgentProvider(); Object.defineProperty(provider, 'name', { value: 'openai' }); let generations = 0;
  provider.createTurn = async request => {
    if (request.outputFormat?.type === 'json_schema' && request.outputFormat.name === 'business_answer_entailment') {
      const payload = JSON.parse((request.input[0]!.content as { text: string }[])[0]!.text) as { segments: { id: string }[] };
      return { text: JSON.stringify({ checks: payload.segments.map(part => ({ id: part.id, status: 'supported', sourceIds: ['crm-record:1:line:1'], reason: 'Exact current RFQ line' })) }), output: [], toolCalls: [], usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
    }
    if (++generations === 1) return { text: '', output: [], toolCalls: [{ callId: 'rfq-refresh', name: 'get_customer_rfq', arguments: JSON.stringify({ customerId: f.customer.id, rfqId: f.rfq.rfqNo }) }], usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
    if (generations === 3) {
      const fresh = request.input.find(item => item.role === 'user' && String(item.content).startsWith('SERVER_REFRESHED_READ_DATA'));
      assert(fresh); assert.match(String(fresh.content), /2910/); assert.doesNotMatch(String(fresh.content), /730\/1460/);
    }
    return { text: JSON.stringify({ blocks: [{ kind: 'facts', entries: [{ label: '数量', sourceId: 'crm-record:1:line:1', path: '/record/qty' }] }] }), output: [], toolCalls: [], usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
  };
  const first = await service.sendAgentMessage(session.id, '只核对这份采购需求的数量。', actor, 'rfq-before', provider);
  assert.equal(first.degraded, false); assert.match(first.assistantMessage.content, /730\/1460/);
  assert.equal((await models.AgentAction.findOne({ sessionId: session.id, toolName: 'get_customer_rfq' }))?.arguments.rfqId, f.rfq.id);
  const originalNumber = f.rfq.rfqNo;
  await models.CustomerRfq.updateOne({ _id: f.rfq._id }, { $set: { 'lines.0.qty': '2910', rfqNo: 'RENAMED-' + f.rfq.id } });
  await models.CustomerRfq.create({ projectId: actor.projectId, customerId: f.customer._id, rfqNo: originalNumber, title: 'Different record reusing old number', lines: [{ product: 'Different product', qty: '9999' }] });
  const next = await service.sendAgentMessage(session.id, '现在数量呢？只读最新记录。', actor, 'rfq-after', provider);
  assert.equal(next.degraded, false); assert.match(next.assistantMessage.content, /2910/); assert.doesNotMatch(next.assistantMessage.content, /730|1460|9999/);
  assert.equal(generations, 3); assert.equal(await models.Quotation.countDocuments({ customerId: f.customer._id }), 0);
}));

test('new tool definitions freeze separately and are reachable through the authenticated HTTP conversation', async () => own(async () => {
  const f = await fixture();
  const definitions = tools.agentToolSchemas().filter(tool => ['get_customer_rfqs', 'get_customer_rfq'].includes(tool.name));
  assert.deepEqual(definitions, JSON.parse(await readFile(join(__dirname, 'snapshots/agent-rfq-read-v2.json'), 'utf8')));
  const login = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ username: actor.username, password }) }); assert.equal(login.status, 200);
  const cookies = login.headers.getSetCookie().map(c => c.split(';')[0]);
  const headers = { 'content-type': 'application/json', origin, cookie: cookies.join('; '), 'x-csrf-token': cookies.find(c => c.startsWith('cdlm_csrf='))!.slice(10), 'x-project-id': actor.projectId! };
  const catalog = await fetch(base + '/agent/tools', { headers }); assert.equal(catalog.status, 200);
  const names = (await catalog.json()).data.map((row: { name: string }) => row.name); assert(names.includes('get_customer_rfq')); assert(names.includes('get_customer_rfqs'));
  const session = await fetch(base + '/agent/sessions', { method: 'POST', headers, body: JSON.stringify({ context: { type: 'customer', resourceId: f.customer.id } }) }); assert.equal(session.status, 201);
  const sessionId = (await session.json()).data.id, { MockAgentProvider } = await import('../src/services/agent/mock-provider');
  const original = MockAgentProvider.prototype.createTurn; let turns = 0;
  try {
    MockAgentProvider.prototype.createTurn = async () => ++turns === 1 ? { text: '', output: [], toolCalls: [{ callId: 'rfq-http', name: 'get_customer_rfq', arguments: JSON.stringify({ customerId: f.customer.id, rfqId: f.rfq.id }) }], usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } }
      : { text: 'The saved RFQ was read.', output: [], toolCalls: [], usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
    const response = await fetch(base + '/agent/sessions/' + sessionId + '/messages', { method: 'POST', headers, body: JSON.stringify({ content: '只读这份采购需求。', idempotencyKey: 'rfq-real-http-once' }) }); assert.equal(response.status, 201);
    // The mock has no factual checker: this HTTP test proves reading/auth only.
    assert.equal((await response.json()).data.degraded, true);
    assert.equal((await models.AgentAction.findOne({ sessionId, toolName: 'get_customer_rfq' }))?.executionStatus, 'succeeded');
  } finally { MockAgentProvider.prototype.createTurn = original; }
  assert.equal(await models.Quotation.countDocuments({ customerId: f.customer._id }), 0); assert.equal(await models.DevelopmentLetter.countDocuments({ customerId: f.customer._id }), 0);
}));
