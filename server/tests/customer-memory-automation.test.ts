import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { AgentProviderRequest } from '../src/services/agent/provider';
import type { AuthUser } from '../src/types/express';

process.env.NODE_ENV = 'test';
process.env.AI_PROVIDER = 'mock';
process.env.MAIL_TRANSPORT = 'mock';
process.env.AI_MEMORY_EXTRACTION_ENABLED = 'true';
process.env.JWT_SECRET = 'memory-automation-fictional-isolated-secret';
process.env.ADMIN_PASSWORD = 'memory-automation-fictional-isolated-password';

let repl: MongoMemoryReplSet, server: Server, base: string;
let models: typeof import('../src/models');
let mailModel: typeof import('../src/models/MailMessage')['MailMessage'];
let Rule: typeof import('../src/models/CustomerMemoryAutomation')['CustomerMemoryAutomation'];
let Job: typeof import('../src/models/CustomerMemoryAutomation')['CustomerMemoryJob'];
let Memory: typeof import('../src/models/CustomerSalesMemory')['CustomerSalesMemory'];
let service: typeof import('../src/services/agent/customer-memory-automation.service');
let worker: typeof import('../src/services/agent/customer-memory-automation-worker');
let tenant: typeof import('../src/models/tenant-context')['runWithTenant'];
let Provider: typeof import('../src/services/agent/mock-provider')['MockAgentProvider'];
let originalTurn: typeof Provider.prototype.createTurn;
let runtime: { AI_MEMORY_EXTRACTION_ENABLED: boolean };
let org: Types.ObjectId, project: Types.ObjectId, owner: Types.ObjectId, colleagueId: Types.ObjectId;
let buyer: string, actor: AuthUser, ruleId: string;
let sales: Record<string, string>, manager: Record<string, string>, viewer: Record<string, string>, foreign: Record<string, string>;
let calls = 0, seen: any[] = [];
const usage = { inputTokens: 50, outputTokens: 20, totalTokens: 70 };
const scope = <T>(fn: () => T): T => tenant({ organizationId: String(org), source: 'isolated-memory-test' }, fn);
const path = '/agent/customer-memory-automation';

before(async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: process.env.MONGOMS_VERSION ?? '7.0.14' } });
  await mongoose.connect(repl.getUri('memory_automation'));
  models = await import('../src/models');
  ({ MailMessage: mailModel } = await import('../src/models/MailMessage'));
  ({ CustomerMemoryAutomation: Rule, CustomerMemoryJob: Job } = await import('../src/models/CustomerMemoryAutomation'));
  ({ CustomerSalesMemory: Memory } = await import('../src/models/CustomerSalesMemory'));
  ({ MockAgentProvider: Provider } = await import('../src/services/agent/mock-provider'));
  originalTurn = Provider.prototype.createTurn;
  service = await import('../src/services/agent/customer-memory-automation.service');
  worker = await import('../src/services/agent/customer-memory-automation-worker');
  ({ runWithTenant: tenant } = await import('../src/models/tenant-context'));
  runtime = (await import('../src/config/env')).default;
  await (await import('../src/migrations/032-controlled-sales-actions')).controlledSalesActionsMigration.up(mongoose.connection);
  const migration = (await import('../src/migrations/035-customer-memory-automation')).customerMemoryAutomationMigration;
  await migration.up(mongoose.connection); await migration.up(mongoose.connection);
  org = (await models.Organization.create({ name: 'Fictional automation', slug: 'fictional-automation' }))._id;
  const outside = (await models.Organization.create({ name: 'Fictional external', slug: 'fictional-automation-external' }))._id;
  const makeProject = async (organizationId: Types.ObjectId, slug: string) => (await models.Project.create({ organizationId, name: slug, slug, code: slug,
    companyName: 'Fictional only', mailProfileKey: 'default' }))._id;
  project = await makeProject(org, 'memory-automation');
  const external = await makeProject(outside, 'memory-automation-other');
  const password = 'fictional-only-automation-login', passwordHash = await models.hashPassword(password);
  const user = async (username: string, role: string, organizationId = org, projectId = project) => models.User.create({ username, role, organizationId, projectIds: [projectId], passwordHash });
  owner = (await user('auto-owner', 'user'))._id;
  colleagueId = (await user('auto-colleague', 'user'))._id;
  await user('auto-manager', 'admin'); await user('auto-viewer', 'viewer');
  await user('auto-foreign', 'admin', outside, external);
  actor = { id: String(owner), username: 'auto-owner', displayName: 'Fictional owner', role: 'user', organizationId: String(org), projectId: String(project) };
  server = createServer((await import('../src/app')).createApp()).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api`;
  const login = async (username: string, projectId = project) => {
    const response = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
    assert.equal(response.status, 200);
    const cookies = response.headers.getSetCookie().map(row => row.split(';')[0]);
    return { 'content-type': 'application/json', cookie: cookies.join('; '), 'x-project-id': String(projectId),
      'x-csrf-token': cookies.find(row => row.startsWith('cdlm_csrf='))!.slice(10) };
  };
  sales = await login('auto-owner'); manager = await login('auto-manager'); viewer = await login('auto-viewer'); foreign = await login('auto-foreign', external);
});
beforeEach(async () => {
  await scope(async () => {
    await Promise.all([Rule.deleteMany({}), Job.deleteMany({}), Memory.deleteMany({}), models.Customer.deleteMany({}),
      models.CustomerWorkbenchItem.deleteMany({}), mailModel.deleteMany({}), models.ChannelMessage.deleteMany({}),
      models.ChannelConversation.deleteMany({}), models.FollowUp.deleteMany({})]);
    buyer = (await models.Customer.create({ organizationId: org, projectId: project, ownerId: owner, name: 'Fictional buyer', email: 'automation@example.test' })).id;
  });
  calls = 0; seen = []; ruleId = '';
  model();
});
after(async () => {
  if (Provider) Provider.prototype.createTurn = originalTurn;
  if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  await mongoose.disconnect(); await repl?.stop();
});
async function http(url: string, method = 'GET', body?: object, headers = sales, expected = 200) {
  const response = await fetch(base + url, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json() as any;
  assert.equal(response.status, expected, JSON.stringify(result.error));
  return expected < 400 ? result.data : result.error;
}
function model(during?: (request: AgentProviderRequest) => Promise<void>, output?: string) {
  Provider.prototype.createTurn = async function (input) {
    calls++;
    const payload = JSON.parse(String(input.input[0].content)); seen.push(payload);
    assert.equal(input.tools.length, 0); assert.equal(input.outputFormat?.type, 'json_schema');
    await during?.(input);
    return { text: output ?? JSON.stringify({ candidates: payload.sources.map((_: unknown, source: number) => ({
      source, passage: 0, field: 'packaging', durability: 'ongoing',
    })) }), output: [], toolCalls: [], usage };
  };
}
async function enable(kind = 'mail') {
  await scope(() => service.saveCustomerMemoryAutomation({ enabled: true, expectedVersion: 0 }, actor));
  const rule = await scope(() => Rule.findOneAndUpdate({ userId: owner }, { $set: { scanKind: kind, nextScanAt: new Date(0) } }, { new: true }));
  ruleId = rule!.id; return rule!;
}
async function tick(kind?: string) {
  await scope(() => Rule.updateOne({ _id: ruleId }, { $set: { nextScanAt: new Date(0), ...(kind ? { scanKind: kind } : {}) } }));
  return worker.runCustomerMemoryAutomationCycle({ automationId: ruleId });
}
async function mail(text = 'For every order we prefer plain cartons.', options: Record<string, unknown> = {}) {
  return scope(() => mailModel.create({ organizationId: org, projectId: project, customerId: buyer, mailboxUserId: owner,
    visibility: 'project_shared', dedupKey: randomUUID(), threadId: randomUUID(), subject: 'Fictional preference', from: 'fictional@example.test', text, sentAt: new Date(), ...options }));
}
async function job() { return scope(() => Job.findOne({ automationId: ruleId, resultGroupId: null }).sort({ _id: 1 })); }

test('settings are off by default; CAS, CSRF, roles, tenant and strict input protect real HTTP', async () => {
  const initial = await http(path);
  assert.deepEqual(initial, { enabled: false, version: 0, available: true, effectiveEnabled: false, lastErrorCode: null });
  await http(path, 'PUT', { enabled: true, expectedVersion: 0 }, viewer, 403);
  await http(path, 'PUT', { enabled: true, expectedVersion: 0 }, { ...sales, 'x-csrf-token': '' }, 403);
  await http(path, 'PUT', { enabled: true, expectedVersion: 0, userId: String(colleagueId) }, sales, 422);
  const enabled = await http(path, 'PUT', { enabled: true, expectedVersion: 0 });
  assert.equal(enabled.version, 1); assert.equal(enabled.effectiveEnabled, true);
  await http(path, 'PUT', { enabled: false, expectedVersion: 0 }, sales, 409);
  assert.equal((await http(path, 'GET', undefined, foreign)).enabled, false);
  const frozen = JSON.parse(await readFile(join(__dirname, 'snapshots/customer-memory-automation.json'), 'utf8'));
  assert.deepEqual(Object.keys(enabled).sort(), frozen.settingsKeys);
  assert.equal(calls, 0);
});

test('all four sources are captured; mail mirrors deduplicate; rescans neither call model nor write memories', async () => {
  await scope(() => models.CustomerWorkbenchItem.create({ organizationId: org, projectId: project, customerId: buyer,
    kind: 'internal_task', status: 'resolved', title: 'Fictional note', resultNote: 'Buyer always uses plain cartons.', ownerRole: 'Sales', createdBy: owner }));
  const incoming = await mail();
  const conversation = await scope(() => models.ChannelConversation.create({ organizationId: org, projectId: project, customerId: buyer,
    ownerId: owner, channel: 'whatsapp', externalContactId: randomUUID(), contactName: 'Fictional only', mode: 'api_live' }));
  for (const sourceMailId of [incoming._id, undefined]) await scope(() => models.ChannelMessage.create({ organizationId: org, projectId: project,
    customerId: buyer, conversationId: conversation._id, channel: 'whatsapp', direction: 'inbound', deliveryStatus: 'received',
    text: 'For all repeat orders we use plain cartons.', sentAt: new Date(), sourceMailId }));
  await scope(() => models.FollowUp.create({ organizationId: org, projectId: project, customerId: buyer, method: 'phone', result: 'replied',
    content: 'Buyer confirms that neutral cartons are always preferred.', createdBy: owner }));
  await enable('workbench');
  for (let i = 0; i < 8; i++) await tick();
  const rows = await scope(() => Job.find({ automationId: ruleId }).lean());
  assert.equal(rows.length, 4); assert.equal(calls, 4); assert(rows.every(row => row.status === 'ready'));
  assert.equal(rows.filter(row => row.sourceKind === 'mail').length, 1);
  assert(!JSON.stringify(rows).includes('prefer plain cartons'));
  assert.equal(await scope(() => Memory.countDocuments()), 0); assert.equal(await scope(() => models.DevelopmentLetter.countDocuments()), 0);
});

test('same-customer conflicts stay previews; explicit proposal uses original supervisor approval and is idempotent', async () => {
  await mail('For all repeat orders use neutral cartons.'); await mail('For all repeat orders use printed cartons.');
  await enable(); await tick();
  const row = (await job())!;
  const detail = await http('/agent/customer-memory-jobs/' + row.id);
  assert.equal(detail.candidates.length, 2); assert(detail.candidates.every((c: any) => c.needsChoice));
  assert.equal(await scope(() => Memory.countDocuments()), 0);
  await http('/agent/customer-memory-jobs/' + row.id, 'GET', undefined, foreign, 404);
  await http('/agent/customer-memory-jobs/' + row.id + '/proposals', 'POST', { candidate: 0 }, viewer, 403);
  const proposed = await http('/agent/customer-memory-jobs/' + row.id + '/proposals', 'POST', { candidate: 0 }, sales, 201);
  const repeated = await http('/agent/customer-memory-jobs/' + row.id + '/proposals', 'POST', { candidate: 0 }, sales, 201);
  assert.equal(repeated.proposal.id, proposed.proposal.id); assert.equal(repeated.replayed, true);
  const approve = () => http('/agent/controlled-actions/' + proposed.proposal.id + '/decision', 'POST', {
    decision: 'approve', proposalDigest: proposed.proposal.proposalDigest,
  }, manager);
  const approved = await Promise.all([approve(), approve(), approve()]);
  assert.equal(new Set(approved.map(row => row.resultId)).size, 1); assert.equal(await scope(() => Memory.countDocuments()), 1);
  assert.equal((await http('/agent/customer-memory-jobs/' + row.id + '/proposals', 'POST', { candidate: 0 }, sales, 201)).replayed, true);
  const frozen = JSON.parse(await readFile(join(__dirname, 'snapshots/customer-memory-automation.json'), 'utf8'));
  assert.deepEqual(Object.keys(detail).sort(), frozen.jobKeys);
  const stored = await scope(() => Job.findById(row._id).lean());
  assert(stored!.candidates.every(c => !('value' in c)));
  const memoryBefore = await scope(() => Memory.findOne({ customerId: buyer }).lean());
  await mail('For all future orders use compostable cartons.'); await tick('mail');
  assert.equal(seen.at(-1).sources.length, 2);
  assert(seen.at(-1).sources.some((source: any) => source.passages.some((passage: any) => passage.text.trim() === memoryBefore!.value)));
  assert.deepEqual(await scope(() => Memory.findOne({ customerId: buyer }).lean()), memoryBefore);
});

test('old IDs, late insertion, changed source versions and history beyond a scan page are eventually covered', async () => {
  await enable();
  for (let i = 0; i < 23; i++) await mail('For all orders we prefer paper cartons.');
  await tick('mail'); await tick('mail'); await tick('mail');
  assert.equal(await scope(() => Job.countDocuments()), 23);
  const late = await mail('For repeat orders neutral cartons are mandatory.', { _id: new Types.ObjectId('000000010000000000000001') });
  await tick('mail'); await tick('mail');
  assert(await scope(() => Job.exists({ sourceId: late._id })));
  await scope(() => mailModel.updateOne({ _id: late._id }, { $set: { text: 'For every shipment we now require recycled cartons.' } }));
  await tick('mail');
  assert.equal(await scope(() => Job.countDocuments({ sourceId: late._id })), 2);
});

test('concurrent workers invoke the model once and never combine different customers', async () => {
  await mail();
  const other = await scope(() => models.Customer.create({ organizationId: org, projectId: project, ownerId: owner, name: 'Another fictional buyer' }));
  await mail('Always use recycled cartons.', { customerId: other._id });
  await enable();
  let release!: () => void, entered!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; }), waiting = new Promise<void>(resolve => { entered = resolve; });
  model(async () => { entered(); await gate; });
  const first = tick(); await waiting;
  assert.equal(await worker.runCustomerMemoryAutomationCycle({ automationId: ruleId }), false);
  release(); await first;
  assert.equal(calls, 1); assert.equal(seen[0].sources.length, 1);
  model(); await tick(); assert.equal(calls, 2);
  assert.equal(await scope(() => Job.countDocuments({ status: 'ready' })), 2);
});

test('private sources remain private and edited references are invalidated on read', async () => {
  const incoming = await mail('For every order use neutral cartons.', { visibility: 'private' });
  await enable(); await tick();
  const row = (await job())!;
  assert.equal((await http('/agent/customer-memory-jobs/' + row.id)).candidates.length, 1);
  await http('/agent/customer-memory-jobs/' + row.id, 'GET', undefined, manager, 404);
  await http('/agent/customer-memory-jobs/' + row.id + '/proposals', 'POST', { candidate: 0 }, sales, 409);
  assert.equal(await scope(() => models.AgentAction.countDocuments({ toolName: 'controlled_sales_proposal', 'arguments.customerId': buyer })), 0);
  await scope(() => mailModel.updateOne({ _id: incoming._id }, { $set: { text: 'This order alone uses printed cartons.' } }));
  const stale = await http('/agent/customer-memory-jobs/' + row.id);
  assert.equal(stale.status, 'stale'); assert.equal(stale.candidates.length, 0);
  await http('/agent/customer-memory-jobs/' + row.id + '/proposals', 'POST', { candidate: 0 }, sales, 409);
});

test('source changes during model wait block the changed source and requeue unaffected members', async () => {
  const changed = await mail(); const intact = await mail('For all repeats use recycled cartons.');
  await enable();
  model(async () => { await scope(() => mailModel.updateOne({ _id: changed._id }, { $set: { text: 'Only this shipment may use printed cartons.' } })); });
  await tick();
  const rows = await scope(() => Job.find({ automationId: ruleId }).lean());
  assert.equal(rows.find(row => row.sourceId.equals(changed._id))!.status, 'blocked');
  assert.equal(rows.find(row => row.sourceId.equals(intact._id))!.status, 'queued');
  assert(rows.every(row => !row.resultGroupId && row.candidates.length === 0));
});

test('disabling automation while the model is working fences late results without writing memory', async () => {
  await mail(); await enable();
  model(async () => { await scope(() => service.saveCustomerMemoryAutomation({ enabled: false, expectedVersion: 1 }, actor)); });
  await tick();
  assert.equal((await job())!.status, 'queued'); assert.equal(await scope(() => Memory.countDocuments()), 0);
  assert.equal(await tick(), false);
});

test('customer transfer during model wait blocks publication and every later read', async () => {
  await mail(); await enable();
  model(async () => { await scope(() => models.Customer.updateOne({ _id: buyer }, { $set: { ownerId: colleagueId } })); });
  await tick();
  const row = (await job())!;
  assert.equal(row.status, 'blocked'); assert.equal(row.candidates.length, 0);
  await http('/agent/customer-memory-jobs/' + row.id, 'GET', undefined, sales, 404);
});

test('oversized batches split into full single sources without truncation; an oversized single source is blocked', async () => {
  await mail('A'.repeat(34_000)); await mail('B'.repeat(34_000)); await enable();
  model(undefined, '{"candidates":[]}');
  await tick(); assert.equal(calls, 0);
  assert.equal(await scope(() => Job.countDocuments({ errorCode: 'SINGLE_SOURCE_RETRY', attempts: 0 })), 2);
  await scope(() => Job.updateMany({}, { $set: { nextAttemptAt: new Date(0) } })); await tick();
  await scope(() => Job.updateMany({}, { $set: { nextAttemptAt: new Date(0) } })); await tick();
  assert.equal(calls, 2); assert(seen.every(data => data.sources.length === 1 && data.sources[0].passages[0].text.length === 34_000));
  await mail('C'.repeat(100_000)); await tick('mail');
  assert.equal(calls, 2); assert(await scope(() => Job.exists({ status: 'blocked', errorCode: 'INPUT_TOO_LARGE' })));
});

test('interrupted batches preserve all members; possible model calls stay uncertain until explicit reconciliation', async () => {
  await mail(); await mail('For all orders choose paper cartons.'); await enable();
  Provider.prototype.createTurn = async () => { calls++; throw new Error('fictional-provider-secret-no-output'); };
  await tick();
  const anchor = (await job())!;
  assert.equal(anchor.status, 'uncertain'); assert.equal(calls, 1);
  assert.equal(await scope(() => Job.countDocuments({ status: 'uncertain' })), 2);
  await tick(); assert.equal(calls, 1);
  await assert.rejects(() => scope(() => service.retryCustomerMemoryJob(anchor.id, { expectedVersion: anchor.version }, actor)), (error: any) => error.statusCode === 409);
  await scope(() => service.retryCustomerMemoryJob(anchor.id, { expectedVersion: anchor.version, acknowledgeUncertain: true }, actor));
  assert.equal(await scope(() => Job.countDocuments({ status: 'queued', resultGroupId: null, attempts: 1 })), 2);
  model(); await tick(); assert.equal(calls, 2);
  assert.equal(await scope(() => Job.countDocuments({ status: 'ready', attempts: 2 })), 2);
});

test('stale process lease before a model call resumes safely; a recorded start remains uncertain', async () => {
  const source = await mail(); const rule = await enable();
  const original = await scope(() => (import('../src/services/agent/customer-memory-source')).then(m => m.readCustomerMemorySource(buyer, 'mail', source.id, actor)));
  const data = { organizationId: org, projectId: project, userId: owner, customerId: buyer, automationId: rule._id,
    sourceKind: 'mail', sourceId: source._id, sourceFingerprint: original.fingerprint, status: 'running', lease: 'old-dead-worker',
    leaseUntil: new Date(0), startedAt: new Date(), attempts: 1 };
  await scope(() => Job.create(data));
  await tick(); assert.equal(calls, 1); assert.equal((await job())!.attempts, 1);
  await scope(() => Job.updateOne({}, { $set: { status: 'running', lease: 'old-dead-worker', leaseUntil: new Date(0), modelStartedAt: new Date() } }));
  await tick(); assert.equal((await job())!.status, 'uncertain'); assert.equal(calls, 1);
});

test('unavailable models wait without exhausting attempts; malformed settled responses have a finite retry budget', async () => {
  await mail(); await enable();
  const originalAvailable = Provider.prototype.isAvailable;
  Provider.prototype.isAvailable = () => false;
  try { await tick(); } finally { Provider.prototype.isAvailable = originalAvailable; }
  assert.equal((await job())!.attempts, 0); assert.equal((await job())!.errorCode, 'MODEL_UNAVAILABLE'); assert.equal(calls, 0);
  model(undefined, 'not-json');
  for (let i = 0; i < 4; i++) {
    await scope(() => Rule.updateOne({}, { $set: { nextModelAt: new Date(0) } }));
    await scope(() => Job.updateMany({}, { $set: { nextAttemptAt: new Date(0) } })); await tick();
  }
  const row = (await job())!;
  assert.equal(row.status, 'failed'); assert.equal(row.attempts, 3); assert.equal(calls, 3);
  await assert.rejects(() => scope(() => service.retryCustomerMemoryJob(row.id, { expectedVersion: row.version }, actor)), (error: any) => error.statusCode === 409);
});

test('global disable does no work and tenant indexes are registered with repeatable migration', async () => {
  await mail(); await enable(); runtime.AI_MEMORY_EXTRACTION_ENABLED = false;
  try { assert.equal(await tick(), false); await assert.rejects(() => scope(() => service.saveCustomerMemoryAutomation({ enabled: true, expectedVersion: 1 }, actor)), (e: any) => e.statusCode === 503); }
  finally { runtime.AI_MEMORY_EXTRACTION_ENABLED = true; }
  assert.equal(await scope(() => Job.countDocuments()), 0);
  assert(Rule.schema.path('organizationId')); assert(Job.schema.path('organizationId'));
  const indexes = await Job.collection.indexes();
  assert(indexes.some(row => row.name === 'memory_job_source_revision' && row.unique));
  assert(indexes.some(row => row.name === 'memory_job_due'));
});

test('exhausted original quota waits until the next UTC day; manual retry cannot bypass it', async () => {
  await mail(); await enable();
  // A temporary test database fixture only; no live quota or limit is changed.
  const today = new Date().toISOString().slice(0, 10);
  await scope(() => models.AgentQuotaBucket.updateOne({ projectId: project, userId: owner, day: today }, {
    $set: { requestCount: 100, totalTokens: 12345, reservedTokens: 0 },
  }, { upsert: true }));
  await tick();
  const row = (await job())!, rule = await scope(() => Rule.findById(ruleId));
  assert.equal(row.status, 'waiting_budget'); assert.equal(row.attempts, 0); assert.equal(calls, 0);
  assert.equal(rule!.nextModelAt.getUTCHours(), 0); assert(rule!.nextModelAt > new Date());
  await scope(() => service.retryCustomerMemoryJob(row.id, { expectedVersion: row.version }, actor));
  assert.equal((await scope(() => Rule.findById(ruleId)))!.nextModelAt.getTime(), rule!.nextModelAt.getTime());
  await tick(); assert.equal(calls, 0);
  const quota = await scope(() => models.AgentQuotaBucket.findOne({ projectId: project, userId: owner, day: today }).lean());
  assert.equal(quota!.requestCount, 100); assert.equal(quota!.totalTokens, 12345); assert.equal(quota!.reservedTokens, 0);
});
