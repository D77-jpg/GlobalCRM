import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createServer, type Server } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.AI_PROVIDER = 'mock';
process.env.MAIL_TRANSPORT = 'mock';
process.env.JWT_SECRET = 'similar-deals-fictional-isolated-only';
process.env.ADMIN_PASSWORD = 'similar-deals-fictional-isolated-admin';

let memory: MongoMemoryReplSet, app: Server, origin: string;
let models: typeof import('../src/models');
let run: typeof import('../src/models/tenant-context').runWithTenant;
let actor: import('../src/types/express').AuthUser;
let otherActor: typeof actor;
let headers: Record<string, string>;
let orgId: string, projectId: string, otherProjectId: string, foreignOrgId: string, foreignProjectId: string;

before(async () => {
  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: process.env.MONGOMS_VERSION ?? '7.0.14' } });
  await mongoose.connect(memory.getUri('fictional_similar_deals'));
  models = await import('../src/models');
  ({ runWithTenant: run } = await import('../src/models/tenant-context'));
  const org = await models.Organization.create({ name: 'Fictional similarity organization', slug: 'similarity-fictional' });
  const foreign = await models.Organization.create({ name: 'Foreign fictional organization', slug: 'similarity-foreign' });
  orgId = org.id; foreignOrgId = foreign.id;
  const makeProject = (organizationId: string, code: string) => models.Project.create({ organizationId, code, slug: code.toLowerCase(),
    name: 'Fictional ' + code, companyName: 'Fictional only', mailProfileKey: 'default' });
  projectId = (await makeProject(orgId, 'SM1')).id; otherProjectId = (await makeProject(orgId, 'SM2')).id;
  foreignProjectId = (await makeProject(foreignOrgId, 'SM3')).id;
  const password = 'similarity-isolated-login-only';
  const passwordHash = await models.hashPassword(password);
  const owner = await models.User.create({ organizationId: orgId, projectIds: [projectId], username: 'similar-owner', role: 'user', passwordHash });
  const other = await models.User.create({ organizationId: orgId, projectIds: [projectId], username: 'similar-colleague', role: 'user', passwordHash });
  actor = { id: owner.id, role: 'user', username: owner.username, displayName: owner.username, organizationId: orgId, projectId };
  otherActor = { ...actor, id: other.id, username: other.username };
  const { createApp } = await import('../src/app');
  app = createServer(createApp()).listen(0, '127.0.0.1'); await once(app, 'listening');
  origin = `http://127.0.0.1:${(app.address() as import('node:net').AddressInfo).port}/api`;
  const response = await fetch(origin + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: owner.username, password }) });
  assert.equal(response.status, 200);
  const cookies = response.headers.getSetCookie().map(cookie => cookie.split(';')[0]);
  headers = { 'content-type': 'application/json', cookie: cookies.join('; '), 'x-project-id': projectId,
    'x-csrf-token': cookies.find(cookie => cookie.startsWith('cdlm_csrf='))!.slice(10) };
});

beforeEach(async () => {
  const { MailMessage } = await import('../src/models/MailMessage');
  const { InboundSpecification } = await import('../src/models/InboundSpecification');
  await Promise.all([models.Quotation.deleteMany({}), models.Customer.deleteMany({}), MailMessage.deleteMany({}), InboundSpecification.deleteMany({})]);
  await models.User.updateOne({ _id: actor.id }, { $set: { role: 'user', status: 'active', projectIds: [projectId] } });
  await models.Project.updateOne({ _id: projectId }, { $unset: { salesTeams: 1 } });
});
after(async () => { app?.closeAllConnections(); if (app) await new Promise<void>(resolve => app.close(() => resolve())); await mongoose.disconnect(); await memory?.stop(); });

async function fixture() {
  const { MailMessage } = await import('../src/models/MailMessage');
  const { InboundSpecification } = await import('../src/models/InboundSpecification');
  const { previewInboundSpecifications } = await import('../src/services/inbox-specification-preview.service');
  return run({ organizationId: orgId }, async () => {
    const unique = new Types.ObjectId().toString();
    const buyer = await models.Customer.create({ organizationId: orgId, projectId, ownerId: actor.id, name: 'Fictional current buyer', email: `request-${unique}@example.test` });
    const historical = await models.Customer.create({ organizationId: orgId, projectId, ownerId: actor.id, name: 'Fictional history buyer', email: `historical-${unique}@example.test` });
    const mail = await MailMessage.create({ projectId, customerId: buyer._id, mailboxUserId: actor.id, visibility: 'private', dedupKey: 'request-' + buyer.id,
      threadId: 'request-' + buyer.id, subject: 'Fictional product inquiry', from: 'buyer@example.test', to: ['sales@example.test'], sentAt: new Date(),
      text: 'Product: Canvas carryall\nMaterial: Cotton\nQuantity: 700 pcs\nSize: 30 x 40 cm' });
    const quote = await models.Quotation.create({ projectId, customerId: historical._id, quotationNo: 'SIMILAR-' + unique.toUpperCase(), title: 'Fictional accepted quote', status: 'accepted', currency: 'USD',
      notes: 'PRIVATE-NOTES-CANARY', paymentTerms: 'PRIVATE-TERMS-CANARY', items: [{ productName: 'Cotton shopping tote', model: '30 x 40 cm', quantity: 600, unitPrice: 2.71 }], totalAmount: 1626 });
    const preview = await previewInboundSpecifications('mail', mail.id, actor);
    await InboundSpecification.create({ projectId, sourceKind: 'mail', sourceId: mail._id, requestedBy: actor.id, status: 'ready', preview });
    return { buyer, historical, mail, quote, preview };
  });
}

async function scripted(afterPlan?: (input: any) => Promise<void> | void, selection?: (input: any) => unknown, phrases = ['shopping tote', 'carryall', '购物袋']) {
  const { MockAgentProvider } = await import('../src/services/agent/mock-provider');
  const provider = new MockAgentProvider();
  Object.defineProperty(provider, 'name', { value: 'isolated-scripted-provider' });
  provider.createTurn = async request => {
    assert.equal(request.outputFormat?.type, 'json_schema'); assert.deepEqual(request.tools, []);
    const input = JSON.parse(String(request.input[0].content));
    assert(JSON.stringify(input).length <= 24000);
    const query = request.outputFormat?.type === 'json_schema' && request.outputFormat.name === 'similar_deal_queries';
    if (!query) {
      const text = JSON.stringify(input);
      for (const forbidden of ['PRIVATE-NOTES-CANARY', 'PRIVATE-TERMS-CANARY', '2.71', 'example.test', 'Fictional history buyer']) assert(!text.includes(forbidden));
      for (const candidate of input.candidates) assert.deepEqual(Object.keys(candidate).sort(), ['candidate', 'colorSpec', 'model', 'product']);
      await afterPlan?.(input);
    }
    const result = query ? { plans: [{ requestLine: 0, phrases }] }
      : selection?.(input) ?? { matches: input.candidates.map((candidate: any) => ({ requestLine: 0, candidate: candidate.candidate, relation: 'same_product' })).slice(0, 20) };
    return { text: JSON.stringify(result), output: [], toolCalls: [], usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
  };
  return provider;
}

async function find(f: Awaited<ReturnType<typeof fixture>>, provider?: Awaited<ReturnType<typeof scripted>>) {
  const { findInboundSimilarDeals } = await import('../src/services/inbound-similar-deals.service');
  return run({ organizationId: orgId }, () => findInboundSimilarDeals('mail', f.mail.id, f.preview.fingerprint, actor, provider));
}

test('real HTTP rejects anonymous, changed fingerprint, foreign project and extra client facts; mock is explicitly unavailable', async () => {
  const f = await fixture(), url = origin + `/inbox/specifications/mail/${f.mail.id}/similar-deals`;
  const body = JSON.stringify({ fingerprint: f.preview.fingerprint });
  assert.equal((await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status, 401);
  assert.equal((await fetch(url, { method: 'POST', headers, body: JSON.stringify({ fingerprint: '0'.repeat(64) }) })).status, 409);
  assert.equal((await fetch(url, { method: 'POST', headers: { ...headers, 'x-project-id': otherProjectId }, body })).status, 404);
  assert.equal((await fetch(url, { method: 'POST', headers, body: JSON.stringify({ fingerprint: f.preview.fingerprint, product: 'client injection' }) })).status, 422);
  const response = await fetch(url, { method: 'POST', headers, body }); assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual((await response.json()).data, { status: 'unavailable', sourceFingerprint: f.preview.fingerprint, matches: [],
    coverage: { matchingQuotations: 0, examinedItems: 0, limited: false }, issues: ['model_unavailable'] });
});

test('semantic selection may reference another visible customer, but all facts come from the exact accepted quotation', async () => {
  const f = await fixture(), result = await find(f, await scripted());
  assert.equal(result.status, 'ready'); assert.equal(result.matches.length, 1);
  assert.deepEqual(result.matches[0], { quotationId: f.quote.id, quotationNo: f.quote.quotationNo, version: 1, customerId: f.historical.id,
    itemIndex: 0, product: 'Cotton shopping tote', model: '30 x 40 cm', colorSpec: undefined, quantity: 600, unitPrice: 2.71, currency: 'USD',
    requestLine: 0, requestedProduct: 'Canvas carryall', relation: 'same_product' });
  assert.deepEqual(f.preview.history, [], 'legacy same-customer history is not repurposed');
  assert.deepEqual(Object.keys(result).sort(), ['coverage', 'issues', 'matches', 'sourceFingerprint', 'status']);
  const frozen = JSON.parse(await readFile(join(__dirname, 'contracts/inbound-similar-deals-v1.json'), 'utf8'));
  const wire = JSON.parse(JSON.stringify(result));
  assert.deepEqual(Object.keys(wire).sort(), frozen.responseFields);
  assert.deepEqual(Object.keys(wire.coverage).sort(), frozen.coverageFields);
  assert(frozen.matchRequiredFields.every((field: string) => field in wire.matches[0]));
  assert(Object.keys(wire.matches[0]).every(field => [...frozen.matchRequiredFields, ...frozen.matchOptionalFields].includes(field)));
});

test('compound search phrases recall interleaved product names before semantic comparison', async () => {
  const f = await fixture();
  const result = await find(f, await scripted(undefined, undefined, ['cotton tote bag']));
  assert.equal(result.matches[0]?.quotationId, f.quote.id, 'Cotton shopping tote must not require a literal cotton tote bag substring');
});

test('relevant older products survive newer generic-word matches at the candidate limit', async () => {
  const f = await fixture();
  await run({ organizationId: orgId }, async () => {
    for (let n = 0; n < 100; n++) await models.Quotation.create({ projectId, customerId: f.historical._id, quotationNo: 'RECENT-GENERIC-' + n,
      title: 'Fictional noisy catalog', status: 'accepted', currency: 'USD', items: [{ productName: 'Cotton table cloth ' + n, quantity: 600, unitPrice: 2 }], totalAmount: 1200 });
  });
  const result = await find(f, await scripted(input => { assert.equal(input.candidates[0].product, 'Cotton shopping tote'); },
    () => ({ matches: [{ requestLine: 0, candidate: 0, relation: 'same_product' }] }), ['cotton tote bag']));
  assert.equal(result.matches[0].quotationId, f.quote.id); assert.equal(result.status, 'partial'); assert(result.coverage.limited);
});

test('private, recycled, unaccepted, pending-price, foreign-project and foreign-organization rows never reach the model', async () => {
  const f = await fixture();
  for (const kind of ['private', 'archived', 'draft', 'price', 'project', 'organization']) {
    const organizationId = kind === 'organization' ? foreignOrgId : orgId;
    const project = kind === 'organization' ? foreignProjectId : kind === 'project' ? otherProjectId : projectId;
    await run({ organizationId }, async () => {
      const customer = await models.Customer.create({ projectId: project, organizationId, ownerId: kind === 'private' ? otherActor.id : actor.id,
        name: 'Excluded ' + kind, email: `${kind}@example.test`, ...(kind === 'archived' ? { archivedAt: new Date() } : {}) });
      await models.Quotation.create({ projectId: project, customerId: customer._id, quotationNo: 'EXCLUDE-' + kind.toUpperCase(), title: 'Do not disclose',
        status: kind === 'draft' ? 'draft' : 'accepted', currency: 'USD', items: [{ productName: 'Shopping tote ' + kind,
          ...(kind === 'price' ? { pricingStatus: 'pending' } : {}), quantity: 800, unitPrice: 3 }], totalAmount: 2400 });
    });
  }
  let sent: string[] = [];
  const result = await find(f, await scripted(input => { sent = input.candidates.map((candidate: any) => candidate.product); }));
  assert.deepEqual(sent, ['Cotton shopping tote']); assert.equal(result.matches.length, 1);
});

test('model cannot select an invented row, request line or duplicate to manufacture facts', async () => {
  const f = await fixture();
  const result = await find(f, await scripted(undefined, () => ({ matches: [
    { requestLine: 99, candidate: 0, relation: 'same_product' }, { requestLine: 0, candidate: 999, relation: 'alternative' },
    { requestLine: 0, candidate: 0, relation: 'variant' }, { requestLine: 0, candidate: 0, relation: 'variant' },
  ] })));
  assert.equal(result.status, 'partial'); assert.deepEqual(result.issues, ['invalid_model_reference']); assert.equal(result.matches.length, 1);
  const malformed = await find(f, await scripted(undefined, () => ({ matches: [{ requestLine: 0, candidate: 0, relation: 'same_product', unitPrice: 0.01 }] })));
  assert.equal(malformed.status, 'unavailable'); assert.deepEqual(malformed.matches, []);
});

test('withdrawn, edited, moved or legacy-edited quotation is discarded after the model wait', async () => {
  for (const mutation of ['withdraw', 'version', 'legacy-price', 'move']) {
    const f = await fixture();
    const result = await find(f, await scripted(async () => {
      const updates = mutation === 'withdraw' ? { status: 'draft' } : mutation === 'version' ? { version: 2 }
        : mutation === 'legacy-price' ? { 'items.0.unitPrice': 99 } : { customerId: f.buyer._id };
      await models.Quotation.updateOne({ _id: f.quote._id }, { $set: updates });
    }, () => ({ matches: [{ requestLine: 0, candidate: 0, relation: 'same_product' }] })));
    assert.equal(result.status, 'partial', mutation); assert(result.issues.includes('history_changed'), mutation); assert.deepEqual(result.matches, [], mutation);
    await models.Quotation.deleteMany({});
  }
});

test('customer reassignment or recycling while matching removes the historical reference', async () => {
  for (const change of [{ ownerId: new Types.ObjectId() }, { archivedAt: new Date() }]) {
    const f = await fixture();
    const result = await find(f, await scripted(async () => { await models.Customer.updateOne({ _id: f.historical._id }, { $set: change }); },
      () => ({ matches: [{ requestLine: 0, candidate: 0, relation: 'same_product' }] })));
    assert.deepEqual(result.matches, []); assert(result.issues.includes('history_changed'));
    await models.Quotation.deleteMany({});
  }
});

test('existing team-lead quotation access is honored and revoked team scope is rechecked', async () => {
  const f = await fixture();
  await run({ organizationId: orgId }, async () => {
    await models.Customer.updateOne({ _id: f.historical._id }, { $set: { ownerId: otherActor.id } });
    await models.Project.updateOne({ _id: projectId }, { $set: { salesTeams: [{ name: 'Fictional sales team', leadId: actor.id, memberIds: [otherActor.id] }] } });
  });
  assert.equal((await find(f, await scripted())).matches[0].quotationId, f.quote.id);
  const result = await find(f, await scripted(async () => { await models.Project.updateOne({ _id: projectId }, { $unset: { salesTeams: 1 } }); }));
  assert.deepEqual(result.matches, []); assert(result.issues.includes('history_changed'));
});

test('source text changes or account disable during matching rejects the whole stale result', async () => {
  const f = await fixture();
  const { MailMessage } = await import('../src/models/MailMessage');
  await assert.rejects(find(f, await scripted(async () => { await MailMessage.updateOne({ _id: f.mail._id }, { $set: { text: 'Product: Changed need' } }); })),
    (error: any) => error.statusCode === 409);
  const next = await fixture();
  await assert.rejects(find(next, await scripted(async () => { await models.User.updateOne({ _id: actor.id }, { $set: { status: 'disabled' } }); })),
    (error: any) => error.statusCode === 404);
});

test('candidate cap is explicit rather than a false claim of complete historical search', async () => {
  const f = await fixture();
  await run({ organizationId: orgId }, async () => {
    for (let n = 0; n < 81; n++) await models.Quotation.create({ projectId, customerId: f.historical._id, quotationNo: 'CAP-' + n,
      title: 'Fictional scale fixture', status: 'accepted', currency: 'USD', items: [{ productName: 'Shopping tote ' + n, quantity: 600, unitPrice: 2 }], totalAmount: 1200 });
  });
  const result = await find(f, await scripted());
  assert.equal(result.status, 'partial'); assert.equal(result.coverage.matchingQuotations, 82);
  assert.equal(result.coverage.examinedItems, 80); assert.equal(result.coverage.limited, true);
  assert(result.issues.includes('candidate_limit')); assert.equal(result.matches.length, 5);
});

test('matching does not write business records or change the legacy specification preview', async () => {
  const f = await fixture();
  const { InboundSpecification } = await import('../src/models/InboundSpecification');
  const before = await run({ organizationId: orgId }, () => InboundSpecification.findOne({ sourceId: f.mail._id }).lean());
  const count = await models.CustomerRfq.countDocuments({}); const quotations = await models.Quotation.countDocuments({});
  await find(f, await scripted());
  const after = await run({ organizationId: orgId }, () => InboundSpecification.findOne({ sourceId: f.mail._id }).lean());
  assert.deepEqual(after, before); assert.equal(await models.CustomerRfq.countDocuments({}), count); assert.equal(await models.Quotation.countDocuments({}), quotations);
});
