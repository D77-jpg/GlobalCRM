import { before, after, beforeEach, test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { Types } from 'mongoose';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import nodemailer from 'nodemailer';
import { simpleParser } from 'mailparser';
import { inquiryFixture } from './fixtures/integration-inquiry';
let f: Awaited<ReturnType<typeof inquiryFixture>>;
before(async () => { f = await inquiryFixture(); });
after(async () => { mock.restoreAll(); await f?.cleanup(); });
beforeEach(() => mock.restoreAll());
const spec = yaml.load(readFileSync(join(__dirname, '../../docs/integration/integration-v1.openapi.yaml'), 'utf8')) as any;
const ajv = new Ajv({ strict: false, allErrors: true });
addFormats(ajv);
function check(r: any) { const s = spec.paths['/inquiries'].post.responses[r.status]?.content?.['application/json']?.schema; assert(s, 'Undocumented status ' + r.status); const v = ajv.compile({ ...s, components: spec.components }); assert(v(r.body), ajv.errorsText(v.errors)); }
function assertInboxSchema(path: string, method: 'get' | 'post', body: unknown) {
    const schema = spec.paths[path][method].responses['200'].content['application/json'].schema;
    const valid = ajv.compile({ ...schema, components: spec.components });
    assert(valid(body), ajv.errorsText(valid.errors));
}
function body(extra: any = {}) { return { schemaVersion: '1.0', sourceSystem: 'globalsite', externalInquiryId: randomUUID(), site: { id: 'fixture-site', name: 'Fictional Site' }, submittedAt: new Date().toISOString(), contact: { name: 'Fictional Buyer', email: randomUUID() + '@example.invalid', phone: '', company: 'Fictional Buyer Company', country: 'Germany' }, products: [{ globalSiteProductId: 'fixture-product', crmProductId: String(f.product._id), name: 'Fixture Pump' }], quantity: 12, message: 'Please discuss product options for our purchasing project.', attachments: [], source: { pageUrl: 'https://fixture.example.invalid/products/', referrer: null, utm: { source: 'fixture', medium: null, campaign: null, term: null, content: null }, device: 'desktop', firstVisitAt: null }, spamScore: 0, ...extra }; }
test('C3 HTTP contract: required scope, project binding, strict lengths, valid response, request logs redact body', async () => {
    for (const [payload, opts, status] of [[body(), { token: f.limited.token }, 403], [body(), { project: String(f.other._id) }, 404], [body(), { project: String(f.another._id) }, 404], [body({ message: 'x'.repeat(8001) }), {}, 422], [body({ unexpected: 'no' }), {}, 422]] as any[]) {
        const r = await f.request('/inquiries', payload, opts);
        assert.equal(r.status, status);
        check(r);
    }
    const p = body(), r = await f.request('/inquiries', p);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    check(r);
    const row = await f.asA(() => f.m.IntegrationInquiry.findById(r.body.data.inquiryId).select('+secret'));
    assert(!JSON.stringify(row).includes(p.message));
    assert(!JSON.stringify(row).includes(p.contact.email));
    const c = await f.asA(() => f.m.Customer.findById(r.body.data.customerId));
    assert.equal(c.status, 'pending');
    assert.equal(c.leadSource, 'globalsite');
    assert.equal(String(c.ownerId), String(f.manager._id));
    const notices = await f.userRequest('/globalsite-inquiries/notifications');
    assert.equal(notices.status, 200);
    assert(notices.body.data.items.some((n: any) => n.id === r.body.data.inquiryId));
    await new Promise(r => setTimeout(r, 50));
    const logs = await f.asA(() => f.m.IntegrationRequestLog.find({ route: '/api/integrations/v1/inquiries' }));
    assert(!JSON.stringify(logs).includes(p.contact.email));
    assert(!JSON.stringify(logs).includes(p.message));
});
test('concurrent idempotency and business identity preserve one inquiry across keys/credentials', async () => {
    const p = body({ contact: { name: 'Fictional Repeat', email: randomUUID() + '@repeat.invalid', phone: '', company: 'Fictional Repeat', country: '' } }), key = randomUUID();
    const replies = await Promise.all(Array.from({ length: 4 }, () => f.request('/inquiries', p, { key })));
    assert(replies.every(r => r.status === 201), JSON.stringify(replies.map(r => r.body)));
    replies.forEach(r => assert.deepEqual(r.body.data, replies[0].body.data));
    const replay = await f.request('/inquiries', p, { key: randomUUID() });
    assert.deepEqual(replay.body.data, replies[0].body.data);
    const changed = await f.request('/inquiries', { ...p, message: 'Changed body' }, { key });
    assert.equal(changed.status, 409);
    const another = await f.asA(() => f.credential.createCredential({ name: 'FICTIONAL replacement', projectIds: [String(f.project._id)], scopes: ['inquiries:write'] }));
    assert.deepEqual((await f.request('/inquiries', p, { token: another.token, key: randomUUID() })).body.data, replies[0].body.data);
    assert.equal(await f.asA(() => f.m.IntegrationInquiry.countDocuments({ externalInquiryId: p.externalInquiryId })), 1);
    assert.equal(await f.asA(() => f.m.Deal.countDocuments({ source: 'globalsite', sourceKey: replies[0].body.data.inquiryId })), 1);
});
test('email/domain matching preserves sales fields and other integration references; public email domains stay separate', async () => {
    const email = 'buyer-' + randomUUID() + '@business.invalid';
    const existing = await f.asA(() => f.m.Customer.create({ projectId: f.project._id, name: 'Sales maintained', email, status: 'negotiating', ownerId: f.manager._id, externalSystem: 'existing', externalId: 'old-reference', leadSource: 'referral' }));
    const p = body({ contact: { name: 'Fictional New Name', email, phone: '', company: 'New Company', country: 'Germany' } });
    const r = await f.request('/inquiries', p);
    assert.equal(r.body.data.customerId, String(existing._id));
    const second = await f.request('/inquiries', body({ contact: { ...p.contact, email: 'another-' + randomUUID() + '@business.invalid' } }));
    assert.equal(second.body.data.customerId, String(existing._id));
    const deals = (await f.userRequest('/accounts/' + existing.id + '/deals')).body.data.items;
    assert.deepEqual(new Set(deals.map((deal: { inquiryId: string }) => deal.inquiryId)), new Set([r.body.data.inquiryId, second.body.data.inquiryId]));
    assert(deals.find((deal: { inquiryId: string; contactId: string | null }) => deal.inquiryId === r.body.data.inquiryId).contactId);
    assert.equal(deals.find((deal: { inquiryId: string; contactId: string | null }) => deal.inquiryId === second.body.data.inquiryId).contactId, null);
    const current = await f.asA(() => f.m.Customer.findById(existing._id));
    assert.equal(current.name, 'Sales maintained');
    assert.equal(current.status, 'negotiating');
    assert.equal(current.externalSystem, 'existing');
    assert.equal(current.leadSource, 'referral');
    const list = await f.userRequest('/customers?leadSource=globalsite');
    assert(list.body.data.items.some((c: any) => c.id === String(existing._id)));
    const one = await f.request('/inquiries', body({ contact: { ...p.contact, email: randomUUID() + '@qq.com' } })), two = await f.request('/inquiries', body({ contact: { ...p.contact, email: randomUUID() + '@qq.com' } }));
    assert.notEqual(one.body.data.customerId, two.body.data.customerId);
});
test('failed Deal write rolls back the new inquiry and permits a complete replay', async () => {
    const p = body({ contact: { name: 'Fictional failure buyer', email: randomUUID() + '@rollback.invalid', phone: '', company: '', country: '' } });
    const key = randomUUID();
    const fail = mock.method(f.m.Deal, 'create', async () => { throw new Error('fixture Deal write interruption'); });
    try {
        assert.equal((await f.request('/inquiries', p, { key })).status, 500);
        assert.equal(await f.asA(() => f.m.IntegrationInquiry.countDocuments({ externalInquiryId: p.externalInquiryId })), 0);
        assert.equal(await f.asA(() => f.m.Customer.countDocuments({ email: p.contact.email })), 0);
    } finally {
        fail.mock.restore();
    }
    const replay = await f.request('/inquiries', p, { key });
    assert.equal(replay.status, 201);
    check(replay);
    assert.equal(await f.asA(() => f.m.Deal.countDocuments({ sourceKey: replay.body.data.inquiryId })), 1);
});
test('private views enforce customer assignment and organization; reply draft uses existing writer and suppression', async () => {
    const p = body({ contact: { name: 'Fictional Reply', email: randomUUID() + '@reply.invalid', phone: '', company: '', country: '' } }), r = await f.request('/inquiries', p), id = r.body.data.inquiryId;
    const detail = await f.userRequest('/globalsite-inquiries?customerId=' + r.body.data.customerId);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.data.items[0].message, p.message);
    assert.equal((await f.userRequest('/globalsite-inquiries/' + id + '/reply-draft', {}, f.viewer)).status, 403);
    assert.equal((await f.userRequest('/globalsite-inquiries/' + id + '/reply-draft', {}, f.outsider, String(f.other._id))).status, 404);
    const draft = await f.userRequest('/globalsite-inquiries/' + id + '/reply-draft', {});
    assert.equal(draft.status, 200, JSON.stringify(draft.body));
    assert.equal(draft.body.data.status, 'draft');
    const letter = await f.asA(() => f.m.DevelopmentLetter.findById(draft.body.data.letterId));
    assert.equal(letter.recipientEmail, p.contact.email);
    assert.equal(letter.status, 'draft');
    assert.equal((await f.userRequest('/globalsite-inquiries/' + id + '/reply-draft', {})).body.data.letterId, draft.body.data.letterId);
    await f.asA(async () => { const { suppressEmail } = await import('../src/services/mail-compliance.service'); await suppressEmail({ projectId: String(f.project._id), email: p.contact.email, reason: 'manual', source: 'admin' }); });
    assert.equal((await f.userRequest('/globalsite-inquiries/' + id + '/reply-draft', {})).status, 409);
    assert.equal((await f.userRequest('/globalsite-inquiries/' + id + '/read', {})).status, 200);
});

test('P0-4 preserves archived business records and sends fresh website inquiries to the manager for review', async () => {
    const payload = body({ contact: { name: 'Fictional Recycle Buyer', email: randomUUID() + '@recycle.invalid', phone: '', company: 'Fictional Recycle Company', country: '' } });
    const initial = await f.request('/inquiries', payload);
    assert.equal(initial.status, 201);
    const { customerId } = initial.body.data;
    const { MailMessage } = await import('../src/models/MailMessage');
    const originalMail = await f.asA(() => MailMessage.create({ projectId: f.project._id, customerId,
        dedupKey: randomUUID(), threadId: randomUUID(), from: payload.contact.email, subject: 'Fictional archived mail',
        text: 'Fictional mail body must survive archive', visibility: 'project_shared', sentAt: new Date() }));
    const letter = await f.userRequest('/letters', { customerId, subject: 'Fictional pending task', content: '<p>Fixture reply</p>',
        requestKey: randomUUID(), scheduledAt: new Date(Date.now() + 3600000).toISOString(), markAsDeveloped: false });
    assert.equal(letter.status, 201, JSON.stringify(letter.body));
    const letterId = letter.body.data.letter.id;
    const headers = f.headers(f.tokenFor(f.manager));
    const archive = () => fetch(f.base + '/api/customers/' + customerId, { method: 'DELETE', headers });
    const failAudit = mock.method(f.m.AuditLog.prototype, 'save', async function () { throw new Error('fixture audit interruption'); });
    try {
        assert.equal((await archive()).status, 500);
        assert.equal((await f.userRequest('/customers/' + customerId)).status, 200);
        assert.equal((await f.asA(() => f.m.DevelopmentLetter.findById(letterId)))?.status, 'scheduled');
    } finally { failAudit.mock.restore(); }

    assert.equal((await archive()).status, 200);
    assert.equal((await f.userRequest('/customers/' + customerId)).status, 404);
    assert.equal((await f.userRequest('/letters/' + letterId)).status, 404);
    assert.equal((await f.userRequest('/mail/' + originalMail.id)).status, 404);
    assert.equal((await f.userRequest('/customers/export', undefined, f.viewer)).status, 403);
    assert.equal((await f.userRequest('/customers/recycle-bin', undefined, f.viewer)).status, 403);
    assert.equal((await f.userRequest('/customers/recycle-bin/' + customerId + '/restore', {}, f.outsider, String(f.other._id))).status, 404);
    assert.equal((await f.asA(() => f.m.DevelopmentLetter.findById(letterId)))?.status, 'cancelled');

    const repeat = body({ contact: payload.contact, message: 'Another fictional website inquiry for the archived customer.' });
    const received = await f.request('/inquiries', repeat);
    assert.equal(received.status, 201);
    check(received);
    assert.equal(received.body.data.action, 'linked');
    assert.equal(received.body.data.customerId, customerId);
    const { inquiryId } = received.body.data;
    assert.deepEqual((await f.request('/inquiries', repeat)).body.data, received.body.data);
    assert.equal(await f.asA(() => f.m.IntegrationInquiry.countDocuments({ customerId })), 2);
    assert.equal((await f.userRequest('/customers/' + customerId)).status, 404);
    const managerNotices = await f.userRequest('/globalsite-inquiries/notifications');
    assert.equal(managerNotices.body.data.items.find((item: { id: string }) => item.id === inquiryId)?.url, '/customers?recycle=' + customerId);
    const inbox = await f.userRequest('/globalsite-inquiries?customerId=' + customerId);
    assert.equal(inbox.body.data.items.find((item: { id: string }) => item.id === inquiryId)?.message, repeat.message);
    assert.deepEqual((await f.userRequest('/globalsite-inquiries?customerId=' + customerId, undefined, f.viewer)).body.data.items, []);
    assert.equal((await f.userRequest('/globalsite-inquiries/' + inquiryId + '/reply-draft', {})).status, 404);

    const recycle = await f.userRequest('/customers/recycle-bin?id=' + customerId);
    assert.deepEqual(recycle.body.data.items.map((item: { id: string }) => item.id), [customerId]);
    assert.equal((await f.userRequest('/customers/recycle-bin/' + customerId + '/restore', {})).status, 200);
    assert.equal((await f.userRequest('/customers/' + customerId)).status, 200);
    assert.equal((await f.userRequest('/mail/' + originalMail.id)).body.data.mail.text, originalMail.text);
    assert.equal((await f.userRequest('/letters/' + letterId)).body.data.status, 'cancelled');
    const events = await f.asA(() => f.m.AuditLog.find({ targetId: customerId, action: { $in: ['customer.delete', 'customer.restore'] } }));
    assert.deepEqual(events.map(event => event.action).sort(), ['customer.delete', 'customer.restore']);
});

test('approved quotation is pinned to an inquiry draft and reviewed before the real queue path sends it', async () => {
    const contact = { name: 'Fictional quotation buyer', email: randomUUID() + '@quote.inquiries.invalid', phone: '', company: '', country: '' };
    const first = await f.request('/inquiries', body({ contact }));
    const another = await f.request('/inquiries', body({ contact }));
    assert.equal(first.status, 201);
    assert.equal(another.body.data.customerId, first.body.data.customerId);
    const { customerId, inquiryId } = first.body.data;
    const deal = await f.asA(() => f.m.Deal.findOne({ accountId: customerId, source: 'globalsite', sourceKey: another.body.data.inquiryId }));
    assert(deal);
    const headers = f.headers(f.tokenFor(f.manager));
    async function request(path: string, method: string, payload?: unknown) {
        return fetch(f.base + '/api' + path, { headers, method, body: payload === undefined ? undefined : JSON.stringify(payload) });
    }
    async function approvedQuote(title: string) {
        const created = await f.userRequest('/customers/' + customerId + '/quotations', {
            title, currency: 'USD', items: [{ productName: 'Fictional shipping kit', quantity: 25, unitPrice: 8.4 }],
        });
        assert.equal(created.status, 201);
        const id = created.body.data.id;
        assert.equal((await f.userRequest('/quotations/' + id + '/submit-approval', {})).status, 200);
        const reviewed = await f.userRequest('/quotations/' + id + '/review-approval', { decision: 'approved' });
        assert.equal(reviewed.status, 200);
        return reviewed.body.data;
    }
    const quote = await approvedQuote('Fictional reply quotation');
    const unrelated = await approvedQuote('Fictional unrelated Deal quotation');
    assert.equal((await request('/accounts/' + customerId + '/deals/' + deal.id + '/quotations/' + unrelated.id, 'PUT')).status, 200);
    const inboxPath = '/inbox/inquiries/' + inquiryId;
    const available = await f.userRequest(inboxPath + '/quotations');
    assert.equal(available.status, 200);
    assertInboxSchema('/inbox/inquiries/{inquiryId}/quotations', 'get', available.body);
    const inquiry = await f.userRequest(inboxPath + '?customerId=' + customerId);
    assert.equal(inquiry.status, 200);
    assertInboxSchema('/inbox/inquiries/{inquiryId}', 'get', inquiry.body);
    assert.equal(inquiry.body.data.items[0].id, inquiryId);
    assert.equal((await f.userRequest('/globalsite-inquiries?inquiryId=' + inquiryId)).status, 422);
    assert.deepEqual(available.body.data.items.map((value: { id: string }) => value.id), [quote.id]);
    const reply = inboxPath + '/reply-draft';
    const selection = { quotation: { quotationId: quote.id, version: quote.version } };
    assert.equal((await f.userRequest(reply, {})).status, 422);
    assert.equal((await f.userRequest(reply, { quotation: { quotationId: unrelated.id, version: unrelated.version } })).status, 404);
    assert.equal((await f.userRequest(reply, selection, f.viewer)).status, 403);
    const oldReplyPath = '/globalsite-inquiries/' + inquiryId + '/reply-draft';
    assert.equal((await f.userRequest(oldReplyPath, selection)).status, 422);
    const preexisting = await f.userRequest(oldReplyPath, {});
    const draft = await f.userRequest(reply, selection);
    assert.equal(draft.status, 200);
    assertInboxSchema('/inbox/inquiries/{inquiryId}/reply-draft', 'post', draft.body);
    assert.equal(draft.body.data.letterId, preexisting.body.data.letterId);
    assert.equal((await f.userRequest(reply, selection)).body.data.letterId, draft.body.data.letterId);
    const letter = '/letters/' + draft.body.data.letterId;
    const detail = await f.userRequest(letter);
    assert.deepEqual(detail.body.data.quotationAttachment, {
        quotationId: quote.id, quotationNo: quote.quotationNo, version: quote.version,
    });
    const preview = await request(letter + '/quotation', 'GET');
    assert.equal(preview.status, 200);
    const expectedPdf = Buffer.from(await preview.arrayBuffer());
    assert.ok(expectedPdf.subarray(0, 4).equals(Buffer.from('%PDF')));
    assert.ok(!expectedPdf.includes(Buffer.from('DRAFT')));
    assert.equal((await f.userRequest(letter + '/resend', {})).status, 409);
    assert.equal((await f.userRequest(letter + '/review', { decision: 'approve' })).status, 409);
    assert.equal((await f.userRequest(letter + '/resend', selection)).status, 409);
    const firstPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGM4wcAAAAJcAMlDyBJGAAAAAElFTkSuQmCC';
    const secondPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYDgBAADMAMkncsFaAAAAAElFTkSuQmCC';
    const content = '<p>Fixture specifications</p><table><tbody><tr><td>Material</td><td>Canvas</td></tr></tbody></table>'
        + '<p><img src="data:image/png;base64,' + firstPng + '" alt="Fixture sample">'
        + '<img src="https://fixture.example.invalid/tracker.png"><img src="data:image/png;base64,AAAA"></p>';
    const rendered = await f.userRequest('/letters/preview', {
        customerId, subject: 'Re: Fixture specifications', content, mailKind: 'inbound_reply',
    });
    assert.equal(rendered.status, 200);
    assert.match(rendered.body.data.html, /<table[^>]*>[\s\S]*Material[\s\S]*Canvas/);
    assert.ok(rendered.body.data.html.includes(firstPng));
    assert.ok(!rendered.body.data.html.includes('tracker.png'));
    assert.ok(!rendered.body.data.html.includes('base64,AAAA'));
    assert.match(rendered.body.data.text, /Material \| Canvas/);
    const approved = await f.userRequest(letter + '/review', { decision: 'approve', ...selection, content });
    assert.equal(approved.status, 200);
    const changedImage = { ...selection, content: content.replace(firstPng, secondPng) };
    assert.equal((await f.userRequest(letter + '/resend', changedImage)).status, 409);
    const scheduled = await f.userRequest(letter + '/resend', { scheduledAt: new Date(Date.now() + 300000).toISOString(), ...selection });
    assert.equal(scheduled.status, 201);
    await f.asA(() => f.m.DevelopmentLetter.updateOne({ _id: draft.body.data.letterId }, { $set: { nextAttemptAt: new Date(0) } }));
    const { processMailJob } = await import('../src/services/mail-queue.service');
    let sent = 0;
    await f.tenant.runWithTenant({ bypass: true }, () => processMailJob(draft.body.data.letterId, async payload => {
        sent++;
        const transport = nodemailer.createTransport({ streamTransport: true, buffer: true });
        const mime = await transport.sendMail({ from: 'sender@fixture.invalid', to: payload.to,
            subject: payload.subject, html: payload.html, text: payload.text, attachments: payload.attachments });
        const email = await simpleParser(mime.message, { skipImageLinks: true });
        const pdf = email.attachments.find(part => part.contentType === 'application/pdf');
        const product = email.attachments.find(part => part.contentId?.includes('product-'));
        assert.deepEqual(pdf?.content, expectedPdf);
        assert.deepEqual(product?.content, Buffer.from(firstPng, 'base64'));
        assert(product?.cid && email.html && email.html.includes('cid:' + product.cid));
        assert.match(email.html, /Material[\s\S]*Canvas/);
        assert.ok(!email.html.includes('tracker.png'));
        assert.match(email.text ?? '', /Material \| Canvas/);
        return { accepted: true, channel: 'mock', durationMs: 1 };
    }));
    assert.equal(sent, 1);
    assert.equal((await f.m.DevelopmentLetter.findById(draft.body.data.letterId))?.status, 'sent');
    assert.equal((await f.userRequest(letter + '/resend', changedImage)).status, 409);

    const otherDraft = await f.userRequest('/inbox/inquiries/' + another.body.data.inquiryId + '/reply-draft', {
        quotation: { quotationId: unrelated.id, version: unrelated.version },
    });
    assert.equal(otherDraft.status, 200);
    const otherLetterId = otherDraft.body.data.letterId;
    const otherLetter = '/letters/' + otherLetterId;
    const otherSelection = { quotation: { quotationId: unrelated.id, version: unrelated.version } };
    assert.equal((await f.userRequest(otherLetter + '/review', { decision: 'approve', ...otherSelection })).status, 200);
    assert.equal((await f.userRequest(otherLetter + '/resend', { scheduledAt: new Date(Date.now() + 300000).toISOString(), ...otherSelection })).status, 201);
    assert.equal((await request('/customers/' + customerId + '/quotations/' + unrelated.id, 'PUT', { title: 'Edited fixture quotation' })).status, 200);
    await f.asA(() => f.m.DevelopmentLetter.updateOne({ _id: otherLetterId }, { $set: { nextAttemptAt: new Date(0) } }));
    await f.tenant.runWithTenant({ bypass: true }, () => processMailJob(otherLetterId, async () => {
        sent++;
        return { accepted: true, channel: 'mock', durationMs: 1 };
    }));
    assert.equal(sent, 1);
    assert.equal((await f.m.DevelopmentLetter.findById(otherLetterId))?.status, 'failed');
    assert.equal((await request(otherLetter + '/quotation', 'GET')).status, 409);
});

test('private inbox searches each authorized source, keeps old links and pages across equal timestamps', async () => {
    const marker = 'Fictional inbox pallet RFQ ' + randomUUID();
    const submittedAt = new Date().toISOString();
    const reply = await f.request('/inquiries', body({ submittedAt, message: marker }));
    assert.equal(reply.status, 201);
    const { customerId, inquiryId } = reply.body.data;
    const { MailMessage } = await import('../src/models/MailMessage');
    const { PersonalSentMessage } = await import('../src/models/PersonalSentMessage');
    const { ChannelConversation } = await import('../src/models/ChannelConversation');
    const { ChannelMessage } = await import('../src/models/ChannelMessage');
    const scope = { organizationId: f.org._id, projectId: f.project._id, customerId, sentAt: new Date(submittedAt) };
    const email = await f.asA(() => MailMessage.create({
        ...scope, from: 'fictional@inbox.invalid', mailboxUserId: f.manager._id,
        mailAccountId: new Types.ObjectId(), messageId: '<' + randomUUID() + '@inbox.invalid>',
        subject: 'Fictional inbox subject', text: marker, threadId: randomUUID(), dedupKey: randomUUID(), readBy: [f.manager.id],
    }));
    await f.asA(() => MailMessage.create({
        ...scope, from: 'other@inbox.invalid', mailboxUserId: f.viewer._id,
        subject: 'Fictional unrelated private subject', text: marker, threadId: randomUUID(), dedupKey: randomUUID(),
    }));
    const channel = await f.asA(() => ChannelConversation.create({
        organizationId: f.org._id, projectId: f.project._id, customerId, ownerId: f.manager._id,
        channel: 'whatsapp', externalContactId: randomUUID(), lastMessageAt: submittedAt,
        lastMessageDirection: 'inbound', contactName: 'Fictional recent contact',
    }));
    await ChannelMessage.collection.insertOne({
        organizationId: f.org._id, projectId: f.project._id, conversationId: channel._id, channel: 'whatsapp',
        direction: 'inbound', sentAt: new Date(submittedAt), text: marker,
    });
    const draft = await f.userRequest('/letters', {
        customerId, subject: 'Fictional inbox draft', content: '<p>' + marker + '</p>', requestKey: randomUUID(), saveAsDraft: true,
    });
    assert.equal(draft.status, 201);

    const searchPath = '/inbox?search=' + encodeURIComponent(marker);
    const uri = searchPath + '&limit=2';
    const first = await f.userRequest(uri);
    assert.equal(first.status, 200);
    assertInboxSchema('/inbox', 'get', first.body);
    assert.equal(first.body.data.items.length, 2);
    assert(first.body.data.nextCursor);
    const second = await f.userRequest(uri + '&cursor=' + first.body.data.nextCursor);
    assert.equal(second.status, 200);
    assert.equal(second.body.data.nextCursor, null);
    const rows = [...first.body.data.items, ...second.body.data.items];
    assert.deepEqual(new Set(rows.map(row => row.source)), new Set(['mail', 'channels', 'inquiries', 'drafts']));
    assert.equal(rows.find(row => row.source === 'mail').id, email.id);
    assert.equal(rows.find(row => row.source === 'mail').unread, false);
    assert.equal(rows.find(row => row.source === 'inquiries').id, inquiryId);
    assert(!JSON.stringify(rows).includes(marker));
    assert(rows.find(row => row.source === 'mail').href.includes('/mail?'));
    assert(rows.find(row => row.source === 'channels').href.includes('/channels?'));
    assert.equal((await f.userRequest(uri, undefined, f.outsider, String(f.other._id))).body.data.items.length, 0);
    const pending = await f.userRequest(searchPath + '&filter=reply&limit=10');
    assert(pending.body.data.items.some((row: { id: string }) => row.id === email.id));
    const sent = {
        ...scope, to: [email.from], inReplyTo: email.messageId,
    };
    await PersonalSentMessage.collection.insertOne({ ...sent, dedupKey: randomUUID(), mailAccountId: email.mailAccountId, mailboxUserId: f.viewer._id });
    const privateMatch = await f.userRequest(searchPath + '&filter=reply&limit=10');
    assert(privateMatch.body.data.items.some((row: { id: string }) => row.id === email.id));
    const personalReply = await PersonalSentMessage.collection.insertOne({
        ...sent, dedupKey: randomUUID(), mailAccountId: email.mailAccountId, mailboxUserId: f.manager._id,
    });
    const externallyAnswered = await f.userRequest(searchPath + '&filter=reply&limit=10');
    assert.equal(externallyAnswered.status, 200);
    assert(!externallyAnswered.body.data.items.some((row: { id: string }) => row.id === email.id));
    await PersonalSentMessage.collection.deleteOne({ _id: personalReply.insertedId });
    await f.m.DevelopmentLetter.collection.insertOne({
        organizationId: f.org._id, projectId: f.project._id, customerId: email.customerId, replyToMailId: email._id, status: 'sent',
    });
    const answered = await f.userRequest(searchPath + '&filter=reply&limit=10');
    assert(!answered.body.data.items.some((row: { id: string }) => row.id === email.id));
    assert.equal((await f.userRequest(uri + '&cursor=invalid')).status, 400);
});

test('attachment failure does not roll back inquiry; subsequent download is bounded, hashed and private', async () => {
    const bytes = Buffer.from('%PDF-1.7\nFictional fixture\n%%EOF'), attachment = { id: randomUUID(), fileName: 'fictional.pdf', downloadUrl: 'https://files.example.invalid/signed', expiresAt: new Date(Date.now() + 3600000).toISOString(), mime: 'application/pdf', bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
    const r = await f.request('/inquiries', body({ attachments: [attachment] }));
    assert.equal(r.status, 201);
    const id = r.body.data.inquiryId;
    const worker = await import('../src/services/integration-inquiry-worker.service');
    mock.method(worker.inquiryAttachmentTransport, 'download', async () => { throw Error('synthetic failure'); });
    const claim = () => f.asA(() => f.m.IntegrationInquiryAttachment.findOneAndUpdate({ inquiryId: id }, { $set: { status: 'running', owner: 'fixture', leaseUntil: new Date(Date.now() + 60000) }, $inc: { fence: 1, attempts: 1 } }, { new: true }));
    await f.asA(async () => worker.processInquiryAttachment(await claim()));
    assert(await f.asA(() => f.m.IntegrationInquiry.findById(id)));
    assert.equal((await f.asA(() => f.m.IntegrationInquiryAttachment.findOne({ inquiryId: id }))).errorCode, 'ATTACHMENT_DOWNLOAD_FAILED');
    (worker.inquiryAttachmentTransport.download as any).mock.mockImplementation(async () => bytes);
    await f.asA(async () => worker.processInquiryAttachment(await claim()));
    const detail = (await f.userRequest('/globalsite-inquiries?customerId=' + r.body.data.customerId)).body.data.items[0];
    assert.equal(detail.attachments[0].status, 'stored');
    assert(!JSON.stringify(detail).includes(attachment.downloadUrl));
    const download = await fetch(f.base + detail.attachments[0].url, { headers: { Authorization: 'Bearer ' + f.tokenFor(f.manager), 'X-Project-Id': String(f.project._id) } });
    assert.equal(download.status, 200);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);
    const isolated = await fetch(f.base + detail.attachments[0].url, { headers: { Authorization: 'Bearer ' + f.tokenFor(f.outsider), 'X-Project-Id': String(f.other._id) } });
    assert.equal(isolated.status, 404);
});
test('attachment transport rejects unconfigured/internal sources, redirects and oversized bodies', async () => {
    const http = await import('node:http'), net = await import('../src/services/integration-download.service'), env = (await import('../src/config/env')).default;
    let targetHits = 0;
    const server = http.createServer((req, res) => { if (req.url === '/redirect') {
        res.writeHead(302, { Location: '/target' });
        res.end();
    }
    else if (req.url === '/large') {
        res.end(Buffer.alloc(200));
    }
    else {
        targetHits++;
        res.end('fixture');
    } });
    await new Promise<void>(r => server.listen(0, '127.0.0.1', () => r()));
    const origin = 'http://127.0.0.1:' + (server.address() as any).port, saved = { origins: env.GLOBALSITE_ATTACHMENT_ORIGINS, local: env.GLOBALSITE_ALLOW_LOCAL, mode: env.NODE_ENV };
    try {
        env.GLOBALSITE_ATTACHMENT_ORIGINS = '';
        env.GLOBALSITE_ALLOW_LOCAL = true;
        await assert.rejects(() => net.downloadInquiryAttachment(origin + '/file', 100), /ATTACHMENT_SOURCE_NOT_ALLOWED/);
        env.GLOBALSITE_ATTACHMENT_ORIGINS = origin;
        assert.equal((await net.downloadInquiryAttachment(origin + '/file', 100)).toString(), 'fixture');
        await assert.rejects(() => net.downloadInquiryAttachment(origin + '/redirect', 100));
        assert.equal(targetHits, 1);
        await assert.rejects(() => net.downloadInquiryAttachment(origin + '/large', 100));
        env.NODE_ENV = 'production';
        await assert.rejects(() => net.downloadInquiryAttachment(origin + '/file', 100), /ATTACHMENT_SOURCE_NOT_ALLOWED/);
        env.NODE_ENV = 'test';
        env.GLOBALSITE_ATTACHMENT_ORIGINS = 'https://public.example.invalid';
        mock.method(net.inquiryDownloadNetwork, 'lookup', async () => [{ address: '10.0.0.1', family: 4 }]);
        await assert.rejects(() => net.downloadInquiryAttachment('https://public.example.invalid/signed', 100), /ATTACHMENT_URL_UNSAFE/);
    }
    finally {
        env.GLOBALSITE_ATTACHMENT_ORIGINS = saved.origins;
        env.GLOBALSITE_ALLOW_LOCAL = saved.local;
        env.NODE_ENV = saved.mode;
        await new Promise<void>(r => server.close(() => r()));
    }
});
