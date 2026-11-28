import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { ImapFlow } from 'imapflow';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import type { MongoMemoryReplSet } from 'mongodb-memory-server';

// Explicit overrides ensure tests NEVER send mail or access a supplied .env inbox.
process.env.NODE_ENV = 'test';
process.env.MAIL_TRANSPORT = 'mock';
process.env.AI_PROVIDER = 'mock';
process.env.IMAP_ENABLED = 'false';
process.env.JWT_SECRET = randomUUID();
process.env.ADMIN_PASSWORD = `fixture-${randomUUID()}`;
process.env.UPLOAD_DIR = path.resolve('tmp/v21-attachments');
process.env.MAIL_RETRY_DELAY_MS = '100';
process.env.MAIL_MAX_ATTEMPTS = '3';
process.env.TRACKING_BASE_URL = 'https://crm.fixture.test';
process.env.CORS_ALLOW_PRIVATE_NETWORK = 'true';
process.env.CORS_LAN_PORTS = '5173,4173';

let db: typeof import('mongoose');
let models: typeof import('../src/models');
let mailModels: typeof import('../src/models/MailMessage');
let sync: typeof import('../src/services/mail-sync.service');
let queue: typeof import('../src/services/mail-queue.service');
let security: typeof import('../src/services/mail-security');
let tracking: typeof import('../src/services/mail-tracking.service');
let config: Record<string, unknown>;
let server: Server;
let base: string;
// 测试数据库自举：有 MONGODB_URI 用之（CI service container），否则启动本机测试副本集。
// 绝不读取 tmp/test-db.json（开发 fixture 遗留），绝不连接开发/生产库。
let mailTestMongoUri: string;
let memoryServer: MongoMemoryReplSet | undefined;
let hasTransactions: boolean;
let adminToken: string, salesToken: string, otherToken: string, ironSalesToken: string;
let adminId: string, salesId: string, otherId: string, ironSalesId: string;
let projectId: string, ironhueProjectId: string;
let customerId: string, otherCustomerId: string;
let sentId: string, sentMessageId: string, incomingId: string, unknownId: string, threadId: string;
const suffix = Date.now();
const email = `customer.${suffix}@example.com`;
const sender = `unknown.${suffix}@example.com`;

async function request(method: string, url: string, token = adminToken, body?: unknown, expected = 200, selectedProject = projectId) {
  const response = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(selectedProject ? { 'X-Project-Id': selectedProject } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await response.json() as { data: any; error?: { message: string } }; // API boundary assertions below validate concrete behavior.
  assert.equal(response.status, expected, `${method} ${url}: ${JSON.stringify(json)}`);
  return json.data;
}
function mime(id: string, from = email, options: { reply?: string; subject?: string; attachment?: boolean; html?: string } = {}) {
  const headers = [`From: Customer <${from}>`, 'To: sales@example.com', 'Cc: copy@example.com', `Message-ID: <${id}@fixture.test>`, `Subject: ${options.subject || 'Re: V2.1 proposal'}`, 'Date: Wed, 09 Sep 2026 12:00:00 +0000', 'MIME-Version: 1.0'];
  if (options.reply) headers.push(`In-Reply-To: ${options.reply}`, `References: ${options.reply}`);
  if (options.attachment) return Buffer.from([...headers, 'Content-Type: multipart/mixed; boundary="v21"', '', '--v21', 'Content-Type: text/html; charset=utf-8', '', options.html || '<p>Hello CRM</p><script>alert(1)</script><img src="https://tracker.invalid/pixel">', '--v21', 'Content-Type: application/pdf', 'Content-Disposition: attachment; filename="quote.pdf"', 'Content-Transfer-Encoding: base64', '', Buffer.from('%PDF-1.4 fixture').toString('base64'), '--v21', 'Content-Type: application/x-msdownload', 'Content-Disposition: attachment; filename="malware.exe"', 'Content-Transfer-Encoding: base64', '', 'TVogZXhlY3V0YWJsZQ==', '--v21--'].join('\r\n'));
  return Buffer.from([...headers, 'Content-Type: text/html; charset=utf-8', '', options.html || '<p>Hello CRM</p>'].join('\r\n'));
}
async function scheduled(extra: Record<string, unknown> = {}) {
  const result = await request('POST', '/letters', salesToken, { customerId, subject: 'Scheduled', content: '<p>Future</p>', scheduledAt: new Date(Date.now() + 3600000).toISOString(), requestKey: randomUUID(), ...extra }, 201);
  return result.letter.id as string;
}
async function due(id: string) { await models.DevelopmentLetter.updateOne({ _id: id }, { $set: { nextAttemptAt: new Date(0) } }); }
const accepted = async () => ({ accepted: true, channel: 'mock' as const, durationMs: 0 });

before(async () => {
  if (process.env.MONGODB_URI) {
    mailTestMongoUri = process.env.MONGODB_URI;
  } else {
    const { MongoMemoryReplSet } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    mailTestMongoUri = memoryServer.getUri();
    process.env.MONGODB_URI = mailTestMongoUri; // 保证任何读取 env 的代码路径也指向自举实例
  }
  db = await import('mongoose');
  await db.default.connect(mailTestMongoUri, { dbName: `v21_mail_tests_${suffix}` });
  const topology = await db.default.connection.db!.admin().command({ hello: 1 });
  hasTransactions = Boolean(topology.setName || topology.msg === 'isdbgrid');
  models = await import('../src/models'); mailModels = await import('../src/models/MailMessage');
  sync = await import('../src/services/mail-sync.service'); queue = await import('../src/services/mail-queue.service'); security = await import('../src/services/mail-security'); tracking = await import('../src/services/mail-tracking.service');
  config = (await import('../src/config/env')).default as unknown as Record<string, unknown>;
  const projectService = await import('../src/services/project.service');
  await projectService.bootstrapProjects();
  const fixtureProject = await models.Project.findOne({ slug: 'genesis-bags' });
  assert.ok(fixtureProject?.organizationId);
  const organizationId = fixtureProject.organizationId;
  projectId = String(fixtureProject._id);
  ironhueProjectId = String((await models.Project.findOne({ slug: 'ironhue' }))!._id);
  await Promise.all([models.Project.init(), models.Customer.init(), models.DevelopmentLetter.init(), mailModels.MailMessage.init(), mailModels.MailSyncState.init(), models.User.init(),
    models.UserMailAccount.init(), models.MailQuotaBucket.init(), models.MailAccountAudit.init()]);
  const auth = await import('../src/services/auth.service');
  for (const role of ['admin', 'sales', 'other']) {
    const user = await models.User.create({ organizationId, username: `${role}${suffix}`, passwordHash: await models.hashPassword('fixture-password'), role: role === 'admin' ? 'admin' : 'user', status: 'active', projectIds: [projectId], defaultProjectId: projectId });
    const result = await auth.login(user.username, 'fixture-password');
    if (role === 'admin') { adminToken = result.token; adminId = String(user._id); }
    if (role === 'sales') { salesToken = result.token; salesId = String(user._id); }
    if (role === 'other') { otherToken = result.token; otherId = String(user._id); }
  }
  const ironSales = await models.User.create({ organizationId, username: `iron${suffix}`, passwordHash: await models.hashPassword('fixture-password'), role: 'user', status: 'active', projectIds: [ironhueProjectId], defaultProjectId: ironhueProjectId });
  ironSalesId = String(ironSales._id);
  ironSalesToken = (await auth.login(ironSales.username, 'fixture-password')).token;
  const app = (await import('../src/app')).createApp();
  server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  customerId = (await request('POST', '/customers', salesToken, { name: 'V2.1 Customer', email }, 201)).id;
  otherCustomerId = (await request('POST', '/customers', otherToken, { name: 'Other Customer', email: `other.${suffix}@example.com` }, 201)).id;
});
after(async () => {
  if (server) await new Promise<void>(r => server.close(() => r()));
  if (db) {
    try { await db.default.connection.dropDatabase(); } catch { /* 尽量清理，不阻断收尾 */ }
    await db.default.disconnect();
  }
  if (memoryServer) await memoryServer.stop();
});

test('01 JWT is required', async () => { await request('GET', '/mail', '', undefined, 401); });
test('02 immediate SMTP/mock send uses durable task and legacy result', async () => {
  const result = await request('POST', '/letters', salesToken, { customerId, subject: 'V2.1 proposal', content: '<p>Hello {{name}}</p>', requestKey: randomUUID() }, 201);
  assert.equal(result.delivered, true); assert.equal(result.channel, 'mock'); assert.equal(result.letter.status, 'sent');
  assert.match(result.letter.content, /data-preheader="true"/);
  assert.match(result.letter.content, /data-compliance="unsubscribe"/);
  assert.match(result.letter.contentText, /Unsubscribe:/);
  sentId = result.letter.id; sentMessageId = result.letter.messageId; threadId = result.letter.threadId;
  const job = await models.DevelopmentLetter.findById(sentId); assert.equal(job?.attempts, 1); assert.deepEqual(job?.history.map(h => h.status), ['queued', 'sending', 'sent']);
});
test('P3 handoff transfers ownership, records timeline and is admin-only', async () => {
  const fixtureEmail = `handoff.${suffix}@example.test`;
  const created = await request('POST', '/customers', adminToken, {
    name: `Handoff fixture ${suffix}`,
    email: fixtureEmail,
    ownerId: salesId,
  }, 201);
  const transferred = await request('POST', `/customers/${created.id}/handoff`, adminToken, {
    ownerId: otherId,
    note: '客户已回复，请接手报价和后续沟通。',
  }, 200);
  assert.equal(transferred.ownerId, otherId);
  assert.equal(transferred.owner?.id, otherId);
  const timeline = await request('GET', `/customers/${created.id}/timeline`, adminToken);
  const event = timeline.items.find((item: { type: string }) => item.type === 'owner_changed');
  assert.equal(event?.ownerChange?.toOwnerId, otherId);
  assert.equal(event?.ownerChange?.note, '客户已回复，请接手报价和后续沟通。');

  await request('POST', `/customers/${created.id}/handoff`, salesToken, { ownerId: salesId }, 403);
});

test('03 repeat/concurrent request key sends exactly once', async () => {
  const key = randomUUID(); const payload = { customerId, subject: 'Idempotent', content: '<p>One</p>', requestKey: key };
  const results = await Promise.all(Array.from({ length: 5 }, () => request('POST', '/letters', salesToken, payload, 201)));
  assert.equal(new Set(results.map(r => r.letter.id)).size, 1);
  const job = await models.DevelopmentLetter.findById(results[0].letter.id); assert.equal(job?.attempts, 1);
});
test('04 scheduled task is stored without SMTP delivery', async () => { const id = await scheduled(); const job = await models.DevelopmentLetter.findById(id); assert.equal(job?.status, 'scheduled'); assert.equal(job?.attempts, 0); await queue.processMailJob(id, accepted); assert.equal((await models.DevelopmentLetter.findById(id))?.attempts, 0); });
test('05 due scheduled task runs through atomic claim', async () => { const id = await scheduled(); await due(id); let sends = 0; await Promise.all(Array.from({ length: 8 }, () => queue.processMailJob(id, async () => { sends++; return accepted(); }))); assert.equal(sends, 1); assert.equal((await models.DevelopmentLetter.findById(id))?.status, 'sent'); });
test('06 cancel prevents worker from sending', async () => { const id = await scheduled(); await request('POST', `/mail/${id}/cancel`, salesToken); await due(id); let sends = 0; await queue.processMailJob(id, async () => { sends++; return accepted(); }); assert.equal(sends, 0); assert.equal((await models.DevelopmentLetter.findById(id))?.status, 'cancelled'); });
test('06b customer reply cancels the scheduled remainder before SMTP', async () => {
  const outreach = await import('../src/services/outreach-followup.service');
  const day = 86_400_000;
  const replyEmail = `reply-stop.${suffix}@example.test`;
  const customer = await models.Customer.create({
    projectId, ownerId: salesId, name: `Reply stop ${suffix}`, email: replyEmail,
    status: 'contacted', source: 'manual', tags: [], outreachStep: 1,
    outreachLastAt: new Date(Date.now() - day), nextFollowUpAt: new Date(Date.now() + day),
  });
  const pending = await models.DevelopmentLetter.create({
    projectId, customerId: customer._id, recipientEmail: replyEmail, recipientName: customer.name,
    subject: 'Scheduled outreach remainder', content: '<p>Remainder</p>', contentText: 'Remainder',
    template: '', status: 'scheduled', channel: 'mock', outreachStep: 2,
    scheduledAt: new Date(Date.now() + 3_600_000), nextAttemptAt: new Date(Date.now() + 3_600_000),
    sentBy: salesId, attempts: 0, needsReview: false, effectsPending: false, history: [],
    requestKey: `reply-stop-pending-${suffix}`, inReplyTo: '<prior-outreach@fixture.test>',
  });
  await mailModels.MailMessage.create({
    projectId, customerId: customer._id, dedupKey: `reply-stop-${suffix}`, threadId: `reply-stop-${suffix}`,
    from: replyEmail, to: ['sales@example.com'], subject: 'Re: Scheduled outreach remainder',
    text: 'We are interested, please stop the sequence.', sentAt: new Date(), visibility: 'private',
  });

  await outreach.syncOutreachFollowUps(projectId);
  const syncedCustomer = await models.Customer.findById(customer._id).lean();
  assert.equal(syncedCustomer?.nextFollowUpAt, null);
  assert.ok(syncedCustomer?.outreachRepliedAt);
  assert.equal((await models.DevelopmentLetter.findById(pending._id))?.status, 'cancelled');

  // 模拟同步之后才由旧 worker claim 的竞态任务：投递适配器也不能被调用。
  const raced = await models.DevelopmentLetter.create({
    projectId, customerId: customer._id, recipientEmail: replyEmail, recipientName: customer.name,
    subject: 'Raced outreach remainder', content: '<p>Raced</p>', contentText: 'Raced',
    template: '', status: 'scheduled', channel: 'mock', outreachStep: 3,
    scheduledAt: new Date(Date.now() + 3_600_000), nextAttemptAt: new Date(Date.now() + 3_600_000),
    sentBy: salesId, attempts: 0, needsReview: false, effectsPending: false, history: [],
    requestKey: `reply-stop-raced-${suffix}`, inReplyTo: '<prior-outreach@fixture.test>',
  });
  await due(raced._id);
  let called = false;
  await queue.processMailJob(raced._id, async () => { called = true; return accepted(); });
  assert.equal(called, false);
  assert.equal((await models.DevelopmentLetter.findById(raced._id))?.status, 'cancelled');
});
test('07 transient failure backs off then succeeds', async () => { const id = await scheduled(); await due(id); await queue.processMailJob(id, async () => ({ accepted: false, channel: 'mock', durationMs: 0, retryable: true, error: 'temporary' })); let job = await models.DevelopmentLetter.findById(id); assert.equal(job?.status, 'retrying'); assert.ok(job?.nextAttemptAt && job.nextAttemptAt.getTime() > Date.now() - 100); await due(id); await queue.processMailJob(id, accepted); job = await models.DevelopmentLetter.findById(id); assert.equal(job?.status, 'sent'); assert.equal(job?.attempts, 2); });
test('08 bounded retries stop at max attempts', async () => { const id = await scheduled(); for (let i = 0; i < 3; i++) { await due(id); await queue.processMailJob(id, async () => ({ accepted: false, channel: 'mock', durationMs: 0, retryable: true, error: 'temporary' })); } assert.equal((await models.DevelopmentLetter.findById(id))?.status, 'failed'); });
test('09 ambiguous SMTP result is never automatically replayed', async () => { const id = await scheduled(); await due(id); await queue.processMailJob(id, async () => { throw new Error('secret-network-response'); }); const job = await models.DevelopmentLetter.findById(id); assert.equal(job?.status, 'failed'); assert.equal(job?.needsReview, true); assert.ok(!job?.error?.includes('secret-network')); await request('POST', `/letters/${id}/resend`, salesToken, {}, 409); });
test('10 stale sending recovered as needs-review, never resent', async () => { const id = await scheduled(); await models.DevelopmentLetter.updateOne({ _id: id }, { $set: { status: 'sending', claimedAt: new Date(0) } }); await queue.runMailQueue(); const job = await models.DevelopmentLetter.findById(id); assert.equal(job?.status, 'failed'); assert.equal(job?.needsReview, true); });
test('11 sender/customer permission revocation cancels pending mail', async () => { const id = await scheduled(); await models.Customer.updateOne({ _id: customerId }, { $set: { ownerId: otherId } }); await due(id); await queue.processMailJob(id, accepted); assert.equal((await models.DevelopmentLetter.findById(id))?.status, 'cancelled'); await models.Customer.updateOne({ _id: customerId }, { $set: { ownerId: salesId } }); });
test('12 inbound MIME matches customer normalized sender email', async () => { const doc = await sync.importMail(mime(`received-${suffix}`, email.toUpperCase(), { reply: sentMessageId, attachment: true }), 'fixture'); incomingId = String(doc._id); assert.equal(String(doc.customerId), customerId); assert.equal(doc.from, email); assert.equal(doc.to[0], 'sales@example.com'); assert.equal(doc.cc[0], 'copy@example.com'); assert.ok(doc.text.includes('Hello CRM')); });
test('13 duplicate Message-ID import is idempotent including concurrent imports', async () => { const docs = await Promise.all(Array.from({ length: 4 }, () => sync.importMail(mime(`received-${suffix}`), 'fixture'))); assert.deepEqual([...new Set(docs.map(d => String(d._id)))], [incomingId]); });
test('14 missing Message-ID uses stable source hash', async () => { const source = Buffer.from(`From: ${email}\r\nTo: sales@example.com\r\nSubject: No ID\r\n\r\nSame body`); const a = await sync.importMail(source, 'fixture'); const b = await sync.importMail(source, 'fixture'); assert.equal(String(a._id), String(b._id)); });
test('15 hostile HTML and tracking content removed', async () => { const doc = await mailModels.MailMessage.findById(incomingId); assert.ok(!/script|<img|tracker/.test(doc!.html)); const html = security.safeMailHtml('<svg onload=alert(1)></svg><a href="javascript:alert(1)">link</a><p style="background:url(https://bad)">safe</p><iframe srcdoc="bad"></iframe>'); assert.ok(!/onload|javascript|iframe|style=/.test(html)); assert.ok(html.includes('safe')); });
test('16 allowed attachment preserved and malicious attachment blocked', async () => { const doc = await mailModels.MailMessage.findById(incomingId).select('+attachments.filename'); assert.equal(doc?.attachments.length, 2); assert.ok(doc?.attachments[0].filename); assert.ok(doc?.attachments[1].blocked); assert.ok(!doc?.attachments[1].filename); });
test('17 attachment download needs JWT and customer scope', async () => { const doc = await mailModels.MailMessage.findById(incomingId); const id = String(doc!.attachments[0]._id); const url = `/mail/${incomingId}/attachments/${id}`; await request('GET', url, otherToken, undefined, 404); await request('GET', url, '', undefined, 401); const r = await fetch(base + url, { headers: { Authorization: `Bearer ${salesToken}` } }); assert.equal(r.status, 200); assert.match(r.headers.get('content-disposition')!, /^attachment/); assert.equal(await r.text(), '%PDF-1.4 fixture'); });
test('18 attachment size, spoofed type and unsafe extension rejected', () => { assert.equal(security.attachmentAllowed('bad.exe', 'application/pdf', Buffer.from('%PDF-x'), 100), false); assert.equal(security.attachmentAllowed('fake.pdf', 'application/pdf', Buffer.from('MZ'), 100), false); assert.equal(security.attachmentAllowed('a.txt', 'text/plain', Buffer.from('12345'), 4), false); });
test('19 unknown email never creates a customer', async () => { const count = await models.Customer.countDocuments(); const doc = await sync.importMail(mime(`unknown-${suffix}`, sender), 'fixture'); unknownId = String(doc._id); assert.equal(doc.customerId, null); assert.equal(await models.Customer.countDocuments(), count); });
test('20 unknown mailbox remains admin-only while personal sync status is safe', async () => { await request('GET', '/mail?folder=unknown', salesToken, undefined, 404); await request('GET', `/mail/${unknownId}`, salesToken, undefined, 404); await request('POST', `/mail/${unknownId}/read`, salesToken, { read: true }, 404); await request('POST', `/mail/${unknownId}/link`, salesToken, { customerId }, 404); const status = await request('GET', '/mail/status', salesToken); assert.equal(status.enabled, false); await request('POST', '/mail/sync', salesToken, {}, 404); });
test('21 administrators see unknown mail; ordinary inbox does not leak', async () => { const unknown = await request('GET', '/mail?folder=unknown'); assert.ok(unknown.items.some((m: { id: string }) => m.id === unknownId)); const own = await request('GET', '/mail', salesToken); assert.ok(!own.items.some((m: { id: string }) => m.id === unknownId)); });
test('22 manual customer association exposes only to new owner', async () => { await request('POST', `/mail/${unknownId}/link`, adminToken, { customerId }); const d = await request('GET', `/mail/${unknownId}`, salesToken); assert.equal(d.customer.id, customerId); await request('GET', `/mail/${unknownId}`, otherToken, undefined, 404); await request('POST', `/mail/${unknownId}/link`, adminToken, { customerId: otherCustomerId }, 409); });
test('H-03 HTTP unknown-mail preview requires admin and cannot create customers without approval', async () => {
  const unknown = await sync.importMail(mime(`h03-agent-unknown-${suffix}`, `h03.${suffix}@safe-unknown.example`, { subject: 'Company: Example Trading' }), 'fixture');
  const id = String(unknown._id);
  const count = await models.Customer.countDocuments();
  const payload = { mailId: id, idempotencyKey: `h03-preview-${randomUUID()}` };
  await request('POST', '/agent/mail-customer/previews', salesToken, payload, 404);
  await request('POST', '/agent/mail-customer/previews', ironSalesToken, payload, 404, ironhueProjectId);
  const preview = await request('POST', '/agent/mail-customer/previews', adminToken, payload, 201);
  assert.equal(preview.sourceKind, 'mail');
  assert.equal(preview.sourceMailId, id);
  assert.ok(preview.facts.some((item: { field: string; mailId: string }) => item.field === 'email' && item.mailId === id));
  await request('GET', `/agent/scratchpad-customer/previews/${preview.id}`, salesToken, undefined, 404);
  await request('POST', `/agent/scratchpad-customer/previews/${preview.id}/confirm`, salesToken, {
    expectedVersion: preview.version, idempotencyKey: `h03-denied-${randomUUID()}`, duplicateAcknowledged: true }, 404);
  assert.equal(await models.Customer.countDocuments(), count);
  assert.equal(await models.DevelopmentLetter.countDocuments({ recipientEmail: unknown.from }), 0);
  assert.equal((await request('POST', '/agent/mail-customer/previews', adminToken, payload, 201)).id, preview.id);
});
test('H-03 personal-mailbox unknown message cannot be linked to another owner', async () => {
  const mail = await mailModels.MailMessage.create({ projectId, dedupKey: `personal-unknown-${randomUUID()}`,
    customerId: null, mailboxUserId: salesId, threadId: `personal-unknown-${randomUUID()}`,
    messageId: `<personal-unknown-${randomUUID()}@fixture.test>`, subject: 'Private inbox',
    from: `personal.${suffix}@private-mailbox.example`, to: ['sales@example.com'], text: 'Hello', sentAt: new Date() });
  await request('POST', `/mail/${mail._id}/link`, adminToken, { customerId: otherCustomerId }, 404);
  await request('GET', `/mail/${mail._id}`, otherToken, undefined, 404);
  assert.equal((await mailModels.MailMessage.findById(mail._id))?.customerId, null);
});
test('23 Message-ID and In-Reply-To join outgoing/incoming thread', async () => { const d = await request('GET', `/mail/${incomingId}`, salesToken); assert.equal(d.mail.threadId, threadId); assert.ok(d.thread.some((m: { id: string }) => m.id === sentId)); });
test('24 reply uses queue, original sender, Re: and reference headers', async () => { const result = await request('POST', `/mail/${incomingId}/reply`, salesToken, { subject: 'ignored', content: '<p>Thank you</p>', recipientEmail: 'wrong@example.com', requestKey: randomUUID() }, 201); const doc = await models.DevelopmentLetter.findById(result.letter.id); assert.equal(doc?.recipientEmail, email); assert.equal(doc?.subject, 'Re: V2.1 proposal'); assert.equal(doc?.attempts, 1); assert.equal(doc?.threadId, threadId); assert.ok(doc?.references.includes(`<received-${suffix}@fixture.test>`)); const next = await sync.importMail(mime(`second-${suffix}`, email, { reply: doc?.messageId }), 'fixture'); assert.equal(next.threadId, threadId); });
test('25 subject fallback stays within same customer', async () => { const doc = await sync.importMail(mime(`fallback-${suffix}`, email), 'fixture'); assert.equal(doc.threadId, threadId); const other = await sync.importMail(mime(`forged-${suffix}`, `other.${suffix}@example.com`, { reply: sentMessageId }), 'fixture'); assert.notEqual(other.threadId, threadId); });
test('26 read/unread is per user and can be toggled', async () => { await request('POST', `/mail/${incomingId}/read`, salesToken, { read: true }); assert.equal((await request('GET', `/mail/${incomingId}`, salesToken)).mail.read, true); assert.equal((await request('GET', `/mail/${incomingId}`, adminToken)).mail.read, false); await request('POST', `/mail/${incomingId}/read`, salesToken, { read: false }); assert.equal((await request('GET', `/mail/${incomingId}`, salesToken)).mail.read, false); });
test('27 existing customer Timeline includes received, sent and reply events', async () => { const timeline = await request('GET', `/customers/${customerId}/timeline`, salesToken); assert.ok(timeline.items.some((e: { type: string; mail?: { id: string; attachmentCount?: number } }) => e.type === 'mail_received' && e.mail?.id === incomingId && (e.mail.attachmentCount ?? 0) === 2)); assert.ok(timeline.items.filter((e: { type: string }) => e.type === 'letter').length >= 3); });
test('27b customer reply-mails exposes attachments and download route enforces owner scope', async () => {
  const replies = await request('GET', `/customers/${customerId}/reply-mails`, salesToken);
  const hit = replies.items.find((m: { id: string }) => m.id === incomingId);
  assert.ok(hit, 'incoming mail should appear in reply-mails');
  assert.equal(hit.attachments.length, 2);
  const allowedAtt = hit.attachments.find((a: { name: string }) => a.name === 'quote.pdf');
  const blockedAtt = hit.attachments.find((a: { name: string }) => a.name === 'malware.exe');
  assert.ok(allowedAtt?.id && !allowedAtt.blocked);
  assert.ok(blockedAtt?.blocked);

  const attUrl = `/customers/${customerId}/reply-mails/${incomingId}/attachments/${allowedAtt.id}`;
  await request('GET', attUrl, otherToken, undefined, 404);
  await request('GET', attUrl, '', undefined, 401);
  const okResp = await fetch(base + attUrl, { headers: { Authorization: `Bearer ${salesToken}` } });
  assert.equal(okResp.status, 200);
  assert.match(okResp.headers.get('content-disposition')!, /^attachment/);
  assert.equal(await okResp.text(), '%PDF-1.4 fixture');
  await request('GET', `/customers/${customerId}/reply-mails/${incomingId}/attachments/${blockedAtt.id}`, salesToken, undefined, 404);

  // Also verify newly added safe formats (.xlsx, .csv, .webp)
  assert.equal(security.attachmentAllowed('sheet.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', Buffer.from([80, 75, 3, 4, 1]), 100), true);
  assert.equal(security.attachmentAllowed('data.csv', 'text/csv', Buffer.from('a,b\n1,2\n'), 100), true);
  assert.equal(security.attachmentAllowed('photo.webp', 'image/webp', Buffer.from('RIFF\x00\x00\x00\x00WEBP'), 100), true);
});
test('28 cross-owner outbound, cancellation, reply and legacy customer filters return 404', async () => { await request('GET', `/mail/${sentId}?direction=outbound`, otherToken, undefined, 404); await request('POST', `/mail/${sentId}/cancel`, otherToken, {}, 404); await request('POST', `/mail/${incomingId}/reply`, otherToken, { subject: 'reply', content: '<p>x</p>' }, 404); await request('GET', `/letters?customerId=${customerId}`, otherToken, undefined, 404); });
test('29 admin reads all owners and thread members remain scoped', async () => { assert.equal((await request('GET', `/mail/${incomingId}`)).customer.id, customerId); const original = await mailModels.MailMessage.findOne({ customerId: otherCustomerId }); await mailModels.MailMessage.updateOne({ _id: original!._id }, { $set: { threadId } }); const d = await request('GET', `/mail/${incomingId}`, salesToken); assert.ok(!d.thread.some((m: { id: string }) => m.id === String(original!._id))); });
test('30 invalid schedule and malformed API bodies rejected', async () => { await request('POST', '/letters', salesToken, { customerId, subject: 'Bad', content: '<p>x</p>', scheduledAt: new Date(0).toISOString() }, 400); await request('POST', `/mail/${incomingId}/read`, salesToken, { read: 'false' }, 422); await request('GET', '/mail/not-an-id', salesToken, undefined, 422); });
test('31 SMTP missing config fails without silently using mock', async () => { config.MAIL_TRANSPORT = 'smtp'; const mailer = await import('../src/services/mailer.service'); const r = await mailer.sendMail({ to: email, subject: 'test', html: '<p>x</p>' }); assert.equal(r.accepted, false); assert.equal(r.channel, 'smtp'); config.MAIL_TRANSPORT = 'mock'; });
test('32 raw credential-like errors never reach mail error messages', () => { for (const protocol of ['SMTP', 'IMAP'] as const) { const message = security.mailError({ code: 'EAUTH', message: 'password=TOPSECRET jwt=TOPSECRET' }, protocol); assert.ok(!message.includes('TOPSECRET')); assert.ok(message.includes('身份验证')); } });
test('33 IMAP missing config is recorded and next cycle remains usable', async () => { config.IMAP_ENABLED = true; config.IMAP_HOST = undefined; config.IMAP_USER = undefined; config.IMAP_PASSWORD = undefined; await sync.syncInbox(); const state = await mailModels.MailSyncState.findById(sync.mailboxKey()); assert.match(state!.lastError!, /配置不完整/); assert.ok(!state?.leaseOwner); });
test('34 IMAP sync persists UID cursor and isolates poison mail', async () => {
  config.IMAP_HOST = 'fixture.test'; config.IMAP_USER = 'fixture'; config.IMAP_PASSWORD = 'DO-NOT-LOG'; config.IMAP_SECURE = false;
  let attempts = 0;
  const fake = { on() {}, close() {}, async connect() {}, mailbox: { uidValidity: 1n, uidNext: 4 }, async getMailboxLock() { return { release() {} }; }, async search() { return [1, 2, 3]; }, async fetchOne(uid: number, query: { size?: boolean }) { if (query.size) return { size: 1024 }; if (uid === 2 && attempts++ === 0) throw new Error('DO-NOT-LOG'); return { source: mime(`imap-${suffix}-${uid}`) }; } };
  const factory = (options: any) => { assert.equal(options.logger, false); assert.equal(options.doSTARTTLS, true); return fake as unknown as ImapFlow; };
  await sync.syncInbox(factory); let state = await mailModels.MailSyncState.findById(sync.mailboxKey()); assert.equal(state?.lastUid, 3); assert.deepEqual(state?.failedUids.toObject(), [2]); assert.ok(!state?.lastError?.includes('DO-NOT-LOG'));
  await sync.syncInbox(factory); state = await mailModels.MailSyncState.findById(sync.mailboxKey()); assert.deepEqual(state?.failedUids.toObject(), []); assert.ok(state?.lastSyncAt); assert.equal(await mailModels.MailMessage.countDocuments({ messageId: `<imap-${suffix}-1@fixture.test>` }), 1);
});
test('35 IMAP authentication errors are sanitized and lease released', async () => { const fake = { on() {}, close() {}, async connect() { throw { authenticationFailed: true, message: 'DO-NOT-LOG' }; } }; await sync.syncInbox(() => fake as unknown as ImapFlow); const state = await mailModels.MailSyncState.findById(sync.mailboxKey()); assert.match(state!.lastError!, /身份验证/); assert.ok(!state?.leaseOwner); config.IMAP_ENABLED = false; });
test('36 worker disables a pending task for disabled sender', async () => { const id = await scheduled(); await models.User.updateOne({ _id: salesId }, { $set: { status: 'disabled' } }); await due(id); await queue.processMailJob(id, accepted); assert.equal((await models.DevelopmentLetter.findById(id))?.status, 'cancelled'); await models.User.updateOne({ _id: salesId }, { $set: { status: 'active' } }); });
test('37 customer archive preserves the original mail and deduplication key', async () => {
  const c = await request('POST', '/customers', adminToken, { name: 'Archive mail', email: `archive.${suffix}@example.com`, ownerId: adminId }, 201);
  const source = mime(`archive-${suffix}`, `archive.${suffix}@example.com`, { attachment: true });
  const original = await sync.importMail(source, 'fixture');
  await request('DELETE', `/customers/${c.id}`, adminToken, undefined, hasTransactions ? 200 : 409);
  await request('GET', `/mail/${original._id}`, adminToken, undefined, hasTransactions ? 404 : 200);
  const repeated = await sync.importMail(source, 'fixture');
  assert.equal(repeated.id, original.id);
  assert.equal(repeated.html, original.html);
  assert.equal(repeated.attachments.length, original.attachments.length);
});
test('38 oversized message and missing sender fail independently', async () => { await assert.rejects(sync.importMail(Buffer.from('Subject: Broken\r\n\r\nNo sender'), 'fixture')); const prior = config.IMAP_MAX_MESSAGE_SIZE; config.IMAP_MAX_MESSAGE_SIZE = 4; await assert.rejects(sync.importMail(Buffer.alloc(5), 'fixture')); config.IMAP_MAX_MESSAGE_SIZE = prior; const d = await sync.importMail(mime(`valid-after-broken-${suffix}`), 'fixture'); assert.ok(d._id); });

test('39 real Nodemailer SMTP protocol preserves headers and classifies 450/550', async () => {
  const interruptedId = await scheduled();
  await due(interruptedId);
  let rejection = 0; let data = ''; let deliveries = 0;
  const envelope: string[] = [];
  const sockets = new Set<net.Socket>();
  const smtpServer = net.createServer(socket => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket)); socket.write('220 fixture ESMTP\r\n');
    let buffer = ''; let inData = false;
    socket.on('data', chunk => {
      buffer += chunk.toString(); let end;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 2);
        if (inData) { if (line === '.') { deliveries++; inData = false; socket.write('250 accepted\r\n'); } else data += line + '\r\n'; continue; }
        if (/^EHLO/i.test(line)) socket.write('250-fixture\r\n250 AUTH PLAIN\r\n');
        else if (/^AUTH/i.test(line)) socket.write('235 authenticated\r\n');
        else if (/^RCPT/i.test(line)) {
          envelope.push(line);
          socket.write(rejection || line.includes('reject-copy@example.test') ? `${rejection || 550} rejected\r\n` : '250 accepted\r\n');
        }
        else if (/^DATA/i.test(line)) { inData = true; socket.write('354 send data\r\n'); }
        else if (/^QUIT/i.test(line)) socket.end('221 goodbye\r\n');
        else socket.write('250 ok\r\n');
      }
    });
  });
  await new Promise<void>(r => smtpServer.listen(0, '127.0.0.1', r));
  const mailer = await import('../src/services/mailer.service');
  Object.assign(config, { MAIL_TRANSPORT: 'smtp', smtpConfigured: true, SMTP_HOST: '127.0.0.1', SMTP_PORT: (smtpServer.address() as net.AddressInfo).port, SMTP_SECURE: false, SMTP_REQUIRE_TLS: false, SMTP_USER: 'fixture', SMTP_PASS: 'fixture-only' });
  try {
    const payload = { to: 'fixture@example.com', subject: 'Protocol check', html: '<p>Fixture</p>', messageId: '<protocol@fixture>', inReplyTo: '<original@fixture>', references: ['<original@fixture>'] };
    const blocked = await mailer.sendMail({ ...payload, requireUnsubscribe: true });
    assert.equal(blocked.accepted, false);
    assert.equal(deliveries, 0);
    const ok = await mailer.sendMail(payload); assert.equal(ok.accepted, true); assert.equal(deliveries, 1); assert.match(data, /Message-ID: <protocol@fixture>/i); assert.match(data, /In-Reply-To: <original@fixture>/i); assert.match(data, /References: <original@fixture>/i);
    rejection = 450; const temporary = await mailer.sendMail(payload); assert.equal(temporary.retryable, true); assert.equal(temporary.uncertain, false);
    rejection = 550; const permanent = await mailer.sendMail(payload); assert.equal(permanent.retryable, false); assert.equal(permanent.uncertain, false); assert.equal(deliveries, 1);

    rejection = 0;
    let writeFailure: { mock: { restore(): void } } | undefined;
    try {
      await assert.rejects(queue.processMailJob(interruptedId, async queued => {
        const result = await mailer.sendMail(queued);
        assert.equal(result.accepted, true);
        assert.ok(queued.messageId && data.includes(queued.messageId));
        assert.match(data, /List-Unsubscribe-Post: List-Unsubscribe=One-Click/i);
        writeFailure = mock.method(models.DevelopmentLetter, 'updateOne', () => {
          throw new Error('synthetic terminal write failure');
        });
        return result;
      }), /synthetic terminal write failure/);
    } finally {
      writeFailure?.mock.restore();
    }
    assert.equal(deliveries, 2);
    assert.equal((await models.DevelopmentLetter.findById(interruptedId))?.status, 'sending');
    await models.DevelopmentLetter.updateOne({ _id: interruptedId }, { $set: { claimedAt: new Date(0) } });
    await queue.runMailQueue();
    const recovered = await models.DevelopmentLetter.findById(interruptedId);
    assert.equal(recovered?.needsReview, true);
    assert.equal(recovered?.attempts, 1);
    await request('POST', `/letters/${interruptedId}/resend`, salesToken, {}, 409);
    // The receiver already holds this exact Message-ID. Resolve the pending job using that receipt.
    assert.ok(recovered?.messageId && data.includes(recovered.messageId));
    const countBeforeResolution = (await models.Customer.findById(customerId))!.letterCount;
    await request('POST', `/mail/${interruptedId}/resolve`, adminToken, { outcome: 'sent' });
    await queue.runMailQueue();
    const resolved = await models.DevelopmentLetter.findById(interruptedId);
    assert.equal(resolved?.messageId, recovered.messageId);
    assert.equal(resolved?.status, 'sent');
    assert.equal(resolved?.needsReview, false);
    assert.equal(resolved?.attempts, 1);
    assert.equal((await models.Customer.findById(customerId))!.letterCount, countBeforeResolution + 1);
    await request('POST', `/mail/${interruptedId}/resolve`, adminToken, { outcome: 'sent' }, 409);
    assert.equal(deliveries, 2);

    data = ''; envelope.length = 0;
    const partial = await mailer.sendMail({ ...payload,
      cc: ['keep-copy@example.test', 'reject-copy@example.test'], bcc: ['hidden-copy@example.test'],
    });
    assert.deepEqual(partial.partialDelivery, { accepted: 3, rejected: 1 });
    assert.equal(partial.accepted, true);
    assert.equal(partial.retryable, undefined);
    assert.equal(deliveries, 3);
    assert.deepEqual(envelope.sort(), ['fixture@example.com', 'keep-copy@example.test', 'reject-copy@example.test', 'hidden-copy@example.test']
      .map(address => `RCPT TO:<${address}>`).sort());
    assert.match(data, /^Cc: .*keep-copy@example\.test/im);
    assert.doesNotMatch(data, /^Bcc:|hidden-copy@example\.test/im);
  } finally {
    mailer.closeMailer(); for (const socket of sockets) socket.destroy();
    await new Promise<void>(r => smtpServer.close(() => r()));
    Object.assign(config, { MAIL_TRANSPORT: 'mock', smtpConfigured: false, SMTP_USER: undefined, SMTP_PASS: undefined });
  }
});

test('40 new worker process resumes persisted scheduled task', async () => {
  const id = await scheduled(); await due(id);
  const child = spawn(process.execPath, ['--require', './tests/os-user-info.cjs', '--import', 'tsx', 'tests/resume-worker.ts', id], {
    cwd: process.cwd(), env: { ...process.env, MONGODB_URI: mailTestMongoUri, TEST_DB_NAME: `v21_mail_tests_${suffix}`, MAIL_TRANSPORT: 'mock', IMAP_ENABLED: 'false' }, stdio: 'pipe', windowsHide: true,
  });
  let output = ''; child.stdout.on('data', d => { output += d; }); child.stderr.on('data', d => { output += d; });
  const code = await new Promise<number | null>(r => child.on('exit', r));
  assert.equal(code, 0, output); const job = await models.DevelopmentLetter.findById(id); assert.equal(job?.status, 'sent'); assert.equal(job?.attempts, 1);
});

test('previously queued generated links use the current origin and retain the original tokens', async () => {
  const oldOrigin = 'http://localhost:5173';
  const key = tracking.generateTrackingToken();
  const click = tracking.generateTrackingToken();
  const id = await scheduled();
  const original = await models.DevelopmentLetter.findById(id);
  assert.ok(original);
  const oldFooter = original.content.match(/<div data-compliance="unsubscribe"[\s\S]*?<\/div>/)?.[0];
  assert.ok(oldFooter);
  await models.DevelopmentLetter.updateOne({ _id: id }, { $set: {
    content: original.content.replaceAll('https://crm.fixture.test', oldOrigin),
    contentText: original.contentText.replaceAll('https://crm.fixture.test', oldOrigin),
    deliveryContent: `<a href="${oldOrigin}/api/tracking/c/${click}">Catalog</a><img src="${oldOrigin}/api/tracking/o/${key}.gif">` + oldFooter.replaceAll('https://crm.fixture.test', oldOrigin),
    tracking: { prepared: true, enabled: false, openTokenHash: tracking.hashTrackingToken(key), links: [{ tokenHash: tracking.hashTrackingToken(click), originalUrl: 'https://catalog.fixture.test/item' }] },
  } });
  await due(id);
  await queue.processMailJob(id, async payload => {
    assert.ok(!payload.html.includes(oldOrigin) && !payload.text?.includes(oldOrigin));
    assert.ok(payload.html.includes(`https://crm.fixture.test/api/tracking/o/${key}.gif`));
    assert.ok(payload.html.includes(`https://crm.fixture.test/api/tracking/c/${click}`));
    assert.equal((payload.html.match(/data-compliance=/g) ?? []).length, 1);
    assert.match(payload.headers?.['List-Unsubscribe'] ?? '', /^<https:\/\/crm\.fixture\.test\/api\/unsubscribe\//);
    return accepted();
  });
  assert.equal((await models.DevelopmentLetter.findById(id))?.status, 'sent');
  assert.equal((await models.DevelopmentLetter.findById(id))?.tracking?.enabled, true);
});

test('generated one-click opt-out cancels the intended buyer’s queued outreach through HTTP', async () => {
  const recipient = `opt-out-${suffix}@example.test`;
  const created = await request('POST', '/customers', salesToken, { name: 'Fictional opt-out buyer', email: recipient }, 201);
  const id = await scheduled({ customerId: created.id });
  const unrelated = await scheduled();
  const queued = await models.DevelopmentLetter.findById(id);
  const link = queued?.contentText.match(/Unsubscribe: (https:\/\/\S+)/)?.[1];
  assert.ok(link);
  const url = new URL(link);
  assert.equal(url.origin, 'https://crm.fixture.test');
  const localPath = base + url.pathname.slice('/api'.length);
  assert.equal((await fetch(localPath)).status, 200);
  assert.equal((await models.DevelopmentLetter.findById(id))?.status, 'scheduled');
  const oneClick = await fetch(localPath, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click',
  });
  assert.equal(oneClick.status, 200);
  assert.equal((await models.DevelopmentLetter.findById(id))?.status, 'cancelled');
  assert.equal((await models.DevelopmentLetter.findById(unrelated))?.status, 'scheduled');
  assert.equal(await models.EmailSuppression.countDocuments({ email: recipient, reason: 'unsubscribe' }), 1);
});

test('41 sent jobs cannot be cancelled or delivered twice', async () => { await request('POST', `/mail/${sentId}/cancel`, salesToken, {}, 409); let sends = 0; await queue.processMailJob(sentId, async () => { sends++; return accepted(); }); assert.equal(sends, 0); });
test('42 scheduled replies retain conversation and original recipient', async () => { const r = await request('POST', `/mail/${incomingId}/reply`, salesToken, { subject: 'Reply', content: '<p>Later</p>', scheduledAt: new Date(Date.now() + 600000).toISOString(), requestKey: randomUUID() }, 201); assert.equal(r.letter.status, 'scheduled'); const job = await models.DevelopmentLetter.findById(r.letter.id); assert.equal(job?.threadId, threadId); assert.equal(job?.recipientEmail, email); });
test('43 unknown mail cannot be replied to before association', async () => { const doc = await sync.importMail(mime(`another-unknown-${suffix}`, 'unmatched@example.com'), 'fixture'); await request('POST', `/mail/${doc._id}/reply`, adminToken, { subject: 'reply', content: '<p>x</p>' }, 400); });
test('44 pagination cannot expose another salesperson mail', async () => { const data = await request('GET', '/mail?limit=1&page=1', otherToken); assert.ok(data.items.length <= 1); assert.ok(data.items.every((m: { customerId: string }) => m.customerId === otherCustomerId)); });

test('45 concurrent jobs increment customer counter once each, including recovery', async () => {
  const before = (await models.Customer.findById(customerId))!.letterCount;
  const ids = await Promise.all(Array.from({ length: 5 }, () => scheduled()));
  await Promise.all(ids.map(due)); await Promise.all(ids.map(id => queue.processMailJob(id, accepted)));
  assert.equal((await models.Customer.findById(customerId))!.letterCount, before + 5);
  await models.DevelopmentLetter.updateMany({ _id: { $in: ids } }, { $set: { effectsPending: true } });
  await queue.runMailQueue(); assert.equal((await models.Customer.findById(customerId))!.letterCount, before + 5);
});
test('46 administrator resolves uncertainty without automatic resend', async () => {
  const id = await scheduled(); await due(id); await queue.processMailJob(id, async () => { throw new Error('ambiguous'); });
  await request('POST', `/mail/${id}/resolve`, salesToken, { outcome: 'sent' }, 404);
  const before = (await models.Customer.findById(customerId))!.letterCount;
  await request('POST', `/mail/${id}/resolve`, adminToken, { outcome: 'sent' }); await queue.runMailQueue();
  assert.equal((await models.Customer.findById(customerId))!.letterCount, before + 1);
  assert.equal((await models.DevelopmentLetter.findById(id))!.attempts, 1);
  await request('POST', `/mail/${id}/resolve`, adminToken, { outcome: 'not_sent' }, 409);
});
test('47 archiving a customer cancels and retains the pending send', async () => {
  const c = await request('POST', '/customers', salesToken, { name: 'Archive scheduled', email: `archive-task.${suffix}@example.com` }, 201);
  const id = await scheduled({ customerId: c.id });
  await request('DELETE', `/customers/${c.id}`, salesToken, undefined, hasTransactions ? 200 : 409);
  assert.equal((await models.DevelopmentLetter.findById(id))?.status, hasTransactions ? 'cancelled' : 'scheduled');
  if (hasTransactions) await due(id);
  let sends = 0;
  await queue.processMailJob(id, async () => { sends++; return accepted(); });
  assert.equal(sends, 0);
});
test('48 real ImapFlow protocol imports raw MIME with durable UID and dedup', async () => {
  const source = mime(`protocol-imap-${suffix}`, email, { reply: sentMessageId });
  const sockets = new Set<net.Socket>(); let fetches = 0;
  const imapServer = net.createServer(socket => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket)); socket.on('error', () => {});
    socket.write('* OK [CAPABILITY IMAP4rev1] fixture ready\r\n'); let buffer = '';
    socket.on('data', chunk => {
      buffer += chunk.toString(); let end;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 2); const tag = line.split(' ')[0];
        if (/ CAPABILITY/i.test(line)) socket.write(`* CAPABILITY IMAP4rev1\r\n${tag} OK capability\r\n`);
        else if (/ LOGIN /i.test(line)) socket.write(`${tag} OK authenticated\r\n`);
        else if (/ (LIST|LSUB) /i.test(line)) socket.write(`* LIST (\\HasNoChildren) "/" "INBOX"\r\n${tag} OK list\r\n`);
        else if (/ (EXAMINE|SELECT) /i.test(line)) socket.write(`* FLAGS (\\Seen)\r\n* 1 EXISTS\r\n* OK [UIDVALIDITY 7] valid\r\n* OK [UIDNEXT 2] next\r\n${tag} OK [READ-ONLY] selected\r\n`);
        else if (/ SEARCH /i.test(line)) socket.write(`* SEARCH 1\r\n${tag} OK search\r\n`);
        else if (/ FETCH /i.test(line)) {
          fetches++;
          if (/BODY/i.test(line)) socket.write(Buffer.concat([Buffer.from(`* 1 FETCH (UID 1 BODY[]<0> {${source.length}}\r\n`), source, Buffer.from(`)\r\n${tag} OK fetched\r\n`)]));
          else socket.write(`* 1 FETCH (UID 1 RFC822.SIZE ${source.length})\r\n${tag} OK fetched\r\n`);
        } else if (/ LOGOUT/i.test(line)) socket.end(`* BYE closing\r\n${tag} OK logout\r\n`);
        else socket.write(`${tag} OK done\r\n`);
      }
    });
  });
  await new Promise<void>(r => imapServer.listen(0, '127.0.0.1', r));
  const { ImapFlow: ActualImapFlow } = await import('imapflow');
  Object.assign(config, { IMAP_ENABLED: true, IMAP_HOST: 'protocol-fixture', IMAP_USER: 'fixture', IMAP_PASSWORD: 'fixture-only' });
  const factory = (options: ConstructorParameters<typeof ActualImapFlow>[0]) => new ActualImapFlow({ ...options, host: '127.0.0.1', port: (imapServer.address() as net.AddressInfo).port, secure: false, doSTARTTLS: false, socketTimeout: 3000 });
  try {
    await sync.syncInbox(factory); const state = await mailModels.MailSyncState.findById(sync.mailboxKey());
    assert.equal(state?.lastUid, 1, state?.lastError || 'missing cursor'); assert.equal(state?.uidValidity, '7'); assert.equal(fetches, 2);
    const doc = await mailModels.MailMessage.findOne({ messageId: `<protocol-imap-${suffix}@fixture.test>` }); assert.equal(String(doc?.customerId), customerId); assert.equal(doc?.threadId, threadId);
    await sync.syncInbox(factory); assert.equal(fetches, 2); assert.equal(await mailModels.MailMessage.countDocuments({ messageId: `<protocol-imap-${suffix}@fixture.test>` }), 1);
  } finally { config.IMAP_ENABLED = false; for (const socket of sockets) socket.destroy(); await new Promise<void>(r => imapServer.close(() => r())); }
});

test('49 customer email unique partial index builds on MongoDB', async () => {
  await models.Customer.init(); const indexes = await models.Customer.collection.indexes();
  assert.ok(indexes.some(i => i.name === 'projectId_1_email_1' && i.unique));
  await assert.rejects(models.Customer.create({ projectId, name: 'Duplicate', email }), (error: unknown) => (error as { code: number }).code === 11000);
});
test('50 explicit legacy resend creates a new record and preserves thread', async () => {
  const result = await request('POST', `/letters/${sentId}/resend`, salesToken, {}, 201);
  assert.notEqual(result.letter.id, sentId); assert.equal(result.letter.threadId, threadId); assert.equal(result.delivered, true);
});
test('51 reusing request key with changed body returns conflict', async () => {
  const requestKey = randomUUID();
  await request('POST', '/letters', salesToken, { customerId, subject: 'Stable key', content: '<p>Original</p>', requestKey }, 201);
  await request('POST', '/letters', salesToken, { customerId, subject: 'Stable key', content: '<p>Changed</p>', requestKey }, 409);
});
test('52 safe typography remains while CSS URLs and active content are removed', () => {
  const result = security.safeMailHtml('<p style="color: #336699; font-size: 16px; background-image: url(https://bad)">Hello</p>');
  assert.match(result, /color:#336699/); assert.match(result, /font-size:16px/); assert.ok(!result.includes('url('));
});

test('53 tracking tokens are random, URL-safe and do not expose identifiers', () => {
  const tokens = Array.from({ length: 100 }, () => tracking.generateTrackingToken());
  assert.equal(new Set(tokens).size, tokens.length);
  assert.ok(tokens.every(token => /^[A-Za-z0-9_-]{43}$/.test(token)));
  assert.ok(tokens.every(token => !token.includes(customerId) && !token.includes(email)));
});

let trackedId = '', openToken = '', clickToken = '';
const trackedTarget = 'https://www.example.com/catalog?campaign=v25';
test('54 HTML instrumentation tracks only eligible external links and retry reuses identical tokens', async () => {
  const id = await scheduled({
    subject: 'V2.5 tracking',
    content: `<p><a href="${trackedTarget}">Catalog</a> <a href="https://example.org/unsubscribe?id=1">Preferences</a> <a href="https://example.org/preferences">Unsubscribe</a> <a href="https://crm.fixture.test/customers/1">CRM</a></p>`,
  });
  trackedId = id;
  await due(id);
  const attempts: string[] = [];
  await queue.processMailJob(id, async payload => {
    attempts.push(payload.html);
    return { accepted: false, channel: 'mock', durationMs: 0, retryable: true, error: 'temporary' };
  });
  let job = await models.DevelopmentLetter.findById(id).select('+deliveryContent +tracking.openTokenHash +tracking.links.tokenHash');
  assert.equal(job?.tracking?.enabled, false);
  assert.equal(job?.tracking?.links.length, 1);
  assert.match(job!.deliveryContent!, /\/api\/tracking\/o\//);
  assert.match(job!.deliveryContent!, /\/api\/tracking\/c\//);
  assert.match(job!.deliveryContent!, /example\.org\/unsubscribe/);
  assert.match(job!.deliveryContent!, /crm\.fixture\.test\/customers/);
  openToken = job!.deliveryContent!.match(/\/api\/tracking\/o\/([A-Za-z0-9_-]{43})\.gif/)![1];
  clickToken = job!.deliveryContent!.match(/\/api\/tracking\/c\/([A-Za-z0-9_-]{43})/)![1];
  await due(id);
  await queue.processMailJob(id, async payload => { attempts.push(payload.html); return accepted(); });
  job = await models.DevelopmentLetter.findById(id).select('+deliveryContent +tracking.openTokenHash +tracking.links.tokenHash');
  assert.equal(attempts[0], attempts[1]);
  assert.equal(job?.tracking?.enabled, true);
  assert.equal(job?.attempts, 2);
});

test('55 unauthenticated open pixel records first and repeat opens without exposing CRM data', async () => {
  for (let i = 0; i < 2; i++) {
    const response = await fetch(`${base}/tracking/o/${openToken}.gif`, { headers: { Origin: 'https://webmail.external.test' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/gif');
    assert.ok((await response.arrayBuffer()).byteLength < 100);
  }
  const job = await models.DevelopmentLetter.findById(trackedId);
  assert.equal(job?.status, 'opened');
  assert.equal(job?.tracking?.openCount, 2);
  assert.ok(job?.tracking?.openedAt);
  assert.ok(job?.tracking?.lastOpenedAt);
});

test('56 click endpoint safely redirects to stored URL and repeat clicks are counted', async () => {
  for (let i = 0; i < 2; i++) {
    const response = await fetch(`${base}/tracking/c/${clickToken}`, { redirect: 'manual' });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), trackedTarget);
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  }
  const job = await models.DevelopmentLetter.findById(trackedId);
  assert.equal(job?.tracking?.clickCount, 2);
  assert.equal(job?.tracking?.links[0].clickCount, 2);
  const detail = await request('GET', `/letters/${trackedId}`, salesToken);
  assert.equal(detail.tracking.openCount, 2);
  assert.equal(detail.tracking.clickCount, 2);
  assert.equal(detail.tracking.clickedLinks[0].url, trackedTarget);
  assert.ok(!JSON.stringify(detail).includes(tracking.hashTrackingToken(openToken)));
});

test('57 invalid tokens cannot enumerate mail and malformed click tokens are rejected', async () => {
  const before = (await models.DevelopmentLetter.findById(trackedId))!.tracking!.openCount;
  const pixel = await fetch(`${base}/tracking/o/${tracking.generateTrackingToken()}.gif`);
  assert.equal(pixel.status, 200);
  assert.equal((await models.DevelopmentLetter.findById(trackedId))!.tracking!.openCount, before);
  const click = await fetch(`${base}/tracking/c/not-a-valid-token`, { redirect: 'manual' });
  assert.equal(click.status, 404);
});

test('58 redirect target is revalidated and an illegal stored URL is refused', async () => {
  await models.DevelopmentLetter.updateOne({ _id: trackedId, 'tracking.links.tokenHash': tracking.hashTrackingToken(clickToken) }, { $set: { 'tracking.links.$.originalUrl': 'javascript:alert(1)' } });
  const before = (await models.DevelopmentLetter.findById(trackedId))!.tracking!.clickCount;
  const response = await fetch(`${base}/tracking/c/${clickToken}`, { redirect: 'manual' });
  assert.equal(response.status, 404);
  assert.equal((await models.DevelopmentLetter.findById(trackedId))!.tracking!.clickCount, before);
});

test('59 CRM tracking details retain customer ownership isolation', async () => {
  await request('GET', `/letters/${trackedId}`, otherToken, undefined, 404);
  await request('GET', `/mail/${trackedId}?direction=outbound`, otherToken, undefined, 404);
  const own = await request('GET', `/mail/${trackedId}?direction=outbound`, salesToken);
  assert.equal(own.mail.tracking.openCount, 2);
});

test('60 Timeline contains one first-open and one first-click event despite repeated hits', async () => {
  const timeline = await request('GET', `/customers/${customerId}/timeline`, salesToken);
  assert.equal(timeline.items.filter((event: { type: string; interaction?: { letterId: string } }) => event.type === 'mail_opened' && event.interaction?.letterId === trackedId).length, 1);
  assert.equal(timeline.items.filter((event: { type: string; interaction?: { letterId: string } }) => event.type === 'mail_clicked' && event.interaction?.letterId === trackedId).length, 1);
});

test('61 plain-text mail sends normally without pixel tracking', async () => {
  const result = await request('POST', '/letters', salesToken, { customerId, subject: 'Text only', content: 'Hello without HTML', requestKey: randomUUID() }, 201);
  assert.equal(result.delivered, true);
  assert.equal(result.letter.tracking, undefined);
  const job = await models.DevelopmentLetter.findById(result.letter.id).select('+deliveryContent');
  // 纯文本正文保持纯文本，只在末尾补固定结尾（因此仍然不挂追踪像素）
  assert.ok(job?.deliveryContent?.startsWith('Hello without HTML\n\n'));
  assert.ok(job?.deliveryContent?.includes('Gold Supplier on Alibaba.com since 2014'));
  assert.ok(!(job?.deliveryContent ?? '').includes('<'));
  assert.equal(job?.tracking?.enabled, false);
});

test('62 tracking preparation failure never blocks normal SMTP/mock delivery', async () => {
  const original = config.TRACKING_BASE_URL;
  config.TRACKING_BASE_URL = 'not-a-url';
  try {
    const id = await scheduled({ subject: 'Tracking fallback', content: '<p>Still deliver</p>' });
    await due(id);
    await queue.processMailJob(id, async payload => {
      assert.match(payload.html, /data-preheader="true"/);
      assert.ok(payload.html.includes('<p>Still deliver</p>'));
      assert.ok(payload.html.includes('Gold Supplier on Alibaba.com since 2014'));
      return { accepted: true, channel: 'smtp', durationMs: 0 };
    });
    const job = await models.DevelopmentLetter.findById(id);
    assert.equal(job?.status, 'sent');
    assert.equal(job?.channel, 'smtp');
    assert.equal(job?.tracking?.enabled, false);
  } finally {
    config.TRACKING_BASE_URL = original;
  }
});

let ironCustomerId = '';
test('63 project directory is role-aware and project administration remains admin-only', async () => {
  const adminProjects = await request('GET', '/projects', adminToken);
  assert.deepEqual(new Set(adminProjects.map((project: { slug: string }) => project.slug)), new Set(['genesis-bags', 'ironhue', 'velaturo']));
  const salesProjects = await request('GET', '/projects', salesToken);
  assert.deepEqual(salesProjects.map((project: { id: string }) => project.id), [projectId]);
  await request('POST', '/projects', salesToken, { name: 'Forbidden', slug: 'forbidden', code: 'FORBIDDEN', companyName: 'Forbidden', mailProfileKey: 'forbidden' }, 403);
});

test('64 the same customer email is allowed in different projects but never leaks across them', async () => {
  const ironCustomer = await request('POST', '/customers', adminToken,
    { name: 'IRONHUE Customer', email, ownerId: ironSalesId }, 201, ironhueProjectId);
  ironCustomerId = ironCustomer.id;
  assert.notEqual(ironCustomerId, customerId);
  await request('GET', `/customers/${ironCustomerId}`, adminToken, undefined, 404, projectId);
  await request('GET', `/customers/${customerId}`, adminToken, undefined, 404, ironhueProjectId);
  const ironList = await request('GET', '/customers', ironSalesToken, undefined, 200, ironhueProjectId);
  assert.deepEqual(ironList.items.map((customer: { id: string }) => customer.id), [ironCustomerId]);
  await request('GET', '/customers', salesToken, undefined, 404, ironhueProjectId);
});

test('65 dashboards and templates are isolated by active project', async () => {
  const ironStats = await request('GET', '/stats/overview', adminToken, undefined, 200, ironhueProjectId);
  assert.equal(ironStats.customer.total, 1);
  const template = await request('POST', '/templates', ironSalesToken,
    { name: 'IRONHUE Intro', subject: 'IRONHUE equipment', content: '<p>Sports equipment</p>', category: 'other' }, 201, ironhueProjectId);
  const ironTemplates = await request('GET', '/templates', ironSalesToken, undefined, 200, ironhueProjectId);
  assert.ok(ironTemplates.some((item: { id: string }) => item.id === template.id));
  const genesisTemplates = await request('GET', '/templates', salesToken, undefined, 200, projectId);
  assert.ok(!genesisTemplates.some((item: { id: string }) => item.id === template.id));
  await request('GET', `/templates/${template.id}`, adminToken, undefined, 404, projectId);
});

test('66 quotation numbers and mail request keys are unique within a project, not globally', async () => {
  const quotationNo = `MULTI-${suffix}`;
  const quotation = (customer: string) => ({ customerId: customer, quotationNo, title: 'Project quote', items: [{ productName: 'Sample', quantity: 1, unitPrice: 10 }], currency: 'USD' });
  const genesisQuote = await request('POST', '/quotations', salesToken, quotation(customerId), 201, projectId);
  const ironQuote = await request('POST', '/quotations', ironSalesToken, quotation(ironCustomerId), 201, ironhueProjectId);
  assert.notEqual(genesisQuote.id, ironQuote.id);
  await request('GET', `/quotations/${ironQuote.id}`, adminToken, undefined, 404, projectId);

  const requestKey = randomUUID();
  const scheduleAt = new Date(Date.now() + 3600000).toISOString();
  const genesisJob = await request('POST', '/letters', salesToken, { customerId, subject: 'Genesis scoped key', content: '<p>Genesis</p>', scheduledAt: scheduleAt, requestKey }, 201, projectId);
  const ironJob = await request('POST', '/letters', ironSalesToken, { customerId: ironCustomerId, subject: 'IRONHUE scoped key', content: '<p>IRONHUE</p>', scheduledAt: scheduleAt, requestKey }, 201, ironhueProjectId);
  assert.notEqual(genesisJob.letter.id, ironJob.letter.id);
  await request('GET', `/letters/${ironJob.letter.id}`, adminToken, undefined, 404, projectId);
});

test('67 identical inbound Message-ID values remain independent between project mailboxes', async () => {
  const source = mime(`multi-project-${suffix}`, email, { subject: 'Project-specific inbox' });
  const genesisMail = await sync.importMail(source, 'genesis-fixture', projectId);
  const ironMail = await sync.importMail(source, 'ironhue-fixture', ironhueProjectId);
  assert.notEqual(String(genesisMail._id), String(ironMail._id));
  assert.equal(String(genesisMail.customerId), customerId);
  assert.equal(String(ironMail.customerId), ironCustomerId);
  await request('GET', `/mail/${ironMail._id}`, adminToken, undefined, 404, projectId);
  const ironDetail = await request('GET', `/mail/${ironMail._id}`, ironSalesToken, undefined, 200, ironhueProjectId);
  assert.equal(ironDetail.customer.id, ironCustomerId);
});

test('68 the default project cannot be archived and unknown project headers disclose nothing', async () => {
  await request('PUT', `/projects/${projectId}`, adminToken, { status: 'archived' }, 400);
  await request('GET', '/customers', adminToken, undefined, 404, '000000000000000000000001');
});

test('69 browser CORS preflight allows the project workspace header', async () => {
  const response = await fetch(`${base}/customers`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'http://localhost:5173',
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'authorization,x-project-id',
    },
  });
  assert.equal(response.status, 204);
  assert.match(response.headers.get('access-control-allow-headers') || '', /x-project-id/i);
  assert.match(response.headers.get('access-control-expose-headers') || '', /x-project-id/i);
});

test('70 startup migration replaces the legacy sparse request-key index', async () => {
  const indexName = 'projectId_1_requestKey_1';
  await models.DevelopmentLetter.collection.dropIndex(indexName);
  await models.DevelopmentLetter.collection.createIndex(
    { projectId: 1, requestKey: 1 },
    { name: indexName, unique: true, sparse: true },
  );

  const projectService = await import('../src/services/project.service');
  await projectService.bootstrapProjects();
  let indexes = await models.DevelopmentLetter.collection.indexes();
  assert.equal(indexes.some((index) => index.name === indexName), false);

  await models.DevelopmentLetter.createIndexes();
  indexes = await models.DevelopmentLetter.collection.indexes();
  const migrated = indexes.find((index) => index.name === indexName);
  assert.deepEqual(migrated?.partialFilterExpression, { requestKey: { $type: 'string' } });
  assert.equal(migrated?.sparse, undefined);
});

test('71 CORS permits CRM origins on private LAN ports but rejects public and unexpected origins', async () => {
  const preflight = (origin: string, privateNetwork = false) => fetch(`${base}/customers`, {
    method: 'OPTIONS',
    headers: {
      Origin: origin,
      'Access-Control-Request-Method': 'GET',
      'Access-Control-Request-Headers': 'authorization,x-project-id',
      ...(privateNetwork ? { 'Access-Control-Request-Private-Network': 'true' } : {}),
    },
  });

  const lan = await preflight('http://192.168.50.24:5173', true);
  assert.equal(lan.status, 204);
  assert.equal(lan.headers.get('access-control-allow-origin'), 'http://192.168.50.24:5173');
  assert.equal(lan.headers.get('access-control-allow-private-network'), 'true');

  assert.equal((await preflight('http://192.168.50.24:3000')).status, 403);
  assert.equal((await preflight('http://203.0.113.10:5173')).status, 403);
});

let personalMailAccountId = '';
const personalMailbox = `sales.${suffix}@example.com`;

test('72 admin assigns an encrypted per-user mailbox and credentials never leave the server', async () => {
  const beforeConfig = await request('GET', '/mail-accounts/current', salesToken);
  assert.equal(beforeConfig.channel, 'mock');
  assert.equal(beforeConfig.canSend, true);
  assert.equal(beforeConfig.account, null);

  await request('GET', `/mail-accounts/users/${salesId}`, otherToken, undefined, 403);
  await request('PUT', `/mail-accounts/users/${salesId}`, adminToken, {
    email: personalMailbox, displayName: 'Sales Fixture', smtpHost: 'smtp.example.com', smtpPort: 465,
    smtpSecure: true, smtpRequireTls: true, smtpUsername: personalMailbox, status: 'active', dailyLimit: 1,
  }, 400);

  const saved = await request('PUT', `/mail-accounts/users/${salesId}`, adminToken, {
    email: personalMailbox, displayName: 'Sales Fixture', smtpHost: 'smtp.example.com', smtpPort: 465,
    smtpSecure: true, smtpRequireTls: true, smtpUsername: personalMailbox, password: 'fixture-authorization-code',
    imapEnabled: true, imapHost: 'imap.example.com', imapPort: 993, imapSecure: true, imapUsername: personalMailbox,
    status: 'active', dailyLimit: 1,
  });
  personalMailAccountId = saved.id;
  assert.equal(saved.email, personalMailbox);
  assert.equal(saved.credentialSet, true);
  assert.equal(saved.credentialCiphertext, undefined);
  assert.equal(saved.password, undefined);
  assert.equal(saved.imapEnabled, true);
  assert.equal(saved.imapVerificationStatus, 'unverified');

  const stored = await models.UserMailAccount.findById(saved.id).select('+credentialCiphertext +credentialIv +credentialTag');
  assert.ok(stored?.credentialCiphertext);
  assert.notEqual(stored?.credentialCiphertext, 'fixture-authorization-code');
  const current = await request('GET', '/mail-accounts/current', salesToken);
  assert.equal(current.account.id, saved.id);
  assert.equal(current.account.credentialCiphertext, undefined);
  const users = await request('GET', '/users', adminToken);
  const listedSales = users.find((user: { id: string }) => user.id === salesId);
  assert.equal(listedSales.mailbox.email, personalMailbox);
  assert.equal(listedSales.mailbox.verificationStatus, 'unverified');
  assert.equal(listedSales.mailbox.credentialCiphertext, undefined);
});

test('73 user mailboxes are project scoped and cross-project configuration is rejected', async () => {
  assert.equal(await request('GET', `/mail-accounts/users/${salesId}`, adminToken, undefined, 200, ironhueProjectId), null);
  await request('PUT', `/mail-accounts/users/${salesId}`, adminToken, {
    email: personalMailbox, displayName: 'Wrong Project', smtpHost: 'smtp.example.com', smtpPort: 465,
    smtpSecure: true, smtpRequireTls: true, smtpUsername: personalMailbox, password: 'fixture-code',
    status: 'active', dailyLimit: 100,
  }, 404, ironhueProjectId);
});

test('74 personal IMAP sync isolates the mailbox, links only owned customers, and blocks cross-user replies', async () => {
  await models.UserMailAccount.updateOne({ _id: personalMailAccountId }, { $set: {
    verificationStatus: 'verified', verifiedAt: new Date(), imapVerificationStatus: 'verified', imapVerifiedAt: new Date(),
  } });
  const fake = { on() {}, close() {}, async connect() {}, mailbox: { uidValidity: 1n, uidNext: 2 },
    async getMailboxLock() { return { release() {} }; }, async search() { return [1]; },
    async fetchOne(_uid: number, query: { size?: boolean }) { return query.size ? { size: 1024 } : { source: mime(`personal-imap-${suffix}`) }; } };
  const synced = await sync.syncPersonalInbox(projectId, salesId, (options: any) => {
    assert.equal(options.auth.user, personalMailbox); assert.equal(options.auth.pass, 'fixture-authorization-code');
    return fake as unknown as ImapFlow;
  });
  assert.equal(synced, true);
  const mail = await mailModels.MailMessage.findOne({ messageId: `<personal-imap-${suffix}@fixture.test>` });
  assert.equal(String(mail?.customerId), customerId);
  assert.equal(String(mail?.mailboxUserId), salesId);
  assert.equal(String(mail?.mailAccountId), personalMailAccountId);
  const foreign = await sync.importMail(mime(`personal-foreign-${suffix}`, `other.${suffix}@example.com`), 'personal-foreign', projectId,
    { mailAccountId: personalMailAccountId, userId: salesId, address: personalMailbox });
  assert.equal(foreign.customerId, null);
  const status = await request('GET', '/mail/status', salesToken);
  assert.equal(status.source, 'personal'); assert.equal(status.verificationStatus, 'verified'); assert.equal(status.mailboxAddress, personalMailbox);
  await request('POST', `/mail/${mail?._id}/reply`, adminToken, { subject: 'Wrong sender', content: '<p>x</p>', requestKey: randomUUID() }, 404);
});

test('75 scheduled SMTP jobs lock the sender account and consume its atomic daily quota', async () => {
  config.MAIL_TRANSPORT = 'smtp';
  try {
    const id = await scheduled({ subject: 'Personal sender' });
    const created = await models.DevelopmentLetter.findById(id);
    assert.equal(String(created?.mailAccountId), personalMailAccountId);
    assert.match(created?.senderAddress || '', new RegExp(personalMailbox.replace('.', '\\.')));
    await due(id);
    let payload: any;
    await queue.processMailJob(id, async (value) => { payload = value; return accepted(); });
    assert.equal(payload.mailAccountId, personalMailAccountId);
    assert.equal(payload.senderUserId, salesId);
    assert.equal((await models.DevelopmentLetter.findById(id))?.status, 'sent');
    const bucket = await models.MailQuotaBucket.findOne({ mailAccountId: personalMailAccountId });
    assert.equal(bucket?.attempts, 1);
    assert.ok(await models.MailAccountAudit.exists({ accountId: personalMailAccountId, action: 'send_success' }));
  } finally {
    config.MAIL_TRANSPORT = 'mock';
  }
});

test('76 daily mailbox quota blocks delivery without contacting SMTP', async () => {
  config.MAIL_TRANSPORT = 'smtp';
  try {
    const id = await scheduled({ subject: 'Over quota' });
    await due(id);
    let deliveries = 0;
    await queue.processMailJob(id, async () => { deliveries += 1; return accepted(); });
    const job = await models.DevelopmentLetter.findById(id);
    assert.equal(deliveries, 0);
    assert.equal(job?.status, 'failed');
    assert.match(job?.error || '', /额度已用完/);
    assert.ok(await models.MailAccountAudit.exists({ accountId: personalMailAccountId, action: 'quota_blocked' }));
  } finally {
    config.MAIL_TRANSPORT = 'mock';
  }
});

test('77 disabled or unverified mailboxes block real sending while drafts remain available', async () => {
  await request('PUT', `/mail-accounts/users/${salesId}`, adminToken, {
    email: personalMailbox, displayName: 'Sales Fixture', smtpHost: 'smtp.example.com', smtpPort: 465,
    smtpSecure: true, smtpRequireTls: true, smtpUsername: personalMailbox, status: 'disabled', dailyLimit: 1,
    imapEnabled: true, imapHost: 'imap.example.com', imapPort: 993, imapSecure: true, imapUsername: personalMailbox,
  });
  config.MAIL_TRANSPORT = 'smtp';
  try {
    await request('POST', '/letters', salesToken, { customerId, subject: 'Blocked', content: '<p>Blocked</p>', requestKey: randomUUID() }, 409);
    const draft = await request('POST', '/letters', salesToken, { customerId, subject: 'Draft allowed', content: '<p>Draft</p>', requestKey: randomUUID(), saveAsDraft: true }, 201);
    assert.equal(draft.letter.status, 'draft');
    assert.equal(draft.delivered, false);
  } finally {
    config.MAIL_TRANSPORT = 'mock';
  }
});


const popInput = () => ({ email: personalMailbox, displayName: 'Sales Fixture', smtpHost: 'smtp.example.com', smtpPort: 25,
  smtpSecure: false, smtpRequireTls: false, smtpUsername: personalMailbox, status: 'active', dailyLimit: 100,
  inboxProtocol: 'pop3', imapEnabled: true, imapHost: 'pop.example.com', imapPort: 995, imapSecure: true, imapUsername: personalMailbox });

test('78 POP3 selection persists and resets only inbox verification, retaining the encrypted password when blank', async () => {
  const before = await models.UserMailAccount.findById(personalMailAccountId).select('+credentialCiphertext');
  const saved = await request('PUT', `/mail-accounts/users/${salesId}`, adminToken, popInput());
  assert.equal(saved.inboxProtocol, 'pop3'); assert.equal(saved.imapPort, 995); assert.equal(saved.imapVerificationStatus, 'unverified');
  const stored = await models.UserMailAccount.findById(personalMailAccountId).select('+credentialCiphertext');
  assert.equal(stored?.credentialCiphertext, before?.credentialCiphertext);
  assert.equal(saved.password, undefined); assert.equal(saved.credentialCiphertext, undefined);
  await request('POST', '/mail/sync', salesToken, {}, 409);
});

test('79 SMTP accepts the same mailbox password and POP3 verification authenticates and checks UIDL without retrieving or sending', async () => {
  const localRequire = createRequire(import.meta.url);
  const mailer = localRequire('nodemailer');
  const { Pop3Client } = localRequire('../src/services/pop3-client.ts');
  let smtpVerified = 0, popVerified = 0, popListed = 0, retrieved = 0;
  const dns = localRequire('node:dns/promises');
  const mocks = [mock.method(dns, 'lookup', async () => [{ address: '1.1.1.1', family: 4 }]),
    mock.method(mailer, 'createTransport', (options: any) => {
    assert.equal(options.host, '1.1.1.1'); assert.equal(options.tls.servername, 'smtp.example.com');
    assert.equal(options.port, 25); assert.equal(options.secure, false); assert.equal(options.requireTLS, false);
    assert.equal(options.auth.pass, 'fixture-authorization-code');
    return { async verify() { smtpVerified++; }, close() {} };
  }), mock.method(Pop3Client.prototype, 'connect', async () => { popVerified++; }),
  mock.method(Pop3Client.prototype, 'list', async () => { popListed++; return []; }),
  mock.method(Pop3Client.prototype, 'retrieve', async () => { retrieved++; return Buffer.alloc(0); }),
  mock.method(Pop3Client.prototype, 'quit', async () => {})];
  try {
    const result = await request('POST', `/mail-accounts/users/${salesId}/verify`);
    assert.equal(result.success, true, JSON.stringify({ message: result.message, smtpVerified, popVerified, popListed })); assert.match(result.message, /POP3/);
    assert.equal(result.account.imapVerificationStatus, 'verified');
    assert.equal(smtpVerified, 1); assert.equal(popVerified, 1); assert.equal(popListed, 1); assert.equal(retrieved, 0);
  } finally { mocks.forEach(method => method.mock.restore()); }
});

test('80 POP3 UIDL receipts survive renumbering, isolate failed mail, skip oversized messages, and keep owner scope', async () => {
  const { getPersonalImapConfig } = await import('../src/services/mail-account.service');
  let numbers = [1, 2, 3]; let bad = true; let fetched = 0;
  const factory = () => ({ async connect() {}, close() {}, async quit() {},
    async list() { return [{ number: numbers[0], uid: 'uid-owned', size: 1024 }, { number: numbers[1], uid: 'uid-bad', size: 1024 },
      { number: numbers[2], uid: 'uid-too-large', size: 99 * 1024 * 1024 }]; },
    async retrieve(number: number) { fetched++; if (number === numbers[1] && bad) return Buffer.from('Subject: Missing sender\r\n\r\n');
      return mime(`pop-${suffix}-${number === numbers[0] ? 'owned' : 'retry'}`); } });
  await sync.syncPersonalInbox(projectId, salesId, undefined, factory);
  const account = (await getPersonalImapConfig(projectId, salesId))!;
  const key = sync.personalMailboxKey(account);
  let state = await mailModels.MailSyncState.findById(key);
  assert.equal(state?.popSeenUids.length, 2); assert.equal(state?.popFailedCount, 1); assert.equal(state?.skipped, 1);
  const imported = await mailModels.MailMessage.findOne({ messageId: `<pop-${suffix}-owned@fixture.test>` });
  assert.equal(String(imported?.customerId), customerId); assert.equal(String(imported?.mailboxUserId), salesId);
  await request('GET', `/mail/${imported?._id}`, otherToken, undefined, 404);
  numbers = [7, 8, 9]; bad = false;
  await sync.syncPersonalInbox(projectId, salesId, undefined, factory);
  assert.equal(fetched, 3); // Only the failed UIDL was retrieved again after number changes.
  state = await mailModels.MailSyncState.findById(key);
  assert.equal(state?.popFailedCount, 0); assert.equal(state?.popSeenUids.length, 3); assert.ok(!state?.leaseOwner);
  await sync.syncPersonalInbox(projectId, salesId, undefined, factory); assert.equal(fetched, 3);
  const status = await request('GET', '/mail/status', salesToken); assert.equal(status.protocol, 'pop3'); assert.ok(status.lastSyncAt);
});

test('81 POP3 connection failure is sanitized, releases the lease, and protocol change invalidates inbox verification', async () => {
  await sync.syncPersonalInbox(projectId, salesId, undefined, () => ({ async connect() { throw { code: 'EAUTH', message: 'PRIVATE' }; },
    async list() { return []; }, async retrieve() { return Buffer.alloc(0); }, async quit() {}, close() {} }));
  const status = await request('GET', '/mail/status', salesToken);
  assert.match(status.lastError, /POP3 身份验证失败/); assert.ok(!status.lastError.includes('PRIVATE'));
  const saved = await request('PUT', `/mail-accounts/users/${salesId}`, adminToken, { ...popInput(), inboxProtocol: 'imap', imapPort: 993 });
  assert.equal(saved.imapVerificationStatus, 'unverified'); assert.equal(saved.verificationStatus, 'verified');
});


test('82 customer requirement notes clear through PUT and stay empty after reloading while omitted fields remain intact', async () => {
  const customer = await request('POST', '/customers', salesToken, { name: 'Clearable fields fixture', company: 'Fixture Company',
    notes: 'Keep this note', requirementNotes: 'Old requirement', country: '德国' }, 201);
  const saved = await request('PUT', `/customers/${customer.id}`, salesToken, { requirementNotes: '  \n ' });
  assert.equal(saved.requirementNotes, ''); assert.equal(saved.notes, 'Keep this note');
  const reloaded = await request('GET', `/customers/${customer.id}`, salesToken);
  assert.equal(reloaded.requirementNotes, ''); assert.equal(reloaded.company, 'Fixture Company'); assert.equal(reloaded.country, '德国');
  await request('PUT', `/customers/${customer.id}`, salesToken, { title: 'Buyer' });
  assert.equal((await request('GET', `/customers/${customer.id}`, salesToken)).notes, 'Keep this note');
});

test('83 clearing email and optional text works for multiple customers without violating the email unique index', async () => {
  for (let i = 0; i < 2; i++) {
    const customer = await request('POST', '/customers', salesToken, { name: `Clear email fixture ${i}`,
      email: `clear-${suffix}-${i}@example.test`, phone: '+123', notes: 'Old note', website: 'https://example.test',
      interestedProducts: 'Box', requirementNotes: 'Old requirement' }, 201);
    const cleared = await request('PUT', `/customers/${customer.id}`, salesToken,
      { email: '', phone: '', notes: '', website: '', interestedProducts: '', requirementNotes: '' });
    for (const field of ['email','phone','notes','website','interestedProducts','requirementNotes']) assert.equal(cleared[field], '');
    assert.equal((await request('GET', `/customers/${customer.id}`, salesToken)).email, '');
  }
});

test('84 clearable fields retain length, required-name, owner, and project validation', async () => {
  const customer = await request('POST', '/customers', salesToken, { name: 'Scoped clear fixture', requirementNotes: 'Retain until owner clears' }, 201);
  await request('PUT', `/customers/${customer.id}`, salesToken, { name: '' }, 422);
  await request('PUT', `/customers/${customer.id}`, salesToken, { requirementNotes: 'x'.repeat(5001) }, 422);
  await request('PUT', `/customers/${customer.id}`, otherToken, { requirementNotes: '' }, 404);
  await request('PUT', `/customers/${customer.id}`, ironSalesToken, { requirementNotes: '' }, 404, ironhueProjectId);
  assert.equal((await request('GET', `/customers/${customer.id}`, salesToken)).requirementNotes, 'Retain until owner clears');
});


test('85 an Agent first-outreach draft records a follow-up only on SMTP acceptance, exactly once across reconciliation', async () => {
  const { createCustomerAnalysis } = await import('../src/services/agent/customer-analysis.service');
  const actor = { id: salesId, username: 'sales', displayName: 'Sales Fixture', role: 'user' as const, projectId };
  const analysis = await createCustomerAnalysis({ customerId, idempotencyKey: `outreach-${suffix}` }, actor, { firstOutreach: true });
  const draft = await request('POST', '/letters', salesToken, { customerId, subject: analysis.emailDraft.subject,
    content: '<p>First outreach fixture</p>', agentAnalysisId: analysis.id, saveAsDraft: true, requestKey: `outreach-draft-${suffix}` }, 201);
  assert.equal(draft.letter.status, 'draft');
  const {AgentTask} = await import('../src/models/AgentTask');
  const task=await AgentTask.create({projectId,userId:salesId,sessionId:new db.Types.ObjectId(),actorRole:'user',requestKey:`smtp-task-${suffix}`,
    goal:'帮我写第一封开发信',customerId,analysisId:analysis.id,draftId:draft.letter.id,status:'awaiting_review'});
  const initialCount = await models.FollowUp.countDocuments({ customerId });
  const sent = await request('POST', `/letters/${draft.letter.id}/resend`, salesToken, { scheduledAt: new Date(Date.now()+3600000).toISOString(), requestKey: `outreach-send-${suffix}` }, 201);
  let job = await models.DevelopmentLetter.findById(sent.letter.id);
  assert.equal(String(job?.agentOutreachId), analysis.id);
  await due(sent.letter.id);
  await queue.processMailJob(sent.letter.id, async () => ({ accepted: false, channel: 'smtp', durationMs: 0, retryable: true, error: 'fixture failure' }));
  assert.equal(await models.FollowUp.countDocuments({ customerId }), initialCount);
  assert.equal((await AgentTask.findById(task.id))?.status,'awaiting_review');
  // Restore the fixture job channel to mock before the second attempt so it never requires a real account.
  await models.DevelopmentLetter.updateOne({ _id: sent.letter.id }, { $set: { channel: 'mock' } });
  await due(sent.letter.id);
  await queue.processMailJob(sent.letter.id, async () => ({ accepted: true, channel: 'smtp', durationMs: 0 }));
  assert.equal(await models.FollowUp.countDocuments({ customerId }), initialCount+1);
  assert.equal((await AgentTask.findById(task.id))?.status,'completed');
  assert.equal(String((await AgentTask.findById(task.id))?.sentLetterId),sent.letter.id);
  const followup = await models.FollowUp.findOne({ customerId, content: /首封开发信已发送/ }).sort({ createdAt: -1 });
  assert.equal(followup?.method, 'email'); assert.equal(String(followup?.createdBy), salesId); assert.equal(followup?.result, 'no_reply');
  job = await models.DevelopmentLetter.findById(sent.letter.id);
  assert.equal(followup?.followUpAt.toISOString(), job?.sentAt?.toISOString());
  await models.DevelopmentLetter.updateOne({ _id: sent.letter.id }, { $set: { effectsPending: true } });
  await Promise.all([queue.runMailQueue(), queue.runMailQueue()]);
  assert.equal(await models.FollowUp.countDocuments({ customerId }), initialCount+1);
});

test('86 Agent draft association is scoped to its user/customer/project, and mock delivery never creates a real sent follow-up', async () => {
  const { createCustomerAnalysis } = await import('../src/services/agent/customer-analysis.service');
  const actor = { id: salesId, username: 'sales', displayName: 'Sales Fixture', role: 'user' as const, projectId };
  const analysis = await createCustomerAnalysis({ customerId, idempotencyKey: `outreach-scope-${suffix}` }, actor, { firstOutreach: true });
  const base = { subject: 'Fixture only', content: '<p>Fixture</p>', agentAnalysisId: analysis.id, saveAsDraft: true };
  await request('POST', '/letters', otherToken, { ...base, customerId: otherCustomerId }, 404);
  await request('POST', '/letters', adminToken, { ...base, customerId }, 404);
  await request('POST', '/letters', ironSalesToken, { ...base, customerId }, 404, ironhueProjectId);
  const count = await models.FollowUp.countDocuments({ customerId });
  const sent = await request('POST', '/letters', salesToken, { ...base, customerId, saveAsDraft: false, requestKey: `outreach-mock-${suffix}` }, 201);
  assert.equal(sent.channel, 'mock'); assert.equal(await models.FollowUp.countDocuments({ customerId }), count);
});


test('P3 a real accepted reply completes its task and creates one follow-up; failed/mock receipts do not',async()=>{
 const {AgentTask}=await import('../src/models/AgentTask');
 const task=await AgentTask.create({projectId,userId:salesId,sessionId:new db.Types.ObjectId(),actorRole:'user',requestKey:`p3-reply-${suffix}`,goal:'Prepare inquiry reply',customerId,kind:'inquiry_reply',status:'awaiting_review'});
 const count=await models.FollowUp.countDocuments({customerId});
 const draft=await request('POST','/letters',salesToken,{customerId,agentTaskId:task.id,subject:'P3 fixture reply',content:'<p>Fictional reply</p>',saveAsDraft:true,requestKey:`p3-reply-draft-${suffix}`},201);
 const sent=await request('POST',`/letters/${draft.letter.id}/resend`,salesToken,{scheduledAt:new Date(Date.now()+3600000).toISOString(),requestKey:`p3-reply-send-${suffix}`},201);
 await due(sent.letter.id);await queue.processMailJob(sent.letter.id,async()=>({accepted:false,channel:'smtp',durationMs:0,retryable:true,error:'fixture'}));assert.equal(await models.FollowUp.countDocuments({customerId}),count);assert.equal((await AgentTask.findById(task.id))?.status,'awaiting_review');
 await models.DevelopmentLetter.updateOne({_id:sent.letter.id},{$set:{channel:'mock'}});await due(sent.letter.id);await queue.processMailJob(sent.letter.id,async()=>({accepted:true,channel:'smtp',durationMs:0}));assert.equal(await models.FollowUp.countDocuments({customerId}),count+1);assert.equal((await AgentTask.findById(task.id))?.status,'completed');
 await models.DevelopmentLetter.updateOne({_id:sent.letter.id},{$set:{effectsPending:true}});await Promise.all([queue.runMailQueue(),queue.runMailQueue()]);assert.equal(await models.FollowUp.countDocuments({customerId}),count+1);
});


test('P3 a later opt-out stops an already scheduled Agent delivery before the SMTP adapter runs',async()=>{
 const customer=await request('POST','/customers',salesToken,{name:'Scheduled opt-out fixture',email:`p3-scheduled-${suffix}@example.test`},201);
 const {createCustomerAnalysis}=await import('../src/services/agent/customer-analysis.service');const actor={id:salesId,username:'sales',displayName:'Sales Fixture',role:'user' as const,projectId};
 const analysis=await createCustomerAnalysis({customerId:customer.id,idempotencyKey:`p3-scheduled-analysis-${suffix}`},actor,{firstOutreach:true});
 const scheduled=await request('POST','/letters',salesToken,{customerId:customer.id,agentAnalysisId:analysis.id,subject:'Scheduled agent fixture',content:'<p>Fixture</p>',scheduledAt:new Date(Date.now()+3600000).toISOString(),requestKey:`p3-scheduled-send-${suffix}`},201);
 await mailModels.MailMessage.create({projectId,customerId:customer.id,mailboxUserId:salesId,dedupKey:`p3-scheduled-stop-${suffix}`,threadId:`p3-scheduled-stop-${suffix}`,from:customer.email,subject:'Unsubscribe',text:'Do not contact us again',sentAt:new Date()});
 await due(scheduled.letter.id);let called=false;await queue.processMailJob(scheduled.letter.id,async()=>{called=true;return {accepted:true,channel:'smtp',durationMs:0};});assert.equal(called,false);assert.equal((await models.DevelopmentLetter.findById(scheduled.letter.id))?.status,'cancelled');assert.equal(await models.FollowUp.countDocuments({customerId:customer.id}),0);
});

test('87 审核结论决定草稿能否发送，不通过无需理由、审核后改动正文需重新审核', async () => {
  const draft = await request('POST', '/letters', salesToken, { customerId, subject: 'Review fixture', content: '<p>Review me</p>', saveAsDraft: true, requestKey: `review-draft-${suffix}` }, 201);
  const id = draft.letter.id;
  assert.equal(draft.letter.review, undefined);

  // 不通过是自检结论，不需要填写理由
  const rejected = await request('POST', `/letters/${id}/review`, salesToken, { decision: 'reject' }, 200);
  assert.equal(rejected.review.decision, 'rejected');
  assert.equal(rejected.review.note, undefined);

  // 已标记不通过的草稿不能直接发送
  await request('POST', `/letters/${id}/resend`, salesToken, { requestKey: `review-rejected-send-${suffix}` }, 409);

  // 保存草稿后结论失效，回到待审核
  const edited = await request('POST', `/letters/${id}/resend`, salesToken, { saveAsDraft: true, subject: 'Review fixture v2', content: '<p>Fixed lead time</p>', requestKey: `review-edit-${suffix}` }, 201);
  assert.equal(edited.letter.review, undefined);

  const approved = await request('POST', `/letters/${id}/review`, salesToken, { decision: 'approve', subject: 'Review fixture v2', content: '<p>Fixed lead time</p>' }, 200);
  assert.equal(approved.review.decision, 'approved');
  assert.equal(approved.review.contentHash.length, 64);
  assert.ok(approved.review.byName);

  // 通过后又改正文：发送被挡住；按审核时的内容发送成功
  await request('POST', `/letters/${id}/resend`, salesToken, { content: '<p>Changed after approval</p>', requestKey: `review-stale-${suffix}` }, 409);
  const sent = await request('POST', `/letters/${id}/resend`, salesToken, { subject: 'Review fixture v2', content: '<p>Fixed lead time</p>', requestKey: `review-send-${suffix}` }, 201);
  assert.equal(sent.letter.id, id);
  assert.equal((await models.DevelopmentLetter.findById(id))?.status, 'sent');

  // 没有审核结论的历史草稿保持可直接发送；不通过的草稿也能重新通过
  const legacy = await request('POST', '/letters', salesToken, { customerId, subject: 'Legacy fixture', content: '<p>Legacy</p>', saveAsDraft: true, requestKey: `review-legacy-${suffix}` }, 201);
  await request('POST', `/letters/${legacy.letter.id}/resend`, salesToken, { requestKey: `review-legacy-send-${suffix}` }, 201);
  const second = await request('POST', '/letters', salesToken, { customerId, subject: 'Second review fixture', content: '<p>Second</p>', saveAsDraft: true, requestKey: `review-second-${suffix}` }, 201);
  await request('POST', `/letters/${second.letter.id}/review`, salesToken, { decision: 'reject' }, 200);
  const flipped = await request('POST', `/letters/${second.letter.id}/review`, salesToken, { decision: 'approve' }, 200);
  assert.equal(flipped.review.decision, 'approved');
  await request('POST', `/letters/${second.letter.id}/resend`, salesToken, { requestKey: `review-second-send-${suffix}` }, 201);

  // 撤销结论：草稿回到待审核
  const third = await request('POST', '/letters', salesToken, { customerId, subject: 'Third review fixture', content: '<p>Third</p>', saveAsDraft: true, requestKey: `review-third-${suffix}` }, 201);
  await request('POST', `/letters/${third.letter.id}/review`, salesToken, { decision: 'reject' }, 200);
  const cleared = await request('POST', `/letters/${third.letter.id}/review`, salesToken, { decision: 'clear' }, 200);
  assert.equal(cleared.review, undefined);
  await request('POST', `/letters/${third.letter.id}/resend`, salesToken, { requestKey: `review-third-send-${suffix}` }, 201);

  // 草稿列表筛选：todo 只排除已标记不通过的；pending 只保留没有结论的
  const todo = await request('GET', '/letters?status=draft&review=todo&limit=50', salesToken, undefined, 200);
  assert.ok(todo.items.every((item: { review?: { decision: string } }) => item.review?.decision !== 'rejected'));
  const pending = await request('GET', `/letters?status=draft&review=pending&limit=50`, salesToken, undefined, 200);
  assert.ok(pending.items.every((item: { review?: { decision: string } }) => !item.review));
  const rejectedOnly = await request('GET', '/letters?review=rejected&limit=50', salesToken, undefined, 200);
  assert.ok(rejectedOnly.items.every((item: { review?: { decision: string } }) => item.review?.decision === 'rejected'));
});

test('开发信跟进节奏：3/7/14 排期、回信停表、三次无回复弃用', async () => {
  const outreach = await import('../src/services/outreach-followup.service');
  const day = 86_400_000;
  const cadenceEmail = `outreach.cadence.${suffix}@example.com`;
  const customer = await models.Customer.create({
    projectId, ownerId: salesId, name: `Outreach Cadence ${suffix}`, email: cadenceEmail,
    status: 'pending', source: 'manual', tags: [],
  });
  const admin = { id: adminId, projectId, role: 'admin', username: 'admin' } as unknown as Parameters<typeof outreach.listOutreachFollowUps>[1];

  // 第一封发出 → 3 天后排下一次
  await outreach.scheduleOutreachFollowUp({ projectId, customerId: customer._id, outreachStep: 1, sentAt: new Date() });
  let doc = await models.Customer.findById(customer._id).lean();
  assert.equal(doc?.outreachStep, 1);
  assert.equal(Math.round(((doc?.nextFollowUpAt as Date).getTime() - Date.now()) / day), 3);

  // 逾期未回复 → 出现在跟进提醒，提示发第 2 封
  await models.Customer.updateOne({ _id: customer._id }, { $set: { nextFollowUpAt: new Date(Date.now() - 2 * day) } });
  const dueList = await outreach.listOutreachFollowUps(projectId, admin);
  const item = dueList.items.find((row) => row.customerId === String(customer._id));
  assert.equal(item?.nextStep, 2);
  assert.equal(item?.overdueDays, 2);

  // 客户回信 → 立刻停表
  await mailModels.MailMessage.create({
    projectId, dedupKey: `cadence-reply-${suffix}`, threadId: `cadence-${suffix}`, from: cadenceEmail,
    subject: 'Re: cadence fixture', sentAt: new Date(), customerId: customer._id, visibility: 'private',
  });
  await outreach.syncOutreachFollowUps(projectId);
  doc = await models.Customer.findById(customer._id).lean();
  assert.equal(doc?.nextFollowUpAt, null);
  assert.equal(doc?.status, 'replied');
  const afterReply = await outreach.listOutreachFollowUps(projectId, admin);
  assert.ok(!afterReply.items.some((row) => row.customerId === String(customer._id)));

  // 第三封后 14 天仍无回复 → 弃用
  await mailModels.MailMessage.deleteMany({ customerId: customer._id });
  await models.Customer.updateOne({ _id: customer._id }, { $set: {
    status: 'contacted', outreachStep: 3, outreachRepliedAt: null,
    outreachLastAt: new Date(Date.now() - 15 * day), nextFollowUpAt: new Date(Date.now() - day),
  } });
  await outreach.syncOutreachFollowUps(projectId);
  doc = await models.Customer.findById(customer._id).lean();
  assert.equal(doc?.status, 'lost');
  assert.ok((doc?.tags ?? []).includes('三次无回复'));
  assert.ok(doc?.outreachAbandonedAt);
});

test('P0-2 only due contacted buyers with no genuine response are marked lost', async () => {
  const sentAt = new Date(Date.now() - 15 * 86_400_000);
  const dueAt = new Date(Date.now() - 86_400_000);
  const manualPlan = new Date(Date.now() + 2 * 86_400_000);
  const fixture = async (key: string, status: 'contacted' | 'negotiating' = 'contacted') => {
    const email = `p0-followup-${key}-${suffix}@example.test`;
    const customer = await request('POST', '/customers', salesToken, { name: 'Fictional outreach buyer', email }, 201);
    await models.Customer.updateOne({ _id: customer.id }, { $set: { status, outreachStep: 3, outreachLastAt: sentAt, nextFollowUpAt: dueAt } });
    return customer.id as string;
  };
  const channelId = await fixture('channel');
  const manualId = await fixture('manual');
  const negotiatedId = await fixture('negotiating', 'negotiating');
  const autoReplyId = await fixture('auto-reply');
  const conversation = await request('POST', '/channels/conversations', salesToken, {
    channel: 'whatsapp', customerId: channelId, externalContactId: `p0-inbound-${suffix}`,
  }, 201);
  await request('POST', `/channels/conversations/${conversation.conversation.id}/messages`, salesToken, {
    direction: 'inbound', text: 'Fictional buyer requests a sample.', autoTranslate: false,
  }, 201);
  await request('POST', `/customers/${manualId}/follow-ups`, salesToken, {
    method: 'phone', result: 'interested', content: 'Fictional buyer requested a follow-up.',
    nextFollowUpAt: manualPlan.toISOString(),
  }, 201);
  await mailModels.MailMessage.create({
    projectId, customerId: autoReplyId, dedupKey: `p0-ooo-${suffix}`, threadId: `p0-ooo-${suffix}`,
    subject: 'Automatic Reply: Out of Office', from: `p0-out-of-office-${suffix}@example.test`, sentAt: new Date(),
  });

  await Promise.all(Array.from({ length: 2 }, () => request('GET', '/mail/outreach-followups', salesToken)));
  const [channel, manual, negotiated, autoReply] = await Promise.all(
    [channelId, manualId, negotiatedId, autoReplyId].map(id => models.Customer.findById(id).lean()),
  );
  assert.equal(channel?.status, 'replied');
  assert.equal(channel?.nextFollowUpAt, null);
  assert.equal(manual?.status, 'replied');
  assert.equal(manual?.nextFollowUpAt?.toISOString(), manualPlan.toISOString());
  assert.equal(negotiated?.status, 'negotiating');
  assert.equal(String(negotiated?.ownerId), salesId);
  assert.equal(autoReply?.status, 'lost');
  assert.equal(await models.CustomerEvent.countDocuments({ projectId, customerId: autoReplyId, toStatus: 'lost' }), 1);
});

test('P0-2 a concurrent quote and owner handoff invalidate a stale lost decision', async () => {
  const { id } = await request('POST', '/customers', salesToken, {
    name: 'Fictional handoff buyer', email: `p0-race-${suffix}@example.test`,
  }, 201);
  await models.Customer.updateOne({ _id: id }, { $set: {
    status: 'contacted', outreachStep: 3,
    outreachLastAt: new Date(Date.now() - 15 * 86_400_000), nextFollowUpAt: new Date(Date.now() - 86_400_000),
  } });

  const updateOne = models.Customer.updateOne.bind(models.Customer);
  let interleaved = false;
  const race = mock.method(models.Customer, 'updateOne', async (...args: Parameters<typeof updateOne>) => {
    const [filter, change] = args;
    if (!interleaved && String(filter?._id) === id && (change as { $set?: { status?: string } })?.$set?.status === 'lost') {
      interleaved = true;
      await request('POST', `/customers/${id}/quotations`, salesToken, {
        title: 'Fictional concurrent quote', currency: 'USD', markCustomerAsQuoting: true,
        items: [{ productName: 'Fixture SKU', quantity: 10, unitPrice: 2 }],
      }, 201);
      await request('POST', `/customers/${id}/handoff`, adminToken, { ownerId: otherId }, 200);
    }
    return updateOne(...args);
  });
  try {
    await request('GET', '/mail/outreach-followups', salesToken);
  } finally {
    race.mock.restore();
  }
  assert.ok(interleaved);
  const final = await models.Customer.findById(id).lean();
  assert.equal(final?.status, 'quoting');
  assert.equal(String(final?.ownerId), otherId);
  assert.equal(await models.CustomerEvent.countDocuments({ projectId, customerId: id, toStatus: 'lost' }), 0);
});

test('开发信序列：第 2/3 封按上一封的 Message-ID 接入同一线程，并保留 outreachStep', async () => {
  const sequenceCustomer = await models.Customer.create({
    projectId, ownerId: salesId, name: `Thread Sequence ${suffix}`, email: `thread.sequence.${suffix}@example.com`,
    status: 'pending', source: 'manual', tags: [],
  });
  const first = await request('POST', '/letters', salesToken, {
    customerId: String(sequenceCustomer._id), subject: 'Thread sequence first', content: '<p>First step</p>',
    outreachStep: 1, requestKey: `thread-sequence-first-${suffix}`,
  }, 201);
  assert.equal(first.letter.outreachStep, 1);
  assert.ok(first.letter.messageId);

  const second = await request('POST', '/letters', salesToken, {
    customerId: String(sequenceCustomer._id), subject: 'Re: Thread sequence first', content: '<p>Second step</p>',
    outreachStep: 2, requestKey: `thread-sequence-second-${suffix}`,
  }, 201);
  assert.equal(second.letter.outreachStep, 2);
  assert.equal(second.letter.subject, 'Thread sequence first');
  const secondDoc = await models.DevelopmentLetter.findById(second.letter.id).lean();
  assert.equal(secondDoc?.inReplyTo, first.letter.messageId);
  assert.equal(secondDoc?.threadId, first.letter.threadId);

  const third = await request('POST', '/letters', salesToken, {
    customerId: String(sequenceCustomer._id), subject: 'Re: Thread sequence first', content: '<p>Third step</p>',
    outreachStep: 3, requestKey: `thread-sequence-third-${suffix}`,
  }, 201);
  assert.equal(third.letter.outreachStep, 3);
  assert.equal(third.letter.subject, 'Thread sequence first');
  const thirdDoc = await models.DevelopmentLetter.findById(third.letter.id).lean();
  assert.equal(thirdDoc?.inReplyTo, secondDoc?.messageId);
  assert.equal(thirdDoc?.threadId, first.letter.threadId);
  assert.deepEqual(thirdDoc?.references, [...(secondDoc?.references ?? []), secondDoc?.messageId]);
});

test('88 审核时正文被改过，也必须把人工批准记在通过的那份正文上', async () => {
  // 回归：旧实现要求 rendered.text 与生成时的 bodyHash 完全一致才写 manualApprovedAt，
  // 于是「改过正文再点通过」永远拿不到人工批准，发送被闸门永久拦住。
  const { draftHash } = await import('../src/services/agent/knowledge-grounding');
  const draft = await request('POST', '/letters', salesToken, {
    customerId, subject: 'Approval hash fixture', content: '<p>Original generated body</p>', saveAsDraft: true, requestKey: `approval-hash-draft-${suffix}`,
  }, 201);
  await models.DevelopmentLetter.updateOne({ _id: draft.letter.id }, {
    $set: {
      knowledgeReview: {
        version: 1, projectId, taskType: 'first_outreach', generatedAt: new Date().toISOString(),
        status: 'ready', completeness: 'complete', sources: [],
        claims: [{ text: 'Our price is USD 2 per piece.', sourceIds: [] }],
        questions: [], issues: [], context: {},
        bodyHash: draftHash('Original generated body'),
        factAudit: { contract: 's4.1', mode: 'semantic', attempts: 1, checks: [], facts: [] },
      },
    },
  });

  // 人审时正文已被改过（换行/措辞变化都算），批准必须落在当前这份正文上
  const approved = await request('POST', `/letters/${draft.letter.id}/review`, salesToken, {
    decision: 'approve', subject: 'Approval hash fixture', content: '<p>Edited before approval</p>',
  }, 200);
  assert.equal(approved.review.decision, 'approved');
  assert.ok(approved.knowledgeReview.manualApprovedAt, '审核通过必须写入人工批准');
  assert.equal(approved.knowledgeReview.bodyHash, draftHash(approved.contentText));

  // 通过后直接发送：不应再被「高风险内容还没有人工批准」拦住（测试环境为 mock 通道）
  const sent = await request('POST', `/letters/${draft.letter.id}/resend`, salesToken, { requestKey: `approval-hash-send-${suffix}` }, 201);
  assert.equal(sent.letter.id, draft.letter.id);
  assert.equal(sent.letter.status, 'sent');
});

test('89 未完成逐项核验的模型原稿需要人工核对，审核通过后可发送', async () => {
  const { draftHash } = await import('../src/services/agent/knowledge-grounding');
  const draft = await request('POST', '/letters', salesToken, {
    customerId, subject: 'Unverified model draft fixture', content: '<p>Raw model body</p>', saveAsDraft: true, requestKey: `unverified-draft-${suffix}`,
  }, 201);
  await models.DevelopmentLetter.updateOne({ _id: draft.letter.id }, {
    $set: {
      knowledgeReview: {
        version: 1, projectId, taskType: 'first_outreach', generatedAt: new Date().toISOString(),
        status: 'ready', completeness: 'partial', sources: [], claims: [], questions: [], context: {},
        bodyHash: draftHash('Raw model body'),
        issues: [{ code: 'draft_unverified', message: '正文是模型原稿，逐项核验没有完成' }],
        factAudit: { contract: 's4.1', mode: 'unavailable', attempts: 1, checks: [], facts: [] },
      },
    },
  });

  // 未核验是人工可处理的风险提示，不再让草稿永久处于「不可发送」
  const detail = await request('GET', `/letters/${draft.letter.id}`, salesToken, undefined, 200);
  assert.equal(detail.sendBlocker, undefined);

  // 人工审核通过后，发送闸门放行
  const approved = await request('POST', `/letters/${draft.letter.id}/review`, salesToken, { decision: 'approve' }, 200);
  assert.equal(approved.review.decision, 'approved');
  assert.ok(approved.knowledgeReview.manualApprovedAt);
  const sent = await request('POST', `/letters/${draft.letter.id}/resend`, salesToken, { requestKey: `unverified-send-${suffix}` }, 201);
  assert.equal(sent.letter.id, draft.letter.id);
  assert.equal(sent.letter.status, 'sent');
});

test('跟进草稿：按上一封生成第 2 封，不带签名；没发过信的客户报错', async () => {
  const draft = await request('POST', '/letters/follow-up-draft', salesToken, { customerId }, 200, '');
  assert.ok(!/^re:\s/i.test(String(draft.subject)), '跟进草稿标题不应伪装成 Re 回复');
  assert.ok(Number(draft.step) >= 2);
  assert.ok(String(draft.text).length > 80);
  assert.ok(!/best regards|sincerely/i.test(String(draft.text)), '草稿不应自带签名，弹窗会追加标准签名');
  assert.equal(draft.previousSubject.length > 0, true);
  const bare = await models.Customer.create({
    projectId, ownerId: salesId, name: 'Bare Follow-up ' + suffix, email: 'bare.followup.' + suffix + '@example.com',
    status: 'pending', source: 'manual',
  });
  await request('POST', '/letters/follow-up-draft', salesToken, { customerId: String(bare._id) }, 400, '');
});

test('P0-3 mail threads enforce mailbox privacy for each message', async () => {
  const thread = `p0-private-thread-${suffix}`;
  const payload = { projectId, customerId, threadId: thread, from: 'fictional-thread@example.test', sentAt: new Date() };
  const shared = await mailModels.MailMessage.create({ ...payload, dedupKey: `${thread}-shared`, visibility: 'project_shared' });
  const mine = await mailModels.MailMessage.create({ ...payload, dedupKey: `${thread}-mine`, mailboxUserId: salesId });
  const other = await mailModels.MailMessage.create({ ...payload, dedupKey: `${thread}-other`, mailboxUserId: otherId });
  await mailModels.MailMessage.create({ ...payload, dedupKey: `${thread}-deleted`, mailboxUserId: salesId, deleted: true });
  const draft = await request('POST', '/letters', salesToken, {
    customerId, subject: 'Fictional related letter', content: '<p>Fictional reply</p>',
    scheduledAt: new Date(Date.now() + 3600000).toISOString(), requestKey: randomUUID(),
  }, 201);
  await models.DevelopmentLetter.updateOne({ _id: draft.letter.id }, { $set: { threadId: thread } });
  const received = (await request('GET', `/mail/${mine.id}`, salesToken)).thread;
  const outgoing = (await request('GET', `/mail/${draft.letter.id}?direction=outbound`, salesToken)).thread;
  const adminView = (await request('GET', `/mail/${shared.id}`, adminToken)).thread;
  const inboundIds = (items: { id: string; direction: string }[]) =>
    items.filter(item => item.direction === 'inbound').map(item => item.id).sort();
  assert.deepEqual(inboundIds(received), [mine.id, shared.id].sort());
  assert.deepEqual(inboundIds(outgoing), [mine.id, shared.id].sort());
  assert.deepEqual(inboundIds(adminView), [shared.id]);
  await request('GET', `/mail/${other.id}`, salesToken, undefined, 404);
  await request('POST', `/mail/${other.id}/read`, salesToken, { read: true }, 404);
  await request('POST', `/mail/${mine.id}/read`, salesToken, { read: true });
  assert.equal((await request('GET', `/mail/${mine.id}`, salesToken)).mail.read, true);
});

test('P0-3 own unassigned mail is readable and linkable to an owned customer only', async () => {
  const mailbox = { mailAccountId: personalMailAccountId, userId: salesId, address: personalMailbox };
  const mail = await sync.importMail(mime(`personal-unassigned-${suffix}`, `unassigned-${suffix}@example.test`),
    'p0-personal-unassigned', projectId, mailbox);
  assert.equal(mail.customerId, null);
  const inbox = await request('GET', '/mail?limit=100', salesToken);
  assert.ok(inbox.items.some((item: { id: string }) => item.id === mail.id));
  assert.equal((await request('GET', `/mail/${mail.id}`, salesToken)).customer, null);
  await request('POST', `/mail/${mail.id}/read`, salesToken, { read: true });
  assert.equal((await request('GET', `/mail/${mail.id}`, salesToken)).mail.read, true);
  for (const token of [adminToken, otherToken]) {
    await request('GET', `/mail/${mail.id}`, token, undefined, 404);
    await request('POST', `/mail/${mail.id}/claim-customer`, token, {}, 404);
  }
  await request('GET', `/mail/${mail.id}`, ironSalesToken, undefined, 404, ironhueProjectId);
  await request('POST', `/mail/${mail.id}/link`, salesToken, { customerId: otherCustomerId }, 404);
  assert.equal((await request('POST', `/mail/${mail.id}/link`, salesToken, { customerId })).customerId, customerId);
  assert.equal((await request('GET', `/mail/${mail.id}`, salesToken)).customer.id, customerId);
});

test('P0-3 alternate email association is consistent for new and historical personal mail', async () => {
  const alternate = `alternate-${suffix}@example.test`;
  const contacts = [{ email: alternate, source: 'fixture', roleCategory: 'procurement' }];
  await models.Customer.updateOne({ _id: customerId }, { $set: { alternateContacts: contacts } });
  await models.Customer.updateOne({ _id: otherCustomerId }, { $set: { alternateContacts: contacts } });
  const mailbox = { mailAccountId: personalMailAccountId, userId: salesId, address: personalMailbox };
  const mail = await sync.importMail(mime(`alternate-new-${suffix}`, alternate), 'p0-alt', projectId, mailbox);
  assert.equal(String(mail.customerId), customerId);
  const historical = await mailModels.MailMessage.create({
    projectId, from: alternate, threadId: `alternate-historical-${suffix}`, dedupKey: `alternate-historical-${suffix}`,
    mailboxUserId: salesId, mailAccountId: personalMailAccountId, sentAt: new Date(),
  });
  const shared = await sync.importMail(mime(`alternate-shared-${suffix}`, alternate), 'p0-alt-shared', projectId);
  assert.equal(shared.customerId, null);
  await sync.relinkMailCustomers({ projectId });
  assert.equal(String((await mailModels.MailMessage.findById(historical.id))?.customerId), customerId);
  assert.equal((await mailModels.MailMessage.findById(shared.id))?.customerId, null);
});

test('P0-3 real IMAP Sent sync keeps a separate cursor and private, deduplicated history', async () => {
  const { ImapFlow: ActualImapFlow } = await import('imapflow');
  const { PersonalSentMessage } = await import('../src/models/PersonalSentMessage');
  await PersonalSentMessage.init();
  await models.UserMailAccount.updateOne({ _id: personalMailAccountId }, { $set: {
    status: 'active', imapEnabled: true, imapProtocol: 'imap', imapVerificationStatus: 'verified',
  } });
  const native = await request('POST', '/letters', salesToken, { customerId, subject: 'Fictional CRM sent', content: '<p>Test</p>', requestKey: randomUUID() }, 201);
  await models.DevelopmentLetter.updateOne({ _id: native.letter.id }, { $set: { mailAccountId: personalMailAccountId } });
  const externalId = `<sent-fixture-${suffix}@example.test>`;
  const messages = [native.letter.messageId, externalId].map(id => Buffer.from([
    `From: ${personalMailbox}`, `To: ${email}`, 'Cc: copies@example.test', 'Bcc: hidden@example.test',
    'Subject: Fictional sent archive', `Message-ID: ${id}`, 'Content-Type: text/plain; charset=utf-8', '', 'Fictional content.',
  ].join('\r\n')));
  let validity = 69;
  let sentSources = 0;
  const sockets = new Set<net.Socket>();
  const protocol = net.createServer(socket => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket));
    socket.write('* OK [CAPABILITY IMAP4rev1 SPECIAL-USE] fixture ready\r\n');
    let buffer = '';
    let sent = false;
    socket.on('data', chunk => {
      buffer += chunk.toString();
      for (let end = buffer.indexOf('\r\n'); end >= 0; end = buffer.indexOf('\r\n')) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const [tag] = line.split(' ');
        if (/ CAPABILITY/i.test(line)) socket.write(`* CAPABILITY IMAP4rev1 SPECIAL-USE\r\n${tag} OK capabilities\r\n`);
        else if (/ LIST /i.test(line)) socket.write(`* LIST (\\Sent) "/" "Sent"\r\n${tag} OK list\r\n`);
        else if (/ (EXAMINE|SELECT) /i.test(line)) {
          sent = /Sent/i.test(line);
          socket.write(`* FLAGS (\\Seen)\r\n* ${sent ? 2 : 0} EXISTS\r\n* OK [UIDVALIDITY ${sent ? validity : 1}] valid\r\n* OK [UIDNEXT ${sent ? 3 : 1}] next\r\n${tag} OK [READ-ONLY] selected\r\n`);
        } else if (/ SEARCH /i.test(line)) socket.write(`* SEARCH${sent ? ' 1 2' : ''}\r\n${tag} OK search\r\n`);
        else if (/ FETCH /i.test(line)) {
          const uid = Number(line.match(/FETCH (\d+)/i)?.[1]);
          const source = messages[uid - 1];
          if (/BODY/i.test(line)) {
            sentSources++;
            socket.write(Buffer.concat([Buffer.from(`* ${uid} FETCH (UID ${uid} BODY[]<0> {${source.length}}\r\n`), source, Buffer.from(`)\r\n${tag} OK fetched\r\n`)]));
          } else socket.write(`* ${uid} FETCH (UID ${uid} RFC822.SIZE ${source.length})\r\n${tag} OK fetched\r\n`);
        } else if (/ LOGOUT/i.test(line)) socket.end(`* BYE closing\r\n${tag} OK logout\r\n`);
        else socket.write(`${tag} OK accepted\r\n`);
      }
    });
  });
  await new Promise<void>(resolve => protocol.listen(0, '127.0.0.1', resolve));
  const factory = (options: ConstructorParameters<typeof ActualImapFlow>[0]) => new ActualImapFlow({
    ...options, host: '127.0.0.1', port: (protocol.address() as net.AddressInfo).port, secure: false, doSTARTTLS: false, socketTimeout: 3000,
  });
  try {
    assert.equal(await sync.syncPersonalInbox(projectId, salesId, factory), true);
    assert.equal(sentSources, 2);
    const archived = await PersonalSentMessage.findOne({ messageId: externalId });
    assert.ok(archived);
    assert.equal(String(archived.customerId), customerId);
    assert.equal(await PersonalSentMessage.countDocuments({ messageId: native.letter.messageId }), 0);
    await sync.syncPersonalInbox(projectId, salesId, factory);
    assert.equal(sentSources, 2);
    validity++;
    await sync.syncPersonalInbox(projectId, salesId, factory);
    assert.equal(sentSources, 4);
    assert.equal(await PersonalSentMessage.countDocuments({ messageId: externalId }), 1);
    assert.equal(await mailModels.MailMessage.countDocuments({ messageId: externalId }), 0);
    const sent = await request('GET', '/mail?folder=sent&limit=100', salesToken);
    const list = sent.items.find((row: { id: string }) => row.id === archived.id);
    assert.equal(list.source, 'mailbox');
    assert.ok(!list.bcc?.length);
    const detail = await request('GET', `/mail/${archived.id}?direction=outbound`, salesToken);
    assert.deepEqual(detail.mail.cc, ['copies@example.test']);
    assert.deepEqual(detail.mail.bcc, ['hidden@example.test']);
    for (const token of [otherToken, adminToken]) {
      await request('GET', `/mail/${archived.id}?direction=outbound`, token, undefined, 404);
    }
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>(resolve => protocol.close(() => resolve()));
  }
});

test('P0-3 group reply keeps the reviewed envelope through a draft and schedule, checks suppression and stops on partial delivery', async () => {
  const customerAddress = `group-${suffix}@example.test`;
  const { id: groupCustomer } = await request('POST', '/customers', salesToken, { name: 'Group fixture customer', email: customerAddress }, 201);
  const source = mime(`group-${suffix}`, customerAddress, { subject: 'Fictional group RFQ' }).toString()
    .replace('To: sales@example.com', `To: ${personalMailbox}, another-buyer@example.test`)
    .replace('Cc: copy@example.com', 'Cc: copy@example.test\r\nBcc: inbound-hidden@example.test');
  const parent = await sync.importMail(Buffer.from(source), 'group-reply', projectId, {
    mailAccountId: personalMailAccountId, userId: salesId, address: personalMailbox,
  });
  assert.equal(String(parent.customerId), groupCustomer);
  const baseBody = { customerId: groupCustomer, subject: 'Re: Fictional group RFQ', content: '<p>Fictional reply</p>', markAsDeveloped: false };
  const cc = ['another-buyer@example.test', 'copy@example.test'];
  const bcc = ['outgoing-hidden@example.test'];
  const requestKey = randomUUID();
  const input = { ...baseBody, replyToId: parent.id, requestKey, saveAsDraft: true, cc: [...cc, personalMailbox, cc[0]], bcc: [...bcc, cc[0], customerAddress] };
  await request('POST', '/letters', salesToken, { ...baseBody, cc }, 400);
  await request('POST', `/mail/${parent.id}/reply`, adminToken, { ...baseBody, cc }, 404);
  const draft = await request('POST', '/letters', salesToken, input, 201);
  const id = draft.letter.id;
  assert.deepEqual(draft.letter.cc, cc);
  assert.deepEqual(draft.letter.bcc, bcc);
  assert.equal((await request('POST', '/letters', salesToken, input, 201)).letter.id, id);
  await request('POST', '/letters', salesToken, { ...input, bcc: ['different@example.test'] }, 409);
  assert.deepEqual((await request('GET', `/letters/${id}`, salesToken)).bcc, bcc);
  assert.equal((await request('GET', `/letters/${id}`, adminToken)).bcc, undefined);
  await request('POST', `/letters/${id}/resend`, adminToken, { saveAsDraft: true, bcc: [] }, 404);
  const list = await request('GET', `/letters?customerId=${groupCustomer}`, salesToken);
  assert.equal(list.items.find((row: { id: string }) => row.id === id)?.bcc, undefined);
  await request('POST', `/letters/${id}/review`, salesToken, { decision: 'approve' });
  await request('POST', `/letters/${id}/resend`, salesToken, { bcc: [] }, 409);
  const scheduledAt = new Date(Date.now() + 3600000).toISOString();
  const result = await request('POST', `/letters/${id}/resend`, salesToken, { scheduledAt }, 201);
  assert.equal(result.letter.id, id);
  assert.equal(result.letter.status, 'scheduled');
  assert.deepEqual(result.letter.bcc, bcc);
  const { suppressEmail } = await import('../src/services/mail-compliance.service');
  await suppressEmail({ projectId, email: bcc[0], reason: 'unsubscribe', source: 'admin' });
  await due(id);
  await queue.processMailJob(id, async () => { assert.fail('suppressed envelope entered SMTP'); });
  assert.equal((await models.DevelopmentLetter.findById(id))?.status, 'cancelled');

  const retried = await request('POST', `/letters/${id}/resend`, salesToken, { bcc: [], scheduledAt }, 201);
  const retryId = retried.letter.id;
  await due(retryId);
  const temporaryMessageIds: string[] = [];
  await queue.processMailJob(retryId, async payload => {
    temporaryMessageIds.push(payload.messageId!);
    assert.deepEqual(payload.cc, cc);
    return { accepted: false, channel: 'mock', retryable: true, durationMs: 0 };
  });
  assert.equal((await models.DevelopmentLetter.findById(retryId))?.status, 'retrying');
  await due(retryId);
  await queue.processMailJob(retryId, async payload => {
    assert.equal(payload.messageId, temporaryMessageIds[0]);
    assert.equal(payload.to, customerAddress);
    assert.equal(payload.inReplyTo, parent.messageId);
    assert.deepEqual(payload.cc, cc);
    assert.deepEqual(payload.bcc ?? [], []);
    return { accepted: true, channel: 'smtp', durationMs: 0, partialDelivery: { accepted: 2, rejected: 1 } };
  });
  await queue.processMailJob(retryId, async () => { assert.fail('accepted recipients would receive a duplicate'); });
  const detail = await request('GET', `/mail/${retryId}?direction=outbound`, salesToken);
  assert.deepEqual(detail.mail.partialDelivery, { accepted: 2, rejected: 1 });
  assert.equal(detail.mail.threadId, parent.threadId);
  assert.equal(detail.mail.status, 'sent');
  await request('POST', `/letters/${retryId}/resend`, salesToken, {}, 409);
});
