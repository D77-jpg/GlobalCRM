import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { after, before, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.AI_PROVIDER = 'mock';
process.env.MAIL_TRANSPORT = 'mock';
process.env.JWT_SECRET = 'isolated-p34-fictional-test-key-never-used-elsewhere';
process.env.ADMIN_PASSWORD = 'isolated-p34-fictional-admin-password';

let memory: MongoMemoryReplSet;
let server: Server;
let origin: string;
let models: typeof import('../src/models');
let organizationId: Types.ObjectId;
let projectId: Types.ObjectId;
let salesId: Types.ObjectId;
let otherId: Types.ObjectId;
let managerId: Types.ObjectId;
let customerId: string;
let manager: Record<string, string>;
let sales: Record<string, string>;
let colleague: Record<string, string>;
let foreign: Record<string, string>;

before(async () => {
  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: process.env.MONGOMS_VERSION ?? '7.0.14' } });
  await mongoose.connect(memory.getUri('p34_controlled_sales'));
  models = await import('../src/models');
  const { controlledSalesActionsMigration } = await import('../src/migrations/032-controlled-sales-actions');
  await controlledSalesActionsMigration.up(mongoose.connection);
  await models.CustomerRfq.init();
  const org = await models.Organization.create({ name: 'P34 fictional', slug: 'p34-fictional' });
  const outside = await models.Organization.create({ name: 'P34 other tenant', slug: 'p34-other' });
  const project = await models.Project.create({ organizationId: org._id, name: 'P34 home', code: 'P34', slug: 'p34-home', companyName: 'Fictional', mailProfileKey: 'default' });
  const external = await models.Project.create({ organizationId: outside._id, name: 'P34 external', code: 'P34O', slug: 'p34-external', companyName: 'Fictional', mailProfileKey: 'default' });
  organizationId = org._id;
  projectId = project._id;
  const password = 'p34-fictional-identity-fixture-only';
  const passwordHash = await models.hashPassword(password);
  const makeUser = (username: string, role: 'user' | 'admin', org: Types.ObjectId, project: Types.ObjectId) => models.User.create({
    username, passwordHash, role, organizationId: org, projectIds: [project],
  });
  managerId = (await makeUser('p34-manager', 'admin', org._id, project._id))._id;
  salesId = (await makeUser('p34-sales', 'user', org._id, project._id))._id;
  otherId = (await makeUser('p34-colleague', 'user', org._id, project._id))._id;
  await makeUser('p34-foreign', 'admin', outside._id, external._id);
  customerId = (await models.Customer.create({ organizationId, projectId, name: 'Fictional buyer', email: 'buyer-p34@example.test', ownerId: salesId })).id;
  const { createApp } = await import('../src/app');
  server = createServer(createApp()).listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api`;
  async function login(username: string, project: string) {
    const result = await fetch(origin + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
    assert.equal(result.status, 200);
    const cookie = result.headers.getSetCookie().map(row => row.split(';')[0]);
    return { 'content-type': 'application/json', cookie: cookie.join('; '), 'x-project-id': project,
      'x-csrf-token': cookie.find(row => row.startsWith('cdlm_csrf='))!.slice('cdlm_csrf='.length) };
  }
  manager = await login('p34-manager', project.id);
  sales = await login('p34-sales', project.id);
  colleague = await login('p34-colleague', project.id);
  foreign = await login('p34-foreign', external.id);
});

after(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
  await mongoose.disconnect();
  await memory?.stop();
});

async function http(method: string, path: string, headers: Record<string, string>, expected: number, body?: object) {
  const result = await fetch(origin + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await result.json() as { data: any; error?: { code: string; message: string } };
  assert.equal(result.status, expected, data.error?.code);
  return data.data;
}

const endpoint = '/agent/controlled-actions';
const submit = (body: object, headers = sales, expected = 201) => http('POST', endpoint, headers, expected, body);
const target = (proposal: { id: string }) => endpoint + '/' + proposal.id + '/decision';
const decide = (proposal: { id: string; proposalDigest: string }, headers = manager, expected = 200, decision = 'approve') =>
  http('POST', target(proposal), headers, expected, { decision, proposalDigest: proposal.proposalDigest });

async function createRfq(title: string) {
  return http('POST', '/workbench/rfqs', sales, 201, { customerId, title, channel: 'Email', lines: [
    { product: 'Fixture pouch', qty: '500', material: 'Velvet', size: '120 x 160 mm', pricingStatus: 'pending' },
  ] });
}

test('quote action is read-only until manager approval and one transaction owns the result', async () => {
  const rfq = await createRfq('Synthetic approved RFQ');
  const session = await http('POST', '/agent/sessions', sales, 201, { context: { type: 'customer', resourceId: customerId } });
  const chatInput = { content: `根据 RFQ ${rfq.id} 生成报价草稿`, idempotencyKey: randomUUID() };
  const chatPath = `/agent/sessions/${session.id}/messages`;
  const chat = await http('POST', chatPath, sales, 201, chatInput);
  assert.match(chat.assistantMessage.content, /已提交内部操作建议/);
  const actions = await http('GET', endpoint, sales, 200);
  const proposed = actions.find((row: { input: { sourceId: string } }) => row.input.sourceId === rfq.id);
  assert.ok(proposed?.sourceSummary.includes('500'));
  assert.equal((await http('GET', endpoint, colleague, 200)).length, 0);
  assert.equal((await http('GET', endpoint, foreign, 200)).length, 0);
  assert.equal(await models.Quotation.countDocuments({ customerId }), 0);
  await decide(proposed, sales, 403);
  await decide(proposed, foreign, 404);
  await decide({ ...proposed, proposalDigest: '0'.repeat(64) }, manager, 409);

  const save = models.Quotation.prototype.save;
  models.Quotation.prototype.save = async function () { throw new Error('synthetic database write failure'); };
  try { await decide(proposed, manager, 500); }
  finally { models.Quotation.prototype.save = save; }
  assert.equal((await models.AgentAction.findById(proposed.id))?.approvalStatus, 'pending');
  assert.equal(await models.Quotation.countDocuments({ customerId }), 0);

  const approvals = await Promise.all(Array.from({ length: 6 }, () => decide(proposed)));
  assert.equal(new Set(approvals.map(value => value.resultId)).size, 1);
  assert.equal(approvals[0].approvedBy, String(managerId));
  assert.ok(approvals[0].businessKey && approvals[0].sourceFingerprint);
  const quote = await models.Quotation.findById(approvals[0].resultId).select('+rfqSourceId');
  assert.equal(quote?.status, 'draft');
  assert.equal(quote?.items[0].pricingStatus, 'pending');
  assert.equal(String(quote?.rfqSourceId), rfq.id);
  const retried = await http('POST', `/workbench/rfqs/${rfq.id}/convert-quotation`, sales, 201, {});
  assert.equal(retried.quotation.id, quote?.id);
  assert.equal(await models.Quotation.countDocuments({ customerId }), 1);
  assert.equal(await models.DevelopmentLetter.countDocuments({ customerId }), 0);
});

test('same business keys, hands-off approvals, transfer and source change preserve the pending state', async () => {
  const old = await createRfq('RFQ to revise');
  const input = { kind: 'quotation', customerId, sourceId: old.id };
  const first = await submit({ ...input, requestKey: randomUUID() });
  const second = await submit({ ...input, requestKey: randomUUID() });
  assert.equal(first.id, second.id);
  const { controlledSalesActionInput } = await import('../src/services/agent/controlled-sales-actions');
  assert.equal(controlledSalesActionInput.safeParse({ ...input, requestKey: randomUUID(), unitPrice: 9.87 }).success, false);
  await models.CustomerRfq.updateOne({ _id: old.id }, { $set: { title: 'Revised RFQ title' } });
  await decide(first, manager, 409);
  assert.equal((await models.AgentAction.findById(first.id))?.executionStatus, 'pending');
  await decide(first, manager, 200, 'reject');
  await decide(first, manager, 409);

  const rfq = await createRfq('Customer about to transfer');
  const transferred = await submit({ ...input, sourceId: rfq.id, requestKey: randomUUID() });
  await models.Customer.updateOne({ _id: customerId }, { $set: { ownerId: otherId } });
  try { await decide(transferred, manager, 404); }
  finally { await models.Customer.updateOne({ _id: customerId }, { $set: { ownerId: salesId } }); }
  assert.equal(await models.Quotation.countDocuments({ customerId }), 1);
});

test('approved visit, follow-up, internal sequence and corrected buyer memory remain scoped', async () => {
  const source = await models.CustomerWorkbenchItem.create({ organizationId, projectId, customerId, executorId: salesId,
    kind: 'open_question', status: 'resolved', title: 'Fictional buyer meeting', ownerRole: 'Sales', resultNote: 'Buyer prefers velvet bags.' });
  const base = { customerId, sourceId: source.id };
  const proposal = await submit({ ...base, kind: 'memory', field: 'material', value: 'velvet bags', expectedVersion: 0, requestKey: randomUUID() });
  assert.deepEqual(await http('GET', `/agent/customer-memory/${customerId}`, sales, 200), []);
  await submit({ ...base, kind: 'memory', field: 'material', value: 'silk', expectedVersion: 0, requestKey: randomUUID() }, sales, 409);
  await decide(proposal);
  const [item] = await http('GET', `/agent/customer-memory/${customerId}`, sales, 200);
  assert.deepEqual([item.value, item.version, item.active], ['velvet bags', 1, true]);
  await http('GET', `/agent/customer-memory/${customerId}`, colleague, 404);
  await http('GET', `/agent/customer-memory/${customerId}`, foreign, 404);

  const visit = await submit({ ...base, kind: 'visit', visitedAt: new Date(Date.now() - 60000).toISOString(), requestKey: randomUUID() });
  const { resultId: followupRecord } = await decide(visit);
  assert.equal((await models.FollowUp.findById(followupRecord))?.content, 'Fictional buyer meeting\nBuyer prefers velvet bags.');
  const followup = await submit({ ...base, kind: 'followup', dueAt: new Date(Date.now() + 86400000).toISOString(), requestKey: randomUUID() });
  const applied = await decide(followup);
  assert.ok((await models.CustomerWorkbenchItem.findById(applied.resultId))?.dueAt);
  const sequence = await submit({ ...base, kind: 'sequence', requestKey: randomUUID(), steps: [
    { channel: 'email', day: 0, when: 'always' }, { channel: 'whatsapp', day: 3, when: 'no_reply' },
  ] });
  const plan = await decide(sequence);
  assert.match((await models.CustomerWorkbenchItem.findById(plan.resultId))?.resultNote ?? '', /WhatsApp.*未回复/);

  await models.CustomerWorkbenchItem.updateOne({ _id: source.id }, { $set: { resultNote: 'Buyer prefers linen bags.' } });
  const [stale] = await http('GET', `/agent/customer-memory/${customerId}`, sales, 200);
  assert.deepEqual([stale.value, stale.version, stale.active], ['', 1, false]);
  const correction = await submit({ ...base, kind: 'memory', field: 'material', value: 'linen bags', expectedVersion: 1, requestKey: randomUUID() });
  await decide(correction);
  const [updated] = await http('GET', `/agent/customer-memory/${customerId}`, sales, 200);
  assert.deepEqual([updated.value, updated.version], ['linen bags', 2]);
  const revoke = await submit({ ...base, kind: 'memory_revoke', sourceId: updated.id, field: 'material', expectedVersion: 2, requestKey: randomUUID() });
  await decide(revoke);
  const [retired] = await http('GET', `/agent/customer-memory/${customerId}`, sales, 200);
  assert.deepEqual([retired.value, retired.version, retired.active], ['', 3, false]);
  assert.equal(await models.DevelopmentLetter.countDocuments({ customerId }), 0);
  assert.equal(await models.ChannelMessage.countDocuments({ customerId }), 0);
});
