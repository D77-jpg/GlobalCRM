import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import { after, before, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.MAIL_TRANSPORT = 'mock';
process.env.AI_PROVIDER = 'mock';
process.env.JWT_SECRET = 'isolated-p35-fictional-token-secret-for-tests';
process.env.ADMIN_PASSWORD = 'isolated-p35-fictional-admin-only';

const id = () => new Types.ObjectId();
const day = 86_400_000;
const ago = (days: number) => new Date(Date.now() - day * days);
const scope = { organizationId: id(), projectId: id() };
const ownerId = id();
const colleagueId = id();
const account = id();
const buyerDeal = id();
const silentAccount = id();
const silentDeal = id();
const endpoint = '/stats/deal-radar';
const password = 'p35-fictional-password';

let memory: MongoMemoryServer;
let server: Server;
let origin: string;
let owner: Record<string, string>;
let colleague: Record<string, string>;
let viewer: Record<string, string>;
let models: typeof import('../src/models');

async function login(username: string) {
  const response = await fetch(origin + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }) });
  assert.equal(response.status, 200);
  const cookies = response.headers.getSetCookie().map(item => item.split(';')[0]!);
  return { cookie: cookies.join('; '), 'x-project-id': String(scope.projectId), 'content-type': 'application/json',
    'x-csrf-token': cookies.find(item => item.startsWith('cdlm_csrf='))!.slice('cdlm_csrf='.length) };
}

async function get(headers = owner) {
  const response = await fetch(origin + endpoint, { headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  return (await response.json() as { data: any }).data;
}

async function buyer(name: string, stage: 'inquiry' | 'negotiating', customerId = id(), dealId = id()) {
  await models.Customer.create({ ...scope, _id: customerId, name, ownerId });
  await models.Deal.create({ ...scope, _id: dealId, accountId: customerId, source: 'inquiry', sourceKey: name, title: name, stage });
  return { customerId, dealId };
}

async function quote(customerId: Types.ObjectId, dealId: Types.ObjectId, status: string, options: Record<string, unknown> = {}) {
  await models.Quotation.collection.insertOne({ ...scope, customerId, dealId, quotationNo: `TEST-${id()}`, status, currency: 'USD',
    globalSiteSentAt: ago(7), updatedAt: ago(7), validityDate: ago(-10), grandTotal: 12_000, version: 1, ...options });
}

async function mail(customerId: Types.ObjectId, subject: string, text: string, mailboxUserId = ownerId) {
  const messageId = String(id());
  const { MailMessage } = await import('../src/models/MailMessage');
  await MailMessage.create({ ...scope, customerId, mailboxUserId, subject, text, from: 'synthetic-buyer@example.test',
    sentAt: ago(1), messageId, dedupKey: messageId, threadId: messageId });
}

before(async () => {
  memory = await MongoMemoryServer.create({ binary: { version: process.env.MONGOMS_VERSION ?? '7.0.14' } });
  await mongoose.connect(memory.getUri('p35_deal_radar'));
  models = await import('../src/models');
  const { dealRadarMigration } = await import('../src/migrations/033-deal-radar');
  await dealRadarMigration.up(mongoose.connection);
  await models.Organization.create({ _id: scope.organizationId, name: 'P35 synthetic', slug: 'p35-synthetic' });
  await models.Project.create({ _id: scope.projectId, organizationId: scope.organizationId, name: 'P35 synthetic', code: 'P35', slug: 'p35-synthetic',
    companyName: 'Fixture brand', mailProfileKey: 'default' });
  const passwordHash = await models.hashPassword(password);
  await models.User.create([
    { _id: ownerId, organizationId: scope.organizationId, role: 'user', username: 'p35-owner', projectIds: [scope.projectId], passwordHash },
    { _id: colleagueId, organizationId: scope.organizationId, role: 'user', username: 'p35-colleague', projectIds: [scope.projectId], passwordHash },
    { organizationId: scope.organizationId, role: 'viewer', username: 'p35-viewer', projectIds: [scope.projectId], passwordHash },
  ]);
  await buyer('P35 priority', 'negotiating', account, buyerDeal);
  await buyer('P35 silence', 'negotiating', silentAccount, silentDeal);
  await mail(account, 'Quote request', 'Can you send a quotation for 500 pieces?');
  await mail(silentAccount, 'Automatic reply: out of office', 'Automatic reply, I am currently out.');
  await quote(silentAccount, silentDeal, 'sent', { currency: 'EUR', grandTotal: 10_000,
    exchangeRate: { version: 'fx-fixture', rates: { EUR: 1.2 }, recordedAt: ago(10), validUntil: ago(1) } });
  const conv = await models.ChannelConversation.create({ ...scope, customerId: account, ownerId, channel: 'whatsapp',
    externalContactId: 'synthetic-contact', contactName: 'Fixture buyer', mode: 'api_live' });
  await models.ChannelMessage.create({ ...scope, conversationId: conv._id, customerId: account, channel: 'whatsapp',
    externalMessageId: 'synthetic-message', text: 'We would like to proceed.', direction: 'inbound', sentAt: ago(2) });
  const { createApp } = await import('../src/app');
  server = createServer(createApp()).listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = `http://127.0.0.1:${(server.address() as import('node:net').AddressInfo).port}/api`;
  [owner, colleague, viewer] = await Promise.all([login('p35-owner'), login('p35-colleague'), login('p35-viewer')]);
});

after(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
  await mongoose.disconnect();
  await memory?.stop();
});

test('scores visible inbound evidence, flags an FX-normalized silent quote and ignores unverified signals', async () => {
  const other = await buyer('P35 unverified', 'negotiating');
  await models.DevelopmentLetter.collection.insertOne({ ...scope, customerId: other.customerId, status: 'opened', sentAt: ago(6),
    tracking: { enabled: true, openCount: 17, automatedOpenCount: 15, uncertainOpenCount: 2 } });
  await mail(other.customerId, 'Quote request', 'Please send pricing.', colleagueId);
  await quote(other.customerId, other.dealId, 'sent', { globalSiteSentAt: null });
  const result = await get();
  assert.equal(result.intent.length, 1);
  assert.equal(result.intent[0].dealId, String(buyerDeal));
  assert.equal(result.intent[0].score, 54);
  assert.deepEqual(result.intent[0].reasons.map((row: { type: string }) => row.type), ['email', 'whatsapp', 'negotiating']);
  assert.equal(result.silence.length, 1);
  assert.equal(result.silence[0].dealId, String(silentDeal));
  assert.equal(result.silence[0].quote.usd, 12_000);
  assert.equal((await get(colleague)).intent.length, 0);
  assert.equal((await get(viewer)).canGiveFeedback, false);
  const text = JSON.stringify(result);
  assert.ok(!text.includes('synthetic-buyer@example.test') && !text.includes('500 pieces'));
});

test('deduplicates feedback, rejects forbidden changes, and retires the card after a buyer reply', async () => {
  const result = await get();
  const card = result.silence[0];
  const { DealRadarFeedback } = await import('../src/models/DealRadarFeedback');
  const decide = (headers: Record<string, string>, outcome: string) => fetch(origin + endpoint + '/feedback', {
    method: 'PUT', headers, body: JSON.stringify({ dealId: card.dealId, suggestionKey: card.suggestionKey, outcome }),
  });
  assert.equal((await decide(colleague, 'accepted')).status, 404);
  assert.equal((await decide(viewer, 'accepted')).status, 403);
  assert.equal((await decide({ ...owner, 'x-csrf-token': '' }, 'accepted')).status, 403);
  const before = await models.Quotation.collection.findOne({ dealId: silentDeal });
  const attempts = await Promise.all(Array.from({ length: 6 }, () => decide(owner, 'accepted')));
  assert.deepEqual(attempts.map(response => response.status), Array(6).fill(200));
  assert.equal(await DealRadarFeedback.countDocuments(), 1);
  assert.equal((await get()).silence[0].feedback, 'accepted');
  assert.equal((await decide(owner, 'false_positive')).status, 200);
  assert.equal((await get()).silence[0].feedback, 'false_positive');
  assert.deepEqual(await models.Quotation.collection.findOne({ dealId: silentDeal }), before);
  assert.equal(await models.DevelopmentLetter.countDocuments({ customerId: silentAccount }), 0);
  await mail(silentAccount, 'Re: Quotation', 'Please clarify the lead time.');
  assert.equal((await get()).silence.length, 0);
  assert.equal((await decide(owner, 'accepted')).status, 404);
});

test('adds the customs window for a confirmed buyer and excludes accepted or recycled deals', async () => {
  const { CustomsCompany, CustomsMatch, CustomsShipment, CustomsSource } = await import('../src/models/Customs');
  const { customerId, dealId } = await buyer('P35 customs window', 'inquiry');
  const fixture = await CustomsCompany.create({ ...scope, canonicalName: 'Synthetic customs buyer', normalizedName: 'synthetic customs buyer', country: 'US' });
  const source = await CustomsSource.create({ ...scope, name: 'Synthetic records', provider: 'fixture', kind: 'csv', status: 'active' });
  await models.Customer.updateOne({ _id: customerId }, { $set: { customsCompanyId: fixture._id } });
  const match = await CustomsMatch.create({ ...scope, companyId: fixture._id, crmType: 'customer', crmId: customerId,
    method: 'manual', confidence: 1, status: 'suggested' });
  const now = new Date();
  const peak = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const beforePeak = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
  await CustomsShipment.insertMany([peak, peak, peak, beforePeak].map((shipmentDate, index) => ({ ...scope, sourceId: source._id,
    sourceRecordId: String(index), importerCompanyId: fixture._id, importerNameRaw: 'Synthetic customs buyer', importerCountry: 'US',
    shipmentDate, fingerprint: `fixture-${index}` })));
  await mail(customerId, 'Quote request', 'Can you send a new quotation?');
  const read = async () => (await get()).intent.find((row: { dealId: string }) => row.dealId === String(dealId));
  assert.equal((await read()).score, 22);
  await CustomsMatch.updateOne({ _id: match._id }, { $set: { status: 'confirmed' } });
  assert.equal((await read()).score, 32);
  await CustomsSource.updateOne({ _id: source._id }, { $set: { status: 'disabled' } });
  assert.equal((await read()).score, 22);
  await quote(customerId, dealId, 'accepted', { globalSiteSentAt: null });
  assert.equal(await read(), undefined);
  await models.Quotation.deleteOne({ dealId });
  await models.Customer.updateOne({ _id: customerId }, { $set: { archivedAt: new Date() } });
  assert.equal(await read(), undefined);
});

test('retires buyer-level intent and stale feedback when a second deal opens', async () => {
  const { customerId, dealId } = await buyer('Two active orders', 'negotiating');
  await mail(customerId, 'Quote request', 'Please send a quotation.');
  const card = (await get()).intent.find((row: { dealId: string }) => row.dealId === String(dealId));
  assert.ok(card);
  const sibling = await models.Deal.create({ ...scope, accountId: customerId, source: 'inquiry',
    sourceKey: 'second-order', title: 'Another order', stage: 'quoting' });
  assert.equal((await get()).intent.filter((row: { accountId: string }) => row.accountId === String(customerId)).length, 0);
  const feedback = await fetch(origin + endpoint + '/feedback', { method: 'PUT', headers: owner,
    body: JSON.stringify({ dealId, suggestionKey: card.suggestionKey, outcome: 'accepted' }) });
  assert.equal(feedback.status, 404);
  await models.Deal.updateOne({ _id: sibling._id }, { $set: { stage: 'won' } });
  assert.ok((await get()).intent.some((row: { dealId: string }) => row.dealId === String(dealId)));
});

test('a stop-contact reply before a later silent quote still inhibits a follow-up suggestion', async () => {
  const { customerId, dealId } = await buyer('Buyer opted out', 'negotiating');
  await mail(customerId, 'Unsubscribe', 'Please unsubscribe me.');
  const { MailMessage } = await import('../src/models/MailMessage');
  await MailMessage.updateOne({ customerId }, { $set: { sentAt: ago(12) } });
  await quote(customerId, dealId, 'sent');
  assert.ok(!(await get()).silence.some((row: { dealId: string }) => row.dealId === String(dealId)));
});

test('a website inquiry credits only its linked deal while the same buyer has two open orders', async () => {
  const { customerId, dealId } = await buyer('Two website orders', 'inquiry');
  const inquiryId = id();
  await models.IntegrationInquiry.collection.insertOne({ ...scope, _id: inquiryId, customerId,
    externalInquiryId: String(inquiryId), sourceSystem: 'globalsite', submittedAt: ago(1) });
  const linked = await models.Deal.create({ ...scope, accountId: customerId, source: 'globalsite',
    sourceKey: String(inquiryId), title: 'Confirmed website order', stage: 'quoting' });
  const { intent } = await get();
  assert.equal(intent.find((row: { dealId: string }) => row.dealId === String(linked._id))?.score, 35);
  assert.ok(!intent.some((row: { dealId: string }) => row.dealId === String(dealId)));
});
