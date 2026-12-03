import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer, type Server } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import type { AuthUser } from '../src/types/express';
import type { AgentProviderRequest } from '../src/services/agent/provider';

process.env.NODE_ENV = 'test'; process.env.AI_PROVIDER = 'mock'; process.env.MAIL_TRANSPORT = 'mock';
process.env.JWT_SECRET = 'reply-strategies-isolated-fictional-only';
process.env.ADMIN_PASSWORD = 'reply-strategies-isolated-password';
process.env.CORS_ORIGIN = 'http://127.0.0.1:5173';

let memory: MongoMemoryReplSet, http: Server, base: string;
let models: typeof import('../src/models');
let sets: typeof import('../src/models/InboundReplyStrategySet').InboundReplyStrategySet;
let run: typeof import('../src/models/tenant-context').runWithTenant;
let service: typeof import('../src/services/inbound-reply-strategies.service');
let actor: AuthUser, colleague: AuthUser, foreign: AuthUser;
let headers: Record<string, string>;
const own = <T>(fn: () => Promise<T>) => run({ organizationId: actor.organizationId! }, fn);
const requestKey = () => 'reply-' + new Types.ObjectId().toHexString();

before(async () => {
  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: process.env.MONGOMS_VERSION ?? '7.0.14' } });
  await mongoose.connect(memory.getUri('reply_strategies_only'));
  models = await import('../src/models'); ({ runWithTenant: run } = await import('../src/models/tenant-context'));
  ({ InboundReplyStrategySet: sets } = await import('../src/models/InboundReplyStrategySet'));
  service = await import('../src/services/inbound-reply-strategies.service');
  const org = await models.Organization.create({ name: 'Fictional reply strategy organization', slug: 'reply-strategies' });
  const other = await models.Organization.create({ name: 'Other fictional strategy organization', slug: 'reply-strategies-other' });
  const password = 'fictional-reply-strategy-login', passwordHash = await models.hashPassword(password);
  const make = async (organizationId: string, code: string) => {
    const project = await models.Project.create({ organizationId, code, slug: code.toLowerCase(), name: 'Fictional ' + code,
      companyName: 'Fictional company', mailProfileKey: 'default' });
    const user = await models.User.create({ organizationId, projectIds: [project._id], username: code + '-owner', passwordHash, role: 'user' });
    return { id: user.id, username: user.username, displayName: user.username, role: 'user', organizationId, projectId: project.id } as AuthUser;
  };
  actor = await run({ organizationId: org.id }, () => make(org.id, 'RPS1'));
  foreign = await run({ organizationId: other.id }, () => make(other.id, 'RPS2'));
  colleague = await own(async () => {
    const user = await models.User.create({ organizationId: org._id, projectIds: [actor.projectId], username: 'RPS-colleague', passwordHash, role: 'user' });
    return { ...actor, id: user.id, username: user.username };
  });
  await own(async () => {
    const migration = (await import('../src/migrations/037-inbound-reply-strategies')).inboundReplyStrategiesMigration;
    await migration.up(mongoose.connection); await migration.up(mongoose.connection);
    await Promise.all([sets.init(), models.AgentRun.init(), models.AgentQuotaBucket.init()]);
  });
  http = createServer((await import('../src/app')).createApp());
  await new Promise<void>(done => http.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(http.address() as import('node:net').AddressInfo).port}/api`;
  const response = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: actor.username, password }) });
  assert.equal(response.status, 200);
  const cookies = response.headers.getSetCookie().map(row => row.split(';')[0]);
  headers = { 'content-type': 'application/json', origin: process.env.CORS_ORIGIN!, cookie: cookies.join('; '),
    'x-csrf-token': cookies.find(row => row.startsWith('cdlm_csrf='))!.slice(10), 'x-project-id': actor.projectId! };
});

beforeEach(async () => own(async () => {
  await Promise.all([sets.deleteMany({}), models.AgentRun.deleteMany({}), models.AgentQuotaBucket.deleteMany({})]);
  await models.User.updateOne({ _id: actor.id }, { $set: { role: 'user', status: 'active', projectIds: [actor.projectId] } });
}));
after(async () => { http?.closeAllConnections(); if (http) await new Promise<void>(done => http.close(() => done())); await mongoose.disconnect(); await memory?.stop(); });

async function fixture(kind: 'mail' | 'channel' = 'mail') {
  const { MailMessage } = await import('../src/models/MailMessage');
  const { InboundSpecification } = await import('../src/models/InboundSpecification');
  const { previewInboundSpecifications } = await import('../src/services/inbox-specification-preview.service');
  const tag = new Types.ObjectId().toHexString();
  const buyer = await models.Customer.create({ projectId: actor.projectId, ownerId: actor.id, name: 'Fictional buyer',
    company: 'Fictional buyer company', email: `reply-${tag}@example.test`, interestedProducts: 'Carryall' });
  const text = 'Product: Carryall\nQuantity: 500 pcs\nArtwork is available. Packaging and shipping destination are not decided. Please suggest next steps.';
  let id: string;
  if (kind === 'mail') id = (await MailMessage.create({ projectId: actor.projectId, customerId: buyer._id,
    mailboxUserId: actor.id, visibility: 'private', dedupKey: 'reply-' + tag, threadId: 'reply-' + tag, subject: 'Next steps for the carryall', from: buyer.email, to: ['sales@example.test'], text, sentAt: new Date() })).id;
  else {
    const conversation = await models.ChannelConversation.create({ projectId: actor.projectId, customerId: buyer._id, ownerId: actor.id,
      channel: 'whatsapp', externalContactId: 'reply-' + tag, contactName: buyer.name, createdBy: actor.id });
    id = (await models.ChannelMessage.create({ projectId: actor.projectId, conversationId: conversation._id, customerId: buyer._id,
      channel: 'whatsapp', direction: 'inbound', text, sentAt: new Date() })).id;
  }
  const preview = await previewInboundSpecifications(kind, id, actor);
  await InboundSpecification.create({ projectId: actor.projectId, sourceKind: kind, sourceId: id, requestedBy: actor.id, status: 'ready', preview });
  return { kind, id, buyer, preview, text, key: requestKey() };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
function payload(request: AgentProviderRequest): any {
  const content = request.input[0].content as string | { text: string }[];
  return JSON.parse(typeof content === 'string' ? content : content[0].text);
}
async function scripted(options: { afterGeneration?: () => Promise<void>; distinct?: boolean; unavailable?: boolean;
  body?: string; proof?: boolean; malformed?: boolean; upstreamError?: boolean } = {}) {
  const provider = new (await import('../src/services/agent/mock-provider')).MockAgentProvider();
  Object.defineProperty(provider, 'name', { value: 'openai' });
  const calls: string[] = [];
  provider.createTurn = async request => {
    assert.deepEqual(request.tools, []);
    const data = payload(request), name = request.outputFormat?.type === 'json_schema' ? request.outputFormat.name : 'text';
    calls.push(name);
    let result: any;
    if (name === 'inbound_business_reply_strategies') {
      if (options.upstreamError) throw Error('Synthetic upstream error with sk-FICTIONAL-DO-NOT-LOG');
      await options.afterGeneration?.();
      const sourceId = data.evidence.find((source: any) => source.sourceId.startsWith('crm-record:inbound:')).sourceId;
      result = options.unavailable ? { status: 'unavailable', reason: 'Only a notice; no three useful directions', strategies: [] }
        : { status: 'ready', reason: '', strategies: [
          { key: 'A', title: '先核图稿', objective: '确认印刷要求', rationale: '买方已有图稿', nextStep: '请求图稿文件', tradeOff: '包装与运输仍待定', sourceIds: [sourceId], bodyText: options.body ?? 'Could you share the artwork file for review?' },
          { key: 'B', title: '先定包装', objective: '明确包装选择', rationale: '买方包装未定', nextStep: '询问包装偏好', tradeOff: '图稿仍待核对', sourceIds: [sourceId], bodyText: 'Would you prefer plain packaging or a printed carton for this request?' },
          { key: 'C', title: '先定运输基础', objective: '确认目的地', rationale: '买方目的地未定', nextStep: '询问收货地', tradeOff: '包装仍待定', sourceIds: [sourceId], bodyText: 'Could you confirm the destination?' },
        ] };
      if (options.malformed) result = { status: 'ready', reason: '', strategies: [] };
    } else if (name === 'inbound_reply_strategy_review') {
      result = { replyAppropriate: true, claimsAndBuyerRequirementsSupported: true,
        strategies: ['A', 'B', 'C'].map(key => ({ key, actionable: true, matchesBuyerConstraints: true, bodyFollowsPlan: true })),
        pairs: [['A', 'B'], ['A', 'C'], ['B', 'C']].map(([left, right]) => ({ left, right, differentBusinessDecision: options.distinct !== false })) };
    } else {
      assert(Array.isArray(data.segments));
      result = { checks: data.segments.map((segment: any) => {
        const source = data.evidence.find((source: any) => source.sourceId.startsWith('crm-record:inbound:'));
        return { id: segment.id, status: options.proof ? 'supported' : 'non_claim', reason: 'Synthetic technical verifier result',
          quotes: options.proof ? [{ sourceId: source.sourceId, quote: source.text, start: 0, end: Array.from(source.text).length }] : [] };
      }) };
    }
    return { text: JSON.stringify(result), output: [], toolCalls: [], usage: { inputTokens: 6, outputTokens: 4, totalTokens: 10 } };
  };
  return { provider, calls };
}
async function generate(f: Fixture, options: Parameters<typeof scripted>[0] = {}) {
  const model = await scripted(options);
  return { result: await service.generateInboundReplyStrategies(f.kind, f.id, { fingerprint: f.preview.fingerprint, requestKey: f.key }, actor, model.provider), model };
}
async function api(path: string, body?: unknown, expected = 200, auth = headers) {
  const response = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: auth,
    ...(body ? { body: JSON.stringify(body) } : {}) });
  const value = await response.json() as any;
  assert.equal(response.status, expected);
  return value.data;
}

test('three substantively checked proposals are encrypted, source bound, reusable and never write business records', async () => own(async () => {
  const f = await fixture(), before = { customers: await models.Customer.countDocuments({}), letters: await models.DevelopmentLetter.countDocuments({}) };
  const { result, model } = await generate(f);
  assert.equal(result.status, 'ready'); assert.equal(result.strategies.length, 3);
  assert(result.strategies.every(row => row.subject === 'Re: Next steps for the carryall'));
  assert.equal(model.calls.length, 5); assert.equal(model.calls.filter(name => name === 'inbound_business_reply_strategies').length, 1);
  const plain = await sets.findById(result.id); assert.equal(plain!.payload, undefined);
  const encrypted = await sets.findById(result.id).select('+payload'); assert(encrypted!.payload);
  assert(!JSON.stringify(encrypted!.toObject()).includes('Could you share the artwork'));
  const repeat = await service.generateInboundReplyStrategies(f.kind, f.id, { fingerprint: f.preview.fingerprint, requestKey: f.key }, actor, model.provider);
  assert.equal(repeat.id, result.id); assert.equal(model.calls.length, 5);
  assert.deepEqual({ customers: await models.Customer.countDocuments({}), letters: await models.DevelopmentLetter.countDocuments({}) }, before);
  const usage = await models.AgentRun.findById(encrypted!.runId); assert.equal(usage!.totalTokens, 50); assert.equal(usage!.status, 'completed');
}));

test('only tone or length differences fail the separate pairwise business review instead of becoming three ready drafts', async () => own(async () => {
  const { result, model } = await generate(await fixture(), { distinct: false });
  assert.equal(result.status, 'unavailable'); assert.deepEqual(result.strategies, []);
  assert.equal(result.errorCode, 'BUSINESS_STRATEGIES_NOT_DISTINCT_OR_SUPPORTED'); assert.equal(model.calls.length, 2);
}));

test('a notice or insufficient context is not padded with safe templates to claim readiness', async () => own(async () => {
  const { result, model } = await generate(await fixture(), { unavailable: true });
  assert.equal(result.status, 'unavailable'); assert.equal(result.strategies.length, 0); assert.equal(model.calls.length, 1);
}));

test('buyer requirements can be attributed exactly but cannot authorize a supplier promise even if the model says supported', async () => own(async () => {
  const buyer = await generate(await fixture(), { body: 'You requested 500 pcs.', proof: true });
  assert.equal(buyer.result.status, 'ready');
  const supplier = await generate(await fixture(), { body: 'We can supply 500 pcs.', proof: true });
  assert.equal(supplier.result.status, 'unavailable'); assert.equal(supplier.result.errorCode, 'REPLY_FACTS_NOT_VERIFIED');
  const invented = await generate(await fixture(), { body: 'You requested 1000000 pcs.', proof: true });
  assert.equal(invented.result.status, 'unavailable');
  const wrongUnit = await generate(await fixture(), { body: 'Your target budget is USD 500.', proof: true });
  assert.equal(wrongUnit.result.status, 'unavailable');
}));

test('concurrent identical requests share one generation and a request key cannot be reused for another source', async () => own(async () => {
  const f = await fixture(), model = await scripted({ afterGeneration: () => new Promise(done => setTimeout(done, 60)) });
  const results = await Promise.all([1, 2].map(() => service.generateInboundReplyStrategies(f.kind, f.id,
    { fingerprint: f.preview.fingerprint, requestKey: f.key }, actor, model.provider)));
  assert.equal(results[0].id, results[1].id); assert.equal(model.calls.filter(name => name === 'inbound_business_reply_strategies').length, 1);
  const other = await fixture();
  await assert.rejects(() => service.generateInboundReplyStrategies(other.kind, other.id, { fingerprint: other.preview.fingerprint, requestKey: f.key }, actor, model.provider));
}));

test('actual cookie HTTP reads and selection retain CSRF, versions, replay and the new frozen response only', async () => own(async () => {
  const f = await fixture(), { result } = await generate(f);
  const path = `/inbox/reply-strategies/${f.kind}/${f.id}`;
  const got = await api(path + '?requestKey=' + f.key);
  const frozen = JSON.parse(await readFile(join(__dirname, 'snapshots/reply-strategies.json'), 'utf8'));
  assert.deepEqual(Object.keys(got).sort(), frozen.resultKeys); assert.deepEqual(Object.keys(got.strategies[0]).sort(), frozen.strategyKeys);
  await api(path + `/${result.id}/select`, { key: 'A', expectedVersion: result.version }, 403, { ...headers, 'x-csrf-token': '' });
  const selected = await api(path + `/${result.id}/select`, { key: 'A', expectedVersion: result.version });
  assert.equal(selected.selected.key, 'A'); assert.equal(selected.replayed, false);
  const repeat = await api(path + `/${result.id}/select`, { key: 'A', expectedVersion: result.version });
  assert.equal(repeat.replayed, true); assert.equal(repeat.version, selected.version);
  await api(path + `/${result.id}/select`, { key: 'B', expectedVersion: result.version }, 409);
  assert.equal(await models.DevelopmentLetter.countDocuments({ customerId: f.buyer._id }), 0);
}));

test('the actual generation endpoint fails honestly with the default mock and does not claim a formal-model pass', async () => own(async () => {
  const f = await fixture();
  await api(`/inbox/reply-strategies/${f.kind}/${f.id}`, { fingerprint: f.preview.fingerprint, requestKey: f.key }, 503);
  const row = await sets.findOne({ requestKey: f.key }); assert.equal(row!.status, 'failed');
  assert.equal(await models.AgentRun.countDocuments({ workflowId: row!._id }), 0);
}));

test('private mail, another project and another organization cannot disclose a saved strategy', async () => own(async () => {
  const f = await fixture(); await generate(f);
  await assert.rejects(() => service.getInboundReplyStrategies(f.kind, f.id, f.key, colleague));
  await run({ organizationId: foreign.organizationId! }, async () => {
    await assert.rejects(() => service.getInboundReplyStrategies(f.kind, f.id, f.key, foreign));
  });
  await assert.rejects(() => service.getInboundReplyStrategies(f.kind, f.id, f.key, { ...actor, projectId: foreign.projectId }));
}));

test('mail edits, customer profile changes and transfers invalidate old ready results', async () => own(async () => {
  const f = await fixture(); await generate(f);
  const { MailMessage } = await import('../src/models/MailMessage');
  await MailMessage.updateOne({ _id: f.id }, { $set: { text: f.text + '\nDo not use printed packaging.' } });
  await assert.rejects(() => service.getInboundReplyStrategies(f.kind, f.id, f.key, actor));
  const g = await fixture(); await generate(g);
  await models.Customer.updateOne({ _id: g.buyer._id }, { $set: { company: 'Changed fictional company' } });
  await assert.rejects(() => service.getInboundReplyStrategies(g.kind, g.id, g.key, actor));
  await models.Customer.updateOne({ _id: g.buyer._id }, { $set: { ownerId: colleague.id } });
  await assert.rejects(() => service.getInboundReplyStrategies(g.kind, g.id, g.key, actor));
}));

test('a disabled actor while the model waits cannot publish late suggestions and known returned usage is retained', async () => own(async () => {
  const f = await fixture();
  await assert.rejects(() => generate(f, { afterGeneration: async () => { await models.User.updateOne({ _id: actor.id }, { $set: { status: 'disabled' } }); } }));
  const row = await sets.findOne({ requestKey: f.key }); assert.equal(row!.status, 'failed');
  const usage = await models.AgentRun.findById(row!.runId); assert.equal(usage!.totalTokens, 10); assert.equal(usage!.status, 'failed');
}));

test('invalid output is not retried into success and an upstream unknown result is not automatically reissued', async () => own(async () => {
  const f = await fixture(); await assert.rejects(() => generate(f, { malformed: true }));
  assert.equal((await sets.findOne({ requestKey: f.key }))!.status, 'failed');
  const g = await fixture(), model = await scripted({ upstreamError: true });
  await assert.rejects(() => service.generateInboundReplyStrategies(g.kind, g.id, { fingerprint: g.preview.fingerprint, requestKey: g.key }, actor, model.provider),
    error => error instanceof Error && !error.message.includes('sk-FICTIONAL'));
  const row = await sets.findOne({ requestKey: g.key }); assert.equal(row!.status, 'uncertain');
  const repeat = await service.generateInboundReplyStrategies(g.kind, g.id, { fingerprint: g.preview.fingerprint, requestKey: g.key }, actor, model.provider);
  assert.equal(repeat.status, 'uncertain'); assert.equal(model.calls.length, 1);
}));

test('the original daily model cap is preserved without a model call or business write', async () => own(async () => {
  const f = await fixture(), model = await scripted();
  await models.AgentQuotaBucket.create({ projectId: actor.projectId, userId: actor.id, day: new Date().toISOString().slice(0, 10), requestCount: 100, reservedTokens: 0 });
  await assert.rejects(() => service.generateInboundReplyStrategies(f.kind, f.id, { fingerprint: f.preview.fingerprint, requestKey: f.key }, actor, model.provider));
  assert.equal(model.calls.length, 0);
  const bucket = await models.AgentQuotaBucket.findOne({ userId: actor.id }); assert.equal(bucket!.requestCount, 100); assert.equal(bucket!.reservedTokens, 0);
}));

test('ciphertext cannot be swapped to another user source and expired running sets cannot silently regenerate', async () => own(async () => {
  const f = await fixture(), g = await fixture(); const a = await generate(f), b = await generate(g);
  assert.equal(a.result.status, 'ready'); assert.equal(b.result.status, 'ready');
  const first = await sets.findById(a.result.id).select('+payload');
  await sets.updateOne({ _id: b.result.id }, { $set: { payload: first!.payload } });
  await assert.rejects(() => service.getInboundReplyStrategies(g.kind, g.id, g.key, actor));
  await sets.updateOne({ _id: a.result.id }, { $set: { status: 'generating', leaseUntil: new Date(0) } });
  const read = await service.getInboundReplyStrategies(f.kind, f.id, f.key, actor); assert.equal(read.status, 'uncertain'); assert.equal(read.strategies.length, 0);
}));

test('direct WhatsApp sources use the same safeguards and keep their own source identity', async () => own(async () => {
  const f = await fixture('channel'), { result } = await generate(f);
  assert.equal(result.status, 'ready'); assert.equal(result.source.kind, 'channel'); assert.equal(result.source.id, f.id);
  assert.equal(await models.ChannelMessage.countDocuments({ customerId: f.buyer._id, direction: 'outbound' }), 0);
}));

test('a changed source while the model waits discards the late response before review or publication', async () => own(async () => {
  const f = await fixture(), { MailMessage } = await import('../src/models/MailMessage');
  const model = await scripted({ afterGeneration: async () => { await MailMessage.updateOne({ _id: f.id }, { $set: { text: f.text + '\nOnly plain packaging is accepted.' } }); } });
  await assert.rejects(() => service.generateInboundReplyStrategies(f.kind, f.id, { fingerprint: f.preview.fingerprint, requestKey: f.key }, actor, model.provider));
  assert.equal(model.calls.length, 1); assert.equal((await sets.findOne({ requestKey: f.key }))!.status, 'failed');
}));

test('incomplete or unreviewed attachment evidence never reaches the model or becomes three ready strategies', async () => own(async () => {
  const f = await fixture(), { InboundSpecification } = await import('../src/models/InboundSpecification');
  const { inboundComparisonIdentity } = await import('../src/services/inbox-specification-preview.service');
  const { sealInboundComparison } = await import('../src/services/inbound-comparison-context.service');
  const job = (await InboundSpecification.findOne({ sourceId: f.id }))!, identity = await inboundComparisonIdentity(f.kind, f.id, actor);
  await InboundSpecification.updateOne({ _id: job._id }, { $set: { comparisonContext: sealInboundComparison(actor.organizationId!, actor.projectId!, f.kind, f.id,
    f.preview.fingerprint, job.id, { fingerprint: identity.fingerprint, complete: false, retryable: false,
      issues: ['attachment_partial'], sources: [{ id: 'incomplete', title: 'Fictional attachment', text: 'Partial text only', reviewRequired: true }] }) } });
  const model = await scripted();
  await assert.rejects(() => service.generateInboundReplyStrategies(f.kind, f.id, { fingerprint: f.preview.fingerprint, requestKey: f.key }, actor, model.provider));
  assert.equal(model.calls.length, 0); assert.equal(await sets.countDocuments({ requestKey: f.key }), 0);
}));

test('a read-only account cannot generate or select while tenant indexes remain scoped', async () => own(async () => {
  const f = await fixture(), { result } = await generate(f);
  await models.User.updateOne({ _id: actor.id }, { $set: { role: 'viewer' } });
  const viewer: AuthUser = { ...actor, role: 'viewer' }, model = await scripted();
  await assert.rejects(() => service.generateInboundReplyStrategies(f.kind, f.id, { fingerprint: f.preview.fingerprint, requestKey: requestKey() }, viewer, model.provider));
  await assert.rejects(() => service.selectInboundReplyStrategy(f.kind, f.id, result.id, { key: 'A', expectedVersion: result.version }, viewer));
  assert.equal(model.calls.length, 0);
  assert(sets.schema.path('organizationId'));
  assert((await sets.collection.indexes()).some(index => index.name === 'reply_strategy_request' && index.unique === true && index.key.organizationId === 1));
}));
