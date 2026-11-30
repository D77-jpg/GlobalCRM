import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.AI_PROVIDER = 'mock';
process.env.MAIL_TRANSPORT = 'mock';
process.env.AI_MEMORY_EXTRACTION_ENABLED = 'true';
process.env.JWT_SECRET = 'customer-memory-fictional-isolated-only-key';
process.env.ADMIN_PASSWORD = 'customer-memory-fictional-isolated-only-password';

let repl: MongoMemoryReplSet, server: Server, base: string;
let models: typeof import('../src/models');
let MailMessage: typeof import('../src/models/MailMessage')['MailMessage'];
let Memory: typeof import('../src/models/CustomerSalesMemory')['CustomerSalesMemory'];
let Provider: typeof import('../src/services/agent/mock-provider')['MockAgentProvider'];
let originalTurn: typeof Provider.prototype.createTurn;
let org: Types.ObjectId, project: Types.ObjectId, owner: Types.ObjectId, managerId: Types.ObjectId;
let buyer: string, foreignBuyer: string;
let sales: Record<string, string>, manager: Record<string, string>, colleague: Record<string, string>, foreign: Record<string, string>;
let calls = 0;
const endpoint = () => '/agent/customer-memory/' + buyer + '/extract';
const usage = { inputTokens: 37, outputTokens: 18, totalTokens: 55 };

before(async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: process.env.MONGOMS_VERSION ?? '7.0.14' } });
  await mongoose.connect(repl.getUri('customer_memory_extraction'));
  models = await import('../src/models');
  ({ MailMessage } = await import('../src/models/MailMessage'));
  ({ CustomerSalesMemory: Memory } = await import('../src/models/CustomerSalesMemory'));
  ({ MockAgentProvider: Provider } = await import('../src/services/agent/mock-provider'));
  originalTurn = Provider.prototype.createTurn;
  await (await import('../src/migrations/032-controlled-sales-actions')).controlledSalesActionsMigration.up(mongoose.connection);
  const organization = await models.Organization.create({ name: 'Fictional memory organization', slug: 'fictional-memory' });
  const outside = await models.Organization.create({ name: 'Fictional other memory', slug: 'fictional-other-memory' });
  org = organization._id;
  const makeProject = (organizationId: Types.ObjectId, slug: string) => models.Project.create({ organizationId, name: slug, code: slug, slug, companyName: 'Fictional', mailProfileKey: 'default' });
  project = (await makeProject(org, 'memory-home'))._id;
  const external = (await makeProject(outside._id, 'memory-other'))._id;
  const password = 'fictional-memory-local-login-only';
  const passwordHash = await models.hashPassword(password);
  const makeUser = (username: string, role: 'user' | 'admin', organizationId: Types.ObjectId, projectId: Types.ObjectId) => models.User.create({ username, passwordHash, role, organizationId, projectIds: [projectId] });
  managerId = (await makeUser('memory-manager', 'admin', org, project))._id;
  owner = (await makeUser('memory-owner', 'user', org, project))._id;
  await makeUser('memory-colleague', 'user', org, project);
  await makeUser('memory-foreign', 'admin', outside._id, external);
  buyer = (await models.Customer.create({ organizationId: org, projectId: project, ownerId: owner, name: 'Fictional buyer', email: 'memory-buyer@example.test' })).id;
  foreignBuyer = (await models.Customer.create({ organizationId: outside._id, projectId: external, name: 'Fictional other buyer', email: 'memory-other@example.test' })).id;
  server = createServer((await import('../src/app')).createApp()).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api`;
  async function login(username: string, projectId: Types.ObjectId) {
    const response = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
    assert.equal(response.status, 200);
    const cookies = response.headers.getSetCookie().map(row => row.split(';')[0]);
    return { 'content-type': 'application/json', cookie: cookies.join('; '), 'x-project-id': String(projectId), 'x-csrf-token': cookies.find(row => row.startsWith('cdlm_csrf='))!.slice(10) };
  }
  sales = await login('memory-owner', project); manager = await login('memory-manager', project);
  colleague = await login('memory-colleague', project); foreign = await login('memory-foreign', external);
});

after(async () => {
  if (Provider) Provider.prototype.createTurn = originalTurn;
  if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  await mongoose.disconnect(); await repl?.stop();
});

async function request(path: string, body: object | undefined, headers = sales, expected = 200) {
  const response = await fetch(base + path, { method: body ? 'POST' : 'GET', headers, ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json() as { data: any; error?: { code: string; message: string; details?: unknown } };
  assert.equal(response.status, expected, JSON.stringify(result.error));
  return expected < 400 ? result.data : result.error;
}
function model(candidates: unknown[], during?: () => Promise<void>) {
  calls = 0;
  Provider.prototype.createTurn = async function (input) {
    calls++;
    assert.equal(input.outputFormat?.type, 'json_schema'); assert.equal(input.tools.length, 0);
    assert(input.instructions.includes('complete passage numbers only'));
    const payload = JSON.parse(String(input.input[0].content));
    assert(payload.sources.every((source: any) => source.context.attribution));
    for (const source of payload.sources) if (source.kind === 'followup') assert(source.context.result && source.context.method);
    await during?.();
    return { text: JSON.stringify({ candidates }), output: [], toolCalls: [], usage };
  };
}
async function note(text: string) {
  return models.CustomerWorkbenchItem.create({ organizationId: org, projectId: project, customerId: buyer,
    kind: 'internal_task', status: 'resolved', title: 'Fictional confirmed customer note', resultNote: text, ownerRole: 'Sales', createdBy: owner });
}
async function mail(text: string, visibility: 'private' | 'project_shared' = 'project_shared') {
  const id = randomUUID();
  return MailMessage.create({ organizationId: org, projectId: project, customerId: buyer, mailboxUserId: owner, visibility,
    dedupKey: id, threadId: id, subject: 'Fictional buyer policy', from: 'memory-buyer@example.test', text, sentAt: new Date() });
}
async function channel(text: string, sourceMailId?: Types.ObjectId) {
  const conversation = await models.ChannelConversation.create({ organizationId: org, projectId: project, customerId: buyer,
    ownerId: owner, channel: 'whatsapp', externalContactId: randomUUID(), contactName: 'Fictional buyer', mode: 'api_live' });
  return models.ChannelMessage.create({ organizationId: org, projectId: project, customerId: buyer, conversationId: conversation._id,
    channel: 'whatsapp', direction: 'inbound', deliveryStatus: 'received', text, sentAt: new Date(), sourceMailId });
}
async function propose(candidate: any, headers = sales, expected = 201) {
  const { needsChoice: _needsChoice, ...input } = candidate;
  return request('/agent/controlled-actions', { ...input, kind: 'memory', customerId: buyer, requestKey: 'memory-' + randomUUID() }, headers, expected);
}
async function decide(proposal: any, headers = manager, expected = 200) {
  return request('/agent/controlled-actions/' + proposal.id + '/decision', { decision: 'approve', proposalDigest: proposal.proposalDigest }, headers, expected);
}

test('source access, CSRF, tenant and strict request validation stop before model calls', async () => {
  const source = await note('客户长期只用无涂层纸质包装。');
  model([]);
  const body = { sources: [{ kind: 'workbench', id: source.id }] };
  await request(endpoint(), { ...body, bodyText: 'client supplied fact' }, sales, 422);
  await request(endpoint(), body, { ...sales, 'x-csrf-token': '' }, 403);
  await request(endpoint(), body, colleague, 404);
  await request(endpoint(), body, foreign, 404);
  await request('/agent/customer-memory/' + foreignBuyer + '/extract', body, sales, 404);
  await request(endpoint(), { sources: [...body.sources, ...body.sources] }, sales, 400);
  assert.equal(calls, 0); assert.equal(await Memory.countDocuments(), 0);
});

test('four authorized source kinds reconstruct exact statements, use original quota and require approval for every write', async () => {
  const values = ['客户长期禁用PVC材质。', 'For all repeat orders our target range is EUR 2.15 to EUR 2.60 per piece.', 'Buyer confirms that email in Spanish is always preferred.', 'We normally pay by bank transfer with a 30 percent deposit.'];
  const work = await note(values[0]), incoming = await mail(values[1]);
  const follow = await models.FollowUp.create({ organizationId: org, projectId: project, customerId: buyer, method: 'phone', result: 'replied', content: values[2], createdBy: owner });
  const chat = await channel(values[3]);
  const refs = [{ kind: 'workbench', id: work.id }, { kind: 'mail', id: incoming.id }, { kind: 'followup', id: follow.id }, { kind: 'channel', id: chat.id }];
  const fields = ['material', 'target_price_band', 'communication', 'payment_preference'];
  model(fields.map((field, source) => ({ field, source, passage: 0, durability: 'ongoing' })));
  const before = await Memory.countDocuments(), actions = await models.AgentAction.countDocuments();
  const result = await request(endpoint(), { sources: refs });
  assert.equal(result.status, 'ready'); assert.equal(calls, 1);
  const frozen = JSON.parse(await readFile(new URL('./snapshots/customer-memory-extraction.json', import.meta.url), 'utf8'));
  assert.deepEqual({ status: result.status, candidateKeys: Object.keys(result.candidates[0]).sort(), sourceKeys: Object.keys(result.sources[0]).sort(), scope: result.scope }, frozen);
  assert.deepEqual(result.candidates.map((row: any) => row.value), values);
  assert.equal(result.scope.completeCustomerHistory, false);
  assert.equal(await Memory.countDocuments(), before); assert.equal(await models.AgentAction.countDocuments(), actions);
  const run = await models.AgentRun.findOne({ kind: 'memory_extraction' }).sort({ createdAt: -1 }).lean();
  assert.equal(run?.status, 'completed'); assert.equal(run?.totalTokens, usage.totalTokens);
  for (const candidate of result.candidates) {
    const proposal = await propose(candidate);
    assert.equal(proposal.approvalStatus, 'pending');
    const approved = await decide(proposal);
    assert.equal(approved.executionStatus, 'succeeded');
  }
  const approved = await request('/agent/customer-memory/' + buyer, undefined);
  for (const field of fields) assert(approved.some((row: any) => row.field === field && row.active));
  assert.equal(await models.DevelopmentLetter.countDocuments(), 0);
});

test('private mail never leaks through manager extraction, proposal lists or approvals', async () => {
  const source = await mail('We always require neutral cartons.', 'private');
  model([{ field: 'packaging', source: 0, passage: 0, durability: 'ongoing' }]);
  await request(endpoint(), { sources: [{ kind: 'mail', id: source.id }] }, manager, 404);
  assert.equal(calls, 0);
  const result = await request(endpoint(), { sources: [{ kind: 'mail', id: source.id }] });
  const proposal = await propose(result.candidates[0]);
  const list = await request('/agent/controlled-actions', undefined, manager);
  assert(!list.some((row: any) => row.id === proposal.id));
  await decide(proposal, manager, 404);
  await MailMessage.updateOne({ _id: source._id }, { $set: { mailboxUserId: managerId } });
  await request('/agent/controlled-actions', { ...proposal.input }, sales, 404);
  assert(!JSON.stringify(await request('/agent/controlled-actions', undefined, sales)).includes('neutral cartons'));
});

test('mirrors and generated followups cannot bypass the original private source; source edits invalidate approved memory', async () => {
  const source = await mail('We always choose kraft cartons.', 'private');
  const mirror = await channel(source.text, source._id);
  const follow = await models.FollowUp.create({ organizationId: org, projectId: project, customerId: buyer, method: 'whatsapp', result: 'replied', content: source.text, createdBy: owner, channelMessageId: mirror._id });
  model([{ field: 'packaging', source: 0, passage: 0, durability: 'ongoing' }]);
  for (const ref of [{ kind: 'channel', id: mirror.id }, { kind: 'followup', id: follow.id }]) await request(endpoint(), { sources: [ref] }, manager, 404);
  assert.equal(calls, 0);
  await MailMessage.updateOne({ _id: source._id }, { $set: { visibility: 'project_shared' } });
  const extracted = await request(endpoint(), { sources: [{ kind: 'followup', id: follow.id }] });
  const proposal = await propose(extracted.candidates[0]);
  const approved = await Promise.all(Array.from({ length: 4 }, () => decide(proposal)));
  assert.equal(new Set(approved.map(row => row.resultId)).size, 1);
  await MailMessage.updateOne({ _id: source._id }, { $set: { text: 'We no longer use kraft cartons.' } });
  const memories = await request('/agent/customer-memory/' + buyer, undefined);
  const memory = memories.find((row: any) => row.field === 'packaging');
  assert.equal(memory.active, false); assert.equal(memory.value, '');
});

test('changed source or disabled operator during model wait returns no candidates and retains known usage', async () => {
  const source = await mail('For every shipment we prefer plain cartons.');
  const selection = [{ field: 'packaging', source: 0, passage: 0, durability: 'ongoing' }];
  model(selection, async () => { await MailMessage.updateOne({ _id: source._id }, { $set: { text: 'For this shipment only we might need printed cartons.' } }); });
  await request(endpoint(), { sources: [{ kind: 'mail', id: source.id }] }, sales, 409);
  const run = await models.AgentRun.findOne({ kind: 'memory_extraction' }).sort({ createdAt: -1 }).lean();
  assert.equal(run?.status, 'failed'); assert.equal(run?.totalTokens, usage.totalTokens);
  model(selection, async () => { await models.User.updateOne({ _id: owner }, { $set: { status: 'disabled' } }); });
  try { await request(endpoint(), { sources: [{ kind: 'mail', id: source.id }] }, sales, 404); }
  finally { await models.User.updateOne({ _id: owner }, { $set: { status: 'active' } }); }
});

test('one-order requirements and bad references are excluded; differing field candidates require human choice', async () => {
  const a = await note('We always prefer paper inserts.'), b = await mail('For repeat orders we always prefer molded inserts.');
  model([
    { field: 'packaging', source: 0, passage: 0, durability: 'ongoing' },
    { field: 'packaging', source: 1, passage: 0, durability: 'ongoing' },
    { field: 'material', source: 0, passage: 0, durability: 'this_order_only' },
    { field: 'payment_preference', source: 1, passage: 0, durability: 'unknown' },
    { field: 'communication', source: 99, passage: 0, durability: 'ongoing' },
  ]);
  const result = await request(endpoint(), { sources: [{ kind: 'workbench', id: a.id }, { kind: 'mail', id: b.id }] });
  assert.equal(result.status, 'partial'); assert.equal(result.candidates.length, 2);
  assert(result.candidates.every((row: any) => row.needsChoice));
  assert(result.issues.includes('invalid_model_reference')); assert(result.issues.includes('requires_human_choice'));
});

test('full source budget rejects before calling model and malformed provider output never exposes provider details', async () => {
  // The HTTP scenarios above deliberately exercise the original shared
  // 30/minute limiter. Budget/provider failure cases call the same service
  // under the real tenant context instead of resetting or raising that limit.
  const { extractCustomerMemory } = await import('../src/services/agent/customer-memory-extraction');
  const { runWithTenant } = await import('../src/models/tenant-context');
  const actor = { id: String(owner), username: 'memory-owner', role: 'user' as const, organizationId: String(org), projectId: String(project) };
  const extract = (kind: 'mail' | 'workbench', id: string) => runWithTenant({ organizationId: String(org) }, () => extractCustomerMemory(buyer, { sources: [{ kind, id }] }, actor));
  const source = await mail('A'.repeat(100_000));
  model([]);
  await assert.rejects(() => extract('mail', source.id), (error: any) => error.statusCode === 413);
  assert.equal(calls, 0);
  const small = await note('We prefer recyclable packaging for every order.');
  const runtime = (await import('../src/config/env')).default;
  runtime.AI_MEMORY_EXTRACTION_ENABLED = false;
  try { await assert.rejects(() => extract('workbench', small.id), (error: any) => error.statusCode === 503 && error.details[0].message === 'MEMORY_EXTRACTION_DISABLED'); }
  finally { runtime.AI_MEMORY_EXTRACTION_ENABLED = true; }
  Provider.prototype.createTurn = async function () { throw new Error('fictional-provider-secret-must-not-escape'); };
  await assert.rejects(() => extract('workbench', small.id), (error: any) => error.statusCode === 502 && !error.message.includes('fictional-provider-secret'));
  Provider.prototype.createTurn = async function () { return { text: 'fictional-provider-secret-invalid-json', output: [], toolCalls: [], usage }; };
  await assert.rejects(() => extract('workbench', small.id), (error: any) => error.statusCode === 502 && !error.message.includes('fictional-provider-secret'));
  const run = await models.AgentRun.findOne({ kind: 'memory_extraction' }).sort({ createdAt: -1 }).lean();
  assert.equal(run?.errorCode, 'MEMORY_EXTRACTION_FAILED');
  const quota = await models.AgentQuotaBucket.findOne({ projectId: project, userId: owner, day: new Date().toISOString().slice(0, 10) }).lean();
  assert.equal(quota?.reservedTokens, 0);
});
