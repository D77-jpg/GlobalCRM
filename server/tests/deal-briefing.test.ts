import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import mongoose, { Types } from 'mongoose';
import fs from 'node:fs';
import path from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test'; process.env.MAIL_TRANSPORT = 'mock'; process.env.AI_PROVIDER = 'mock';
process.env.JWT_SECRET = 'briefing-isolated-test-secret-only'; process.env.ADMIN_PASSWORD = 'briefing-isolated-admin-only';
process.env.DEAL_BRIEFING_ENABLED = 'true';
let memory: MongoMemoryReplSet, server: Server, origin: string;
let m: typeof import('../src/models');
let service: typeof import('../src/services/deal-briefing.service');
let worker: typeof import('../src/services/deal-briefing-worker');
let run: typeof import('../src/models/tenant-context').runWithTenant;
const password = 'briefing-synthetic-login-only';
let passwordHash: string;

before(async () => {
  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: process.env.MONGOMS_VERSION ?? '7.0.14' } });
  await mongoose.connect(memory.getUri('isolated_deal_briefing'));
  m = await import('../src/models'); service = await import('../src/services/deal-briefing.service'); worker = await import('../src/services/deal-briefing-worker');
  ({ runWithTenant: run } = await import('../src/models/tenant-context'));
  await (await import('../src/migrations/038-deal-briefing')).dealBriefingMigration.up(mongoose.connection);
  passwordHash = await m.hashPassword(password);
  server = createServer((await import('../src/app')).createApp()).listen(0, '127.0.0.1'); await once(server, 'listening');
  origin = 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port;
  (await import('../src/config/env')).default.corsOrigins.push(origin);
});
after(async () => { worker?.stopDealBriefingWorker(); if (server) { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); } await mongoose.disconnect(); await memory?.stop(); });

async function login(username: string, projectId: string) {
  const r = await fetch(origin + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ username, password }) });
  assert.equal(r.status, 200); const cookies = r.headers.getSetCookie().map(c => c.split(';')[0]!);
  return { 'content-type': 'application/json', origin, cookie: cookies.join('; '), 'x-csrf-token': cookies.find(c => c.startsWith('cdlm_csrf='))!.slice(10), 'x-project-id': projectId };
}
async function http(route: string, headers: Record<string, string>, body?: unknown, expected = 200, method = body === undefined ? 'GET' : 'PUT') {
  const r = await fetch(origin + '/api/deal-briefings' + route, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data = await r.json() as { data: any; error?: { code: string } }; assert.equal(r.status, expected, data.error?.code); return data.data;
}
async function fixture(role: 'user' | 'viewer' = 'user', colleagueLogin = false) {
  const suffix = new Types.ObjectId().toHexString();
  const org = await m.Organization.create({ name: 'Fictional briefing', slug: 'briefing-' + suffix });
  const project = await m.Project.create({ organizationId: org._id, name: 'Fictional briefing', code: 'BR-' + suffix, slug: 'briefing-' + suffix, companyName: 'Fictional', mailProfileKey: 'default' });
  const user = await m.User.create({ organizationId: org._id, projectIds: [project._id], username: 'briefing-' + suffix, displayName: 'Fictional briefing user', passwordHash, role });
  const other = await m.User.create({ organizationId: org._id, projectIds: [project._id], username: 'other-' + suffix, displayName: 'Fictional colleague', passwordHash, role: 'user' });
  const actor = { id: user.id, username: user.username, displayName: user.displayName, role: user.role, organizationId: org.id, projectId: project.id };
  const customer = await m.Customer.create({ organizationId: org._id, projectId: project._id, ownerId: user._id, name: 'Fictional priority ' + suffix, company: 'Private synthetic company ' + suffix });
  const deal = await m.Deal.create({ organizationId: org._id, projectId: project._id, accountId: customer._id, title: 'Fictional negotiation', stage: 'negotiating', source: 'inquiry', sourceKey: suffix });
  const { MailMessage } = await import('../src/models/MailMessage');
  await MailMessage.create({ organizationId: org._id, projectId: project._id, customerId: customer._id, mailboxUserId: user._id, visibility: 'private',
    subject: 'Quotation request', text: 'Could you send a quotation for 500 pieces?', from: 'fictional@example.test', sentAt: new Date(Date.now() - 60000), dedupKey: suffix, threadId: suffix });
  const headers = await login(user.username, project.id), otherHeaders = colleagueLogin ? await login(other.username, project.id) : undefined;
  return { org, project, user, other, customer, deal, actor, headers, otherHeaders };
}
async function enable(f: Awaited<ReturnType<typeof fixture>>) {
  const settings = await http('/schedule', f.headers, { enabled: true, expectedVersion: 0, localTime: new Date().toISOString().slice(11, 16), timeZone: 'UTC', weekdays: [0, 1, 2, 3, 4, 5, 6] });
  return settings;
}
async function due(f: Awaited<ReturnType<typeof fixture>>, now = new Date()) {
  await run({ organizationId: f.org.id }, () => m.DealBriefingSchedule.updateOne({ userId: f.user._id }, { $set: { nextCheckAt: now }, $unset: { leaseToken: 1, leaseUntil: 1 } })); return now;
}

test('schedule requires explicit time, valid zone and unique weekdays, and defaults to off without inventing a schedule', async () => {
  const f = await fixture(); const settings = await http('/schedule', f.headers);
  assert.deepEqual(settings, { available: true, enabled: false, version: 0, localTime: null, timeZone: null, weekdays: [], nextCheckAt: null });
  for (const body of [{ enabled: true, expectedVersion: 0 }, { enabled: true, expectedVersion: 0, localTime: '25:00', timeZone: 'UTC', weekdays: [1] },
    { enabled: true, expectedVersion: 0, localTime: '09:00', timeZone: 'Imaginary/Zone', weekdays: [1] },
    { enabled: true, expectedVersion: 0, localTime: '09:00', timeZone: 'UTC', weekdays: [1, 1] },
    { enabled: false, expectedVersion: 0, userId: f.other.id }]) await http('/schedule', f.headers, body, 422);
  assert.equal(await run({ organizationId: f.org.id }, () => m.DealBriefingSchedule.countDocuments()), 0);
});

test('cookie/CSRF/project boundaries and viewer write denial apply to the new HTTP routes', async () => {
  const f = await fixture(), outside = await fixture(), viewer = await fixture('viewer');
  await http('/schedule', {}, undefined, 401);
  await http('/schedule', { ...f.headers, 'x-csrf-token': '' }, { enabled: false, expectedVersion: 0 }, 403);
  await http('/schedule', { ...f.headers, 'x-project-id': outside.project.id }, undefined, 404);
  await http('/schedule', viewer.headers, { enabled: false, expectedVersion: 0 }, 403);
  await assert.rejects(() => run({ organizationId: outside.org.id }, () => service.getDealBriefingSchedule({ ...f.actor, organizationId: outside.org.id })));
});

test('atomic schedule creation and updates reject stale versions without changing another user', async () => {
  const f = await fixture('user', true);
  const attempts = await Promise.allSettled([enable(f), enable(f)]); assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 1);
  const settings = await http('/schedule', f.headers); assert.equal(settings.version, 1);
  await http('/schedule', f.headers, { enabled: false, expectedVersion: 0 }, 409);
  assert.equal((await http('/schedule', f.otherHeaders!)).version, 0);
  assert.equal((await http('/schedule', f.headers, { enabled: false, expectedVersion: 1 })).version, 2);
});

test('IANA local-day catch-up handles DST gaps/repeated hours, weekdays and invalid saved settings without UTC fallback', () => {
  const base = { localTime: '02:30', timeZone: 'America/New_York', weekdays: [0] };
  assert.equal(worker.dueBriefingDay(base, new Date('2026-03-08T07:15:00Z')), '2026-03-08');
  const fall = { ...base, localTime: '01:30' };
  assert.equal(worker.dueBriefingDay(fall, new Date('2026-11-01T05:45:00Z')), '2026-11-01');
  assert.equal(worker.dueBriefingDay(fall, new Date('2026-11-01T06:45:00Z')), '2026-11-01');
  assert.equal(worker.dueBriefingDay({ ...base, weekdays: [1] }, new Date('2026-03-08T07:15:00Z')), undefined);
  assert.equal(worker.dueBriefingDay({ ...base, localTime: 'invalid' }, new Date()), undefined);
  assert.equal(worker.dueBriefingDay({ ...base, timeZone: 'invalid' }, new Date()), undefined);
  assert.equal(worker.dueBriefingDay({ localTime: '09:00', timeZone: 'Asia/Shanghai', weekdays: [2] }, new Date('2026-12-01T00:59:00Z')), undefined);
  assert.equal(worker.dueBriefingDay({ localTime: '09:00', timeZone: 'Asia/Shanghai', weekdays: [2] }, new Date('2026-12-01T01:10:00Z')), '2026-12-01');
  assert.equal(worker.dueBriefingDay({ localTime: '09:00', timeZone: 'Asia/Shanghai', weekdays: [2] }, new Date('2026-12-01T04:01:00Z')), undefined);
});

test('a future minute is checked at its boundary rather than one minute after the preceding scan', async () => {
  const f = await fixture();
  const boundary = Math.floor(Date.now() / 60_000) * 60_000 + 60_000;
  await http('/schedule', f.headers, { enabled: true, expectedVersion: 0,
    localTime: new Date(boundary).toISOString().slice(11, 16), timeZone: 'UTC', weekdays: [0, 1, 2, 3, 4, 5, 6] });
  const before = new Date(boundary - 3000);
  await due(f, before); await worker.tickDealBriefings(before);
  assert.equal(await m.DealBriefing.countDocuments({ userId: f.user._id }), 0, 'must not prepare before the requested minute');
  const schedule = await m.DealBriefingSchedule.findOne({ userId: f.user._id });
  assert.equal(+schedule!.nextCheckAt, boundary, 'the next minute must not inherit the previous scan seconds');
  await worker.tickDealBriefings(new Date(boundary + 2000));
  assert.equal(await m.DealBriefing.countDocuments({ userId: f.user._id }), 1, 'the first tick after the requested minute must prepare it');
});

test('six concurrent workers prepare one daily reference-only briefing and restart cannot duplicate it', async () => {
  const f = await fixture('user', true); await enable(f); const now = await due(f);
  await Promise.all(Array.from({ length: 6 }, () => worker.tickDealBriefings(now)));
  const rows = await run({ organizationId: f.org.id }, () => m.DealBriefing.find({ userId: f.user._id }).lean()); assert.equal(rows.length, 1);
  assert(rows[0]!.references.some(ref => ref.dealId === f.deal.id));
  const saved = JSON.stringify(rows); assert(!saved.includes(f.customer.company!)); assert.doesNotMatch(saved, /500 pieces|quotation for|score|reasons|buyer/);
  await due(f, new Date(+now + 60000)); await worker.tickDealBriefings(new Date(+now + 60000));
  assert.equal(await run({ organizationId: f.org.id }, () => m.DealBriefing.countDocuments({ userId: f.user._id })), 1);
  const feed = await http('', f.headers); assert.equal(feed.items[0].intent[0].dealId, f.deal.id);
  const contract = JSON.parse(fs.readFileSync(path.join(__dirname, 'snapshots/deal-briefings.json'), 'utf8')) as { scheduleFields: string[]; feedFields: string[]; itemFields: string[] };
  assert.deepEqual(Object.keys(await http('/schedule', f.headers)).sort(), contract.scheduleFields);
  assert.deepEqual(Object.keys(feed).sort(), contract.feedFields);
  assert.deepEqual(Object.keys(feed.items[0]).sort(), contract.itemFields);
  assert.equal((await http('', f.otherHeaders!)).items.length, 0);
  assert.equal(await m.DevelopmentLetter.countDocuments({ customerId: f.customer._id }), 0);
});

test('read marks are private, idempotent and do not rewrite the original read time', async () => {
  const f = await fixture('user', true); await enable(f); await worker.tickDealBriefings(await due(f)); const row = (await http('', f.headers)).items[0];
  await http('/' + row.id + '/read', f.otherHeaders!, {}, 404, 'POST');
  const first = await http('/' + row.id + '/read', f.headers, {}, 200, 'POST'), again = await http('/' + row.id + '/read', f.headers, {}, 200, 'POST');
  assert.deepEqual(again, first); assert.equal((await http('', f.headers)).items[0].readAt, first.readAt);
});

test('current ownership and current facts govern old briefing visibility; no saved buyer name survives a transfer', async () => {
  const f = await fixture('user', true); await enable(f); await worker.tickDealBriefings(await due(f));
  await m.Customer.updateOne({ _id: f.customer._id }, { $set: { ownerId: f.other._id } });
  const feed = await http('', f.headers); assert.equal(feed.items[0].intent.length, 0); assert(!JSON.stringify(feed).includes(f.customer.company!));
  assert.equal((await http('', f.otherHeaders!)).items.length, 0);
});

test('changed project/organization/user authority while the radar runs cannot publish a late briefing', async () => {
  const f = await fixture(); await enable(f); const now = await due(f), { getDealRadar } = await import('../src/services/deal-radar.service');
  await worker.tickDealBriefings(now, async actor => { const result = await getDealRadar(actor); await m.User.updateOne({ _id: f.user._id }, { $set: { status: 'disabled' } }); return result; });
  assert.equal(await m.DealBriefing.countDocuments({ userId: f.user._id }), 0);
});

test('changing or disabling a schedule while preparing revokes the lease and retains earlier records', async () => {
  const f = await fixture(); await enable(f); const now = await due(f), { getDealRadar } = await import('../src/services/deal-radar.service');
  await worker.tickDealBriefings(now, async actor => { const result = await getDealRadar(actor); await service.saveDealBriefingSchedule({ enabled: false, expectedVersion: 1 }, actor); return result; });
  assert.equal(await m.DealBriefing.countDocuments({ userId: f.user._id }), 0);
  const schedule = await http('/schedule', f.headers); assert.equal(schedule.enabled, false); assert.equal(schedule.version, 2);
});

test('an empty radar prepares an honest empty briefing rather than fabricating advice', async () => {
  const f = await fixture(); await m.Customer.updateOne({ _id: f.customer._id }, { $set: { ownerId: f.other._id } });
  await enable(f); await worker.tickDealBriefings(await due(f)); const feed = await http('', f.headers);
  assert.equal(feed.items.length, 1); assert.equal(feed.items[0].intent.length, 0); assert.equal(feed.items[0].silence.length, 0);
});

test('high-value silence uses the existing quote evidence and disappears when the quote facts change', async () => {
  const f = await fixture(), customer = await m.Customer.create({ organizationId: f.org._id, projectId: f.project._id, ownerId: f.user._id, name: 'Fictional silent buyer' });
  const deal = await m.Deal.create({ organizationId: f.org._id, projectId: f.project._id, accountId: customer._id, title: 'Fictional silent deal', source: 'inquiry', sourceKey: new Types.ObjectId().toHexString(), stage: 'negotiating' });
  const quoteId = new Types.ObjectId();
  await m.Quotation.collection.insertOne({ _id: quoteId, organizationId: f.org._id, projectId: f.project._id, customerId: customer._id, dealId: deal._id,
    quotationNo: 'FICTIONAL-SILENT-' + quoteId, status: 'sent', currency: 'USD', grandTotal: 14000, version: 1,
    globalSiteSentAt: new Date(Date.now() - 7 * 86400000), updatedAt: new Date(Date.now() - 7 * 86400000), validityDate: new Date(Date.now() + 7 * 86400000) });
  await enable(f); await worker.tickDealBriefings(await due(f)); const before = await http('', f.headers);
  assert.equal(before.items[0].silence.length, 1); assert.equal(before.items[0].silence[0].quote.usd, 14000);
  await m.Quotation.updateOne({ _id: quoteId }, { $set: { status: 'accepted' }, $inc: { version: 1 } });
  assert.equal((await http('', f.headers)).items[0].silence.length, 0);
});

test('an expired or replaced lease cannot commit or release a newer owner lease', async () => {
  const f = await fixture(); await enable(f); const now = await due(f), { getDealRadar } = await import('../src/services/deal-radar.service');
  await worker.tickDealBriefings(now, async actor => {
    const result = await getDealRadar(actor); await m.DealBriefingSchedule.updateOne({ userId: f.user._id }, { $set: { leaseToken: 'different-owner', leaseUntil: new Date(+now + 180000) } }); return result;
  });
  assert.equal(await m.DealBriefing.countDocuments({ userId: f.user._id }), 0);
  assert.equal((await m.DealBriefingSchedule.findOne({ userId: f.user._id }))?.leaseToken, 'different-owner');
});

test('suspended organizations, inactive projects and read-only role changes revoke work already started', async () => {
  const { getDealRadar } = await import('../src/services/deal-radar.service');
  for (const mutation of ['organization', 'project', 'role'] as const) {
    const f = await fixture(); await enable(f); const now = await due(f);
    await worker.tickDealBriefings(now, async actor => {
      const result = await getDealRadar(actor);
      if (mutation === 'organization') await m.Organization.updateOne({ _id: f.org._id }, { $set: { status: 'suspended' } });
      if (mutation === 'project') await m.Project.updateOne({ _id: f.project._id }, { $set: { status: 'archived' } });
      if (mutation === 'role') await m.User.updateOne({ _id: f.user._id }, { $set: { role: 'viewer' } });
      return result;
    });
    assert.equal(await m.DealBriefing.countDocuments({ userId: f.user._id }), 0);
  }
});

test('read failures retain only a fixed diagnostic code and release the lease for a bounded later retry', async () => {
  const f = await fixture(); await enable(f); const now = await due(f);
  await worker.tickDealBriefings(now, async () => { throw Error('fictional-secret-that-must-never-be-saved'); });
  const row = await m.DealBriefingSchedule.findOne({ userId: f.user._id });
  assert.equal(row?.lastErrorCode, 'READ_FAILED'); assert.equal(row?.leaseToken, undefined);
  assert.equal(+row!.nextCheckAt, +now + 300000); assert(!JSON.stringify(row).includes('fictional-secret'));
  assert.equal(await m.DealBriefing.countDocuments({ userId: f.user._id }), 0);
});

test('global feature off refuses activation and does not scan or start a worker', async () => {
  const env = (await import('../src/config/env')).default; const f = await fixture(); const previous = env.DEAL_BRIEFING_ENABLED;
  Object.defineProperty(env, 'DEAL_BRIEFING_ENABLED', { value: false, writable: true });
  try { assert.equal((await http('/schedule', f.headers)).available, false); await http('/schedule', f.headers,
    { enabled: true, expectedVersion: 0, localTime: '09:00', timeZone: 'UTC', weekdays: [1] }, 503);
    assert.equal(await worker.tickDealBriefings(), 0); assert.deepEqual(await http('', f.headers), { available: false, items: [] });
  } finally { Object.defineProperty(env, 'DEAL_BRIEFING_ENABLED', { value: previous, writable: true }); }
});
