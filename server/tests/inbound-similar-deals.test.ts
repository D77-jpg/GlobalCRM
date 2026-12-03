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

async function fixture(extraText = '') {
  const { MailMessage } = await import('../src/models/MailMessage');
  const { InboundSpecification } = await import('../src/models/InboundSpecification');
  const { previewInboundSpecifications } = await import('../src/services/inbox-specification-preview.service');
  return run({ organizationId: orgId }, async () => {
    const unique = new Types.ObjectId().toString();
    const buyer = await models.Customer.create({ organizationId: orgId, projectId, ownerId: actor.id, name: 'Fictional current buyer', email: `request-${unique}@example.test` });
    const historical = await models.Customer.create({ organizationId: orgId, projectId, ownerId: actor.id, name: 'Fictional history buyer', email: `historical-${unique}@example.test` });
    const mail = await MailMessage.create({ projectId, customerId: buyer._id, mailboxUserId: actor.id, visibility: 'private', dedupKey: 'request-' + buyer.id,
      threadId: 'request-' + buyer.id, subject: 'Fictional product inquiry', from: 'buyer@example.test', to: ['sales@example.test'], sentAt: new Date(),
      text: 'Product: Canvas carryall\nMaterial: Cotton\nQuantity: 700 pcs\nSize: 30 x 40 cm' + extraText });
    const quote = await models.Quotation.create({ projectId, customerId: historical._id, quotationNo: 'SIMILAR-' + unique.toUpperCase(), title: 'Fictional accepted quote', status: 'accepted', currency: 'USD',
      notes: 'PRIVATE-NOTES-CANARY', paymentTerms: 'PRIVATE-TERMS-CANARY', items: [{ productName: 'Cotton shopping tote', model: '30 x 40 cm', quantity: 600, unitPrice: 2.71 }], totalAmount: 1626 });
    const preview = await previewInboundSpecifications('mail', mail.id, actor);
    await InboundSpecification.create({ projectId, sourceKind: 'mail', sourceId: mail._id, requestedBy: actor.id, status: 'ready', preview });
    return { buyer, historical, mail, quote, preview };
  });
}

async function scripted(afterPlan?: (input: any) => Promise<void> | void, selection?: (input: any) => unknown, phrases = ['shopping tote', 'carryall', '购物袋'],
  plans?: { requestLine: number; phrases: string[]; disposition: 'confirmed'; exclusion: null }[]) {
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
    const result = query ? { plans: plans ?? [{ requestLine: 0, phrases, disposition: 'confirmed', exclusion: null }] }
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

test('a crowded first product cannot remove a second requested product from the unchanged 80-item review budget', async () => {
  const f = await fixture('\n\nProduct: Jar divider\nMaterial: Pulp\nQuantity: 900 pcs\nSize: 12 x 15 cm');
  assert.equal(f.preview.rfqLines.length, 2, 'the real source preview must contain both requests');
  const second = await run({ organizationId: orgId }, async () => {
    const target = await models.Quotation.create({ projectId, customerId: f.historical.id, quotationNo: 'COVERAGE-SECOND',
      title: 'Fictional second product', status: 'accepted', currency: 'USD', items: [{ productName: 'Pulp jar divider', quantity: 900, unitPrice: 3 }], totalAmount: 2700,
      createdAt: new Date('2024-01-01'), updatedAt: new Date('2024-01-01') });
    await models.Quotation.insertMany(Array.from({ length: 90 }, (_, n) => ({ projectId, customerId: f.historical.id, quotationNo: 'COVERAGE-FIRST-' + n,
      title: 'Fictional crowded product', status: 'accepted', currency: 'USD', items: [{ productName: 'Canvas shopping tote carryall ' + n, quantity: 700, unitPrice: 3 }], totalAmount: 2100 })));
    return target;
  });
  let sent: any[] = [];
  const result = await find(f, await scripted(input => { sent = input.candidates; }, input => ({ matches: input.candidates
    .filter((row: any) => row.product === 'Pulp jar divider').map((row: any) => ({ requestLine: 1, candidate: row.candidate, relation: 'same_product' })) }), [], [
    { requestLine: 0, phrases: ['canvas', 'shopping tote', 'carryall'], disposition: 'confirmed', exclusion: null },
    { requestLine: 1, phrases: ['jar divider'], disposition: 'confirmed', exclusion: null },
  ]));
  assert(sent.some(row => row.product === 'Pulp jar divider'), 'the second request must reach the semantic review');
  assert.equal(result.coverage.examinedItems, 80); assert.equal(result.coverage.matchingQuotations, 92);
  assert.equal(result.coverage.limited, true); assert.equal(result.status, 'partial'); assert(result.issues.includes('candidate_limit'));
  assert.equal(result.matches[0]?.quotationId, second.id); assert.equal(result.matches[0]?.requestLine, 1);
});

test('overlapping product queries do not duplicate historical rows or falsely consume the shared candidate budget', async () => {
  const f = await fixture('\n\nProduct: Shoulder carryall\nMaterial: Cotton\nQuantity: 950 pcs');
  assert.equal(f.preview.rfqLines.length, 2);
  let sent: any[] = [];
  const result = await find(f, await scripted(input => { sent = input.candidates; }, () => ({ matches: [
    { requestLine: 0, candidate: 0, relation: 'variant' }, { requestLine: 1, candidate: 0, relation: 'variant' },
  ] }), [], [0, 1].map(requestLine => ({ requestLine, phrases: ['shopping tote'], disposition: 'confirmed' as const, exclusion: null }))));
  assert.equal(sent.length, 1); assert.equal(result.coverage.examinedItems, 1); assert.equal(result.coverage.limited, false);
  assert.equal(result.status, 'ready'); assert.equal(result.matches.length, 2);
  assert(result.matches.every(row => row.quotationId === f.quote.id));
});

test('projecting a selected history item preserves its original quotation line and exact commercial facts', async () => {
  const f = await fixture();
  await run({ organizationId: orgId }, () => models.Quotation.updateOne({ _id: f.quote.id }, { $set: { items: [
    { productName: 'Unrelated ceramic mug', quantity: 19, unitPrice: 49.9 },
    { productName: 'Cotton shopping tote', model: '30 x 40 cm', colorSpec: 'Natural', quantity: 600, unitPrice: 2.71 },
  ] } }));
  const before = await models.Quotation.findById(f.quote.id).lean();
  const result = await find(f, await scripted());
  assert.equal(result.status, 'ready'); assert.equal(result.coverage.examinedItems, 1); assert.equal(result.matches.length, 1);
  assert.equal(result.matches[0].itemIndex, 1); assert.equal(result.matches[0].product, 'Cotton shopping tote');
  assert.equal(result.matches[0].quantity, 600); assert.equal(result.matches[0].unitPrice, 2.71); assert.equal(result.matches[0].colorSpec, 'Natural');
  assert.deepEqual(await models.Quotation.findById(f.quote.id).lean(), before);
});

test('ten thousand crowded multi-item quotations keep each request in scope with the original model budgets', async () => {
  const f = await fixture('\n\nProduct: Jar divider\nMaterial: Pulp\nQuantity: 900 pcs\nSize: 12 x 15 cm');
  const target = await run({ organizationId: orgId }, async () => {
    const row = await models.Quotation.create({ projectId, customerId: f.historical.id, quotationNo: 'SCALE-SECOND', title: 'Fictional older second item',
      status: 'accepted', currency: 'USD', items: [{ productName: 'Pulp jar divider', model: '12 x 15 cm', quantity: 900, unitPrice: 3 }], totalAmount: 2700,
      createdAt: new Date('2024-01-01'), updatedAt: new Date('2024-01-01') });
    for (let offset = 0; offset < 10000; offset += 500) await models.Quotation.insertMany(Array.from({ length: 500 }, (_, index) => ({ projectId,
      customerId: f.historical.id, quotationNo: 'MULTI-SCALE-' + (offset + index), title: 'Fictional crowded multi-item quotation', status: 'accepted', currency: 'USD',
      items: [{ productName: 'Canvas shopping tote carryall ' + (offset + index), quantity: 700, unitPrice: 3 },
        ...Array.from({ length: 4 }, (_, j) => ({ productName: 'Unrelated display fixture ' + j, quantity: 1, unitPrice: 1 }))], totalAmount: 2104 })));
    return row;
  });
  const elapsed: number[] = [];
  for (let round = 0; round < 3; round++) {
    let calls = 0;
    const provider = await scripted(input => { assert.equal(input.candidates.length, 80); }, input => ({ matches: input.candidates
      .filter((row: any) => row.product === 'Pulp jar divider').map((row: any) => ({ requestLine: 1, candidate: row.candidate, relation: 'same_product' })) }), [], [
      { requestLine: 0, phrases: ['canvas', 'shopping tote', 'carryall'], disposition: 'confirmed', exclusion: null },
      { requestLine: 1, phrases: ['jar divider'], disposition: 'confirmed', exclusion: null },
    ]);
    const original = provider.createTurn; provider.createTurn = request => { calls++; return original(request); };
    const start = performance.now(), result = await find(f, provider); elapsed.push(Math.round(performance.now() - start));
    assert.equal(calls, 2, 'pooling must not multiply model calls'); assert.equal(result.coverage.matchingQuotations, 10002);
    assert.equal(result.coverage.examinedItems, 80); assert.equal(result.coverage.limited, true); assert.equal(result.status, 'partial');
    assert.equal(result.matches[0]?.quotationId, target.id); assert.equal(result.matches[0]?.requestLine, 1);
  }
  console.info(JSON.stringify({ check: 'similar-coverage-multi-item-capacity', quotations: 10002, crowdedItemsPerQuotation: 5,
    elapsedMs: elapsed, reviewedCandidates: 80, modelCallsPerLookup: 2, scriptedProviderOnly: true }));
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

test('both model turns receive complete current body including late exclusions, not just extracted fields', async () => {
  const tail = 'Explicit constraint: no recycled fibres and no alternative product shape.';
  const f = await fixture('\n' + 'Fictional introduction about store operations. '.repeat(390) + '\n' + tail);
  const provider = await scripted(); let calls = 0; const create = provider.createTurn.bind(provider);
  provider.createTurn = async input => {
    const data = JSON.parse(String(input.input[0].content));
    assert(data.sourceContext.some((source: any) => source.passages.map((part: any) => part.text).join('').includes(tail)));
    assert(data.sourceContext.flatMap((source: any) => source.passages.map((part: any) => part.text)).join('').length > 16000);
    calls++; return create(input);
  };
  await find(f, provider); assert.equal(calls, 2);
});

test('explicit cancellation has exact evidence and produces no candidate search or business action', async () => {
  const exclusion = 'Cancel this request; we no longer need this product.';
  const f = await fixture('\n' + exclusion), provider = await scripted(); let calls = 0;
  provider.createTurn = async request => {
    calls++;
    assert.equal(request.outputFormat?.type === 'json_schema' && request.outputFormat.name, 'similar_deal_queries');
    const source = JSON.parse(String(request.input[0].content)).sourceContext[0];
    assert.equal(source.passages.map((part: any) => part.text).join(''), f.mail.text, 'numbered evidence must preserve every source character');
    const passage = source.passages.findIndex((part: any) => part.text.includes('Cancel this request'));
    assert(passage >= 0);
    return { text: JSON.stringify({ plans: [{ requestLine: 0, phrases: [], disposition: 'excluded', exclusion: { sourceIndex: 0, passage } }] }),
      output: [], toolCalls: [], usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
  };
  const result = await find(f, provider); assert.equal(calls, 1); assert.equal(result.status, 'ready'); assert.deepEqual(result.matches, []);
  const originalTurn = provider.createTurn;
  provider.createTurn = async request => { const result = await originalTurn(request), parsed = JSON.parse(result.text); parsed.plans[0].exclusion.passage = 999; result.text = JSON.stringify(parsed); return result; };
  const invented = await find(f, provider); assert.equal(invented.status, 'partial'); assert(invented.issues.includes('invalid_exclusion_evidence'));
});

test('email subject participates in the same grounded comparison context', async () => {
  const f = await fixture(), provider = await scripted();
  const create = provider.createTurn.bind(provider); let observedSubject = false;
  provider.createTurn = async request => {
    const context = JSON.parse(String(request.input[0].content)).sourceContext;
    observedSubject = context.some((source: any) => source.title === '来信主题' && source.passages.map((part: any) => part.text).join('') === 'Fictional product inquiry');
    assert(observedSubject); return create(request);
  };
  await find(f, provider); assert(observedSubject);
});

test('oversized or unreadable source context refuses matching instead of silently discarding constraints', async () => {
  const f = await fixture('\n' + 'Long fictional source. '.repeat(1300) + 'No substitutes.');
  const provider = await scripted(); provider.createTurn = async () => { throw Error('No model call should occur'); };
  const result = await find(f, provider);
  assert.equal(result.status, 'unavailable'); assert(result.issues.includes('request_context_limit'));
  const next = await fixture();
  const { MailMessage } = await import('../src/models/MailMessage');
  await MailMessage.updateOne({ _id: next.mail._id }, { $push: { attachments: { name: 'Explicit limits.pdf', filename: 'limits.pdf', size: 100, blocked: true } } });
  const { previewInboundSpecifications } = await import('../src/services/inbox-specification-preview.service');
  const { InboundSpecification } = await import('../src/models/InboundSpecification');
  next.preview = await run({ organizationId: orgId }, () => previewInboundSpecifications('mail', next.mail.id, actor));
  await run({ organizationId: orgId }, () => InboundSpecification.updateOne({ sourceId: next.mail._id }, { $set: { preview: next.preview } }));
  const unreadable = await find(next, provider);
  assert.equal(unreadable.status, 'unavailable'); assert(unreadable.issues.includes('attachment_unreadable')); assert.deepEqual(unreadable.matches, []);
});

test('full source cache is encrypted, hidden by default and absent from every existing public preview DTO', async () => {
  const canary = 'PRIVATE-CONTEXT-CANARY-ONLY-HERE';
  const f = await fixture('\nDo not use substitutes. ' + canary);
  await find(f, await scripted());
  const { InboundSpecification } = await import('../src/models/InboundSpecification');
  const [publicJob, privateJob] = await run({ organizationId: orgId }, () => Promise.all([
    InboundSpecification.findOne({ sourceId: f.mail._id }).lean(), InboundSpecification.findOne({ sourceId: f.mail._id }).select('+comparisonContext').lean(),
  ]));
  assert(!('comparisonContext' in publicJob!)); assert(privateJob?.comparisonContext);
  const ciphertext = privateJob.comparisonContext;
  assert(!JSON.stringify(privateJob).includes(canary), 'context plaintext must not be stored in the task');
  assert.deepEqual(Object.keys(privateJob.comparisonContext).sort(), ['ciphertext', 'iv', 'tag']);
  const response = await fetch(origin + `/inbox/specifications/mail/${f.mail.id}`, { headers });
  const dto = await response.text(); assert.equal(response.status, 200);
  assert(!dto.includes(canary)); assert(!dto.includes('comparisonContext')); assert(!dto.includes('ciphertext'));
  const { decryptInboundContext, decryptCredential } = await import('../src/services/credential-crypto');
  assert(decryptInboundContext(ciphertext).includes(canary));
  assert.throws(() => decryptCredential(ciphertext), 'the same key must not decrypt it under the mail-credential purpose');
});

test('ciphertext copied from another source is never used as current evidence', async () => {
  const f = await fixture('\nFIRST-SOURCE-CANARY'), next = await fixture('\nSECOND-SOURCE-CANARY');
  const { InboundSpecification } = await import('../src/models/InboundSpecification');
  const { getInboundComparisonContext } = await import('../src/services/inbound-comparison-context.service');
  await run({ organizationId: orgId }, async () => {
    await getInboundComparisonContext('mail', f.mail.id, f.preview.fingerprint, actor);
    const first = await InboundSpecification.findOne({ sourceId: f.mail._id }).select('+comparisonContext');
    await InboundSpecification.updateOne({ sourceId: next.mail._id }, { $set: { comparisonContext: first!.comparisonContext } });
    const second = await getInboundComparisonContext('mail', next.mail.id, next.preview.fingerprint, actor);
    const text = second.sources.map(source => source.text).join('\n');
    assert(text.includes('SECOND-SOURCE-CANARY')); assert(!text.includes('FIRST-SOURCE-CANARY'));
  });
});

test('attachment manifest change during model matching rejects the old context even if extracted fields are unchanged', async () => {
  const f = await fixture();
  const { MailMessage } = await import('../src/models/MailMessage');
  await assert.rejects(find(f, await scripted(async () => {
    await MailMessage.updateOne({ _id: f.mail._id }, { $push: { attachments: { name: 'new-limits.exe', size: 900, blocked: true } } });
  })), (error: any) => error.statusCode === 409);
});

test('specification worker captures encrypted full evidence while keeping the preview contract unchanged', async () => {
  const f = await fixture('\nWORKER-PRIVATE-CONTEXT-CANARY');
  const { InboundSpecification } = await import('../src/models/InboundSpecification');
  const { getInboundSpecification, runInboundSpecificationJob } = await import('../src/services/inbox-specification-job.service');
  await run({ organizationId: orgId }, () => InboundSpecification.deleteOne({ sourceId: f.mail._id }));
  await run({ organizationId: orgId }, () => getInboundSpecification('mail', f.mail.id, actor, true));
  await runInboundSpecificationJob();
  const job = await run({ organizationId: orgId }, () => InboundSpecification.findOne({ sourceId: f.mail._id }).select('+comparisonContext'));
  assert.equal(job?.status, 'ready'); assert(job.comparisonContext);
  const { decryptInboundContext } = await import('../src/services/credential-crypto');
  assert(decryptInboundContext(job.comparisonContext).includes('WORKER-PRIVATE-CONTEXT-CANARY'));
  assert(!JSON.stringify(job.preview).includes('WORKER-PRIVATE-CONTEXT-CANARY'));
});

test('adopting an RFQ preserves the hidden ciphertext and never copies complete private context into the RFQ', async () => {
  const canary = 'PRIVATE-NON-SPEC-CONTEXT-CANARY';
  const f = await fixture('\n' + canary);
  await find(f, await scripted());
  const { InboundSpecification } = await import('../src/models/InboundSpecification');
  const { adoptInboundSpecification } = await import('../src/services/inbox-specification-job.service');
  await run({ organizationId: orgId }, async () => {
    const before = await InboundSpecification.findOne({ sourceId: f.mail._id }).select('+comparisonContext').lean();
    const adopted = await adoptInboundSpecification('mail', f.mail.id, f.preview.fingerprint, actor);
    assert(adopted?.id);
    const after = await InboundSpecification.findOne({ sourceId: f.mail._id }).select('+comparisonContext').lean();
    assert.deepEqual(after?.comparisonContext, before?.comparisonContext);
    const rfq = await models.CustomerRfq.findById(adopted.id).lean();
    assert(rfq); assert(!JSON.stringify(rfq).includes(canary));
    assert.equal(rfq.lines[0].product, 'Canvas carryall'); assert.equal(rfq.lines[0].qty, '700');
  });
});
