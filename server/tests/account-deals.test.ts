import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, mock, test } from 'node:test';
import { inquiryFixture } from './fixtures/integration-inquiry';

let f: Awaited<ReturnType<typeof inquiryFixture>>;
before(async () => {
  f = await inquiryFixture();
  await Promise.all([f.m.Contact.init(), f.m.Deal.init(), f.m.Quotation.init()]);
});
after(async () => { await f?.cleanup(); });

function account(name: string, extra: Record<string, unknown> = {}) {
  return f.asA(() => f.m.Customer.create({
    projectId: f.project._id, ownerId: f.manager._id, name, ...extra,
  }));
}

async function put(path: string, body?: unknown) {
  const result = await fetch(f.base + '/api' + path, {
    method: 'PUT', headers: f.headers(f.tokenFor(f.manager)),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: result.status, body: await result.json() };
}

function quote(customerId: string, extra: Record<string, unknown> = {}) {
  return f.asA(() => f.m.Quotation.create({
    customerId, projectId: f.project._id, createdBy: f.manager._id,
    title: 'Fictional order quotation', quotationNo: randomUUID(),
    currency: 'USD', status: 'negotiating', items: [{ productName: 'Fixture', quantity: 4, unitPrice: 25 }],
    ...extra,
  }));
}

test('025 preserves Accounts and quoted amounts, creates only the one unambiguous Deal and retries without duplicates', async () => {
  const { accountContactsDealsMigration: migration } = await import('../src/migrations/025-account-contacts-deals');
  const { AccountMigrationReview } = await import('../src/models/AccountMigrationReview');
  const a = await account('Fictional unambiguous', {
    email: 'procurement@fictional-unambiguous.invalid', status: 'negotiating',
    alternateContacts: [{ name: 'Fixture alternate', email: 'design@fictional-unambiguous.invalid', source: 'fixture', confidence: 87 }],
  });
  const multiple = await account('Fictional multiple', { status: 'quoting' });
  const shared = await account('Fictional shared', { email: 'one@fictional-shared.invalid', status: 'negotiating' });
  await account('Fictional second business', { website: 'https://www.fictional-shared.invalid/' });
  const differentOwner = await account('Fictional unclear owner', { status: 'negotiating' });
  const archived = await account('Fictional archived', { status: 'negotiating', archivedAt: new Date() });
  const goodQuote = await quote(a.id);
  await quote(multiple.id);
  await quote(multiple.id, { status: 'draft' });
  await quote(shared.id);
  await quote(differentOwner.id, { createdBy: f.viewer._id });
  await quote(archived.id);

  const beforeAccounts = await f.m.Customer.collection.find({}).sort({ _id: 1 }).toArray();
  const beforeQuotes = await f.m.Quotation.collection.find({}).sort({ _id: 1 }).toArray();
  const fail = mock.method(f.m.Quotation.collection, 'updateOne', async () => { throw new Error('fixture quotation Link interruption'); });
  try {
    await assert.rejects(() => migration.up(f.db.connection), /fixture quotation Link interruption/);
    assert.equal(await f.m.Deal.countDocuments({ source: 'legacy' }), 0);
    assert.deepEqual(await f.m.Quotation.collection.find({}).sort({ _id: 1 }).toArray(), beforeQuotes);
  } finally {
    fail.mock.restore();
  }
  await migration.up(f.db.connection);
  const deals = await f.m.Deal.find({ source: 'legacy' }).lean();
  assert.equal(deals.length, 1);
  assert.equal(String(deals[0].accountId), a.id);
  assert.equal(deals[0].stage, 'negotiating');
  assert.equal(deals[0].expectedAmount, undefined);
  const afterQuotes = await f.m.Quotation.collection.find({}).sort({ _id: 1 }).toArray();
  const links = afterQuotes.filter(row => row.dealId);
  assert.equal(links.length, 1);
  assert.equal(String(links[0]._id), goodQuote.id);
  assert.equal(String(links[0].dealId), String(deals[0]._id));
  assert.deepEqual(afterQuotes.map(({ dealId: _link, ...old }) => old), beforeQuotes);
  assert.deepEqual(await f.m.Customer.collection.find({}).sort({ _id: 1 }).toArray(), beforeAccounts);

  const review = await f.userRequest('/accounts/migration-reviews');
  assert.equal(review.status, 200);
  const byAccount = new Map(review.body.data.items.map((row: { accountId: string; reasons: string[] }) => [row.accountId, row.reasons]));
  assert.deepEqual(byAccount.get(multiple.id), ['unclear_quotation']);
  assert.deepEqual(byAccount.get(shared.id), ['shared_domain']);
  assert.deepEqual(byAccount.get(differentOwner.id), ['unclear_owner']);
  assert.equal(byAccount.has(archived.id), false);
  assert.equal((await f.userRequest('/accounts/migration-reviews', undefined, f.viewer)).status, 403);
  assert.equal((await put('/accounts/' + shared.id + '/migration-review')).status, 200);

  const contactsBefore = await f.m.Contact.collection.find({}).sort({ _id: 1 }).toArray();
  const reviewsBefore = await AccountMigrationReview.collection.find({}).sort({ _id: 1 }).toArray();
  await migration.up(f.db.connection);
  assert.deepEqual(await f.m.Deal.find({ source: 'legacy' }).lean(), deals);
  assert.deepEqual(await f.m.Contact.collection.find({}).sort({ _id: 1 }).toArray(), contactsBefore);
  assert.deepEqual(await AccountMigrationReview.collection.find({}).sort({ _id: 1 }).toArray(), reviewsBefore);
  const contacts = await f.userRequest('/accounts/' + a.id + '/contacts');
  assert.equal(contacts.body.data.find((row: { source: string }) => row.source === 'legacy_alternate').confidence, 87);
  const oldWrite = await put('/customers/' + a.id, { title: 'Updated legacy buyer position' });
  assert.equal(oldWrite.status, 200);
  const changed = await f.userRequest('/accounts/' + a.id + '/contacts');
  assert.equal(changed.body.data[0].title, 'Updated legacy buyer position');
  assert.equal(changed.body.data[0].id, contacts.body.data[0].id);
});

test('HTTP contacts, two inquiries, won-customer reorder, scoped quote links and concurrent replay', async () => {
  const a = await account('Fictional purchasing buyer', { email: 'buyer@fictional-deals.invalid', status: 'won' });
  const another = await account('Fictional different customer');
  const prefix = '/accounts/' + a.id;
  const contact = await f.userRequest(prefix + '/contacts', { name: 'Fictional designer', email: 'Design@fictional-deals.invalid', role: 'design' });
  assert.equal(contact.status, 201);
  assert.equal(contact.body.data.email, 'design@fictional-deals.invalid');
  const legacy = (await f.userRequest(prefix + '/contacts')).body.data[0];
  const purchase = { title: 'First purchase inquiry', contactId: legacy.id, source: 'inquiry', requestKey: randomUUID() };
  const replies = await Promise.all(Array.from({ length: 5 }, () => f.userRequest(prefix + '/deals', purchase)));
  assert(replies.every(reply => reply.status === 201));
  const first = replies[0].body.data;
  assert(replies.every(reply => reply.body.data.id === first.id));
  assert.equal(first.stage, null);
  assert.equal((await f.userRequest(prefix + '/deals', { ...purchase, title: 'Other payload' })).status, 409);
  const second = await f.userRequest(prefix + '/deals', {
    title: 'Independent design inquiry', contactId: contact.body.data.id, source: 'inquiry', requestKey: randomUUID(),
  });
  const repeat = await f.userRequest(prefix + '/deals', {
    title: 'Fictional repeat order', source: 'repeat_order', stage: 'quoting', expectedAmount: 240, currency: 'USD', requestKey: randomUUID(),
  });
  assert.equal(second.status, 201);
  assert.equal(repeat.status, 201);
  assert.equal(repeat.body.data.expectedUsd, 240);
  assert.equal((await f.userRequest(prefix + '/deals')).body.data.total, 3);
  assert.equal((await f.userRequest('/customers/' + a.id)).body.data.status, 'won');
  assert.equal((await f.userRequest('/accounts/' + another.id + '/deals', { ...purchase, contactId: contact.body.data.id })).status, 404);
  assert.equal((await f.userRequest(prefix + '/deals', purchase, f.viewer)).status, 403);
  assert.equal((await f.userRequest(prefix + '/deals', undefined, f.outsider, String(f.other._id))).status, 404);

  const valid = await quote(a.id);
  const wrong = await quote(another.id);
  const badProject = await quote(a.id, { projectId: f.another._id });
  const badOrg = await f.m.Quotation.collection.insertOne({
    projectId: f.project._id, organizationId: f.foreign._id, customerId: a._id,
    quotationNo: 'FICTIONAL-FOREIGN', title: 'Fictional foreign quotation',
  });
  const link = (dealId: string, quoteId: string) => put(prefix + '/deals/' + dealId + '/quotations/' + quoteId);
  for (const id of [wrong.id, badProject.id, String(badOrg.insertedId)]) {
    assert.equal((await link(first.id, id)).status, 404);
  }
  assert.equal((await link(first.id, valid.id)).status, 200);
  assert.equal((await link(first.id, valid.id)).status, 200);
  assert.equal((await link(second.body.data.id, valid.id)).status, 409);
  const linked = await f.userRequest(prefix + '/deals/' + first.id + '/quotations');
  assert.deepEqual(linked.body.data.items.map((row: { id: string }) => row.id), [valid.id]);
  assert.equal(linked.body.data.items[0].totalAmount, 100);
  assert.equal((await f.userRequest('/quotations/' + valid.id)).body.data.dealId, undefined);
});

test('inbound mail relinks an exact registered contact and leaves ambiguous accounts unlinked', async () => {
  const { importMail, relinkMailCustomers } = await import('../src/services/mail-sync.service');
  const { MailMessage } = await import('../src/models/MailMessage');
  const customer = await account('Fictional mail customer');
  const second = await account('Fictional ambiguous mail customer');
  const email = 'design@fictional-mail-contact.invalid';
  const addContact = (id: string) => f.userRequest('/accounts/' + id + '/contacts', { email, role: 'design' });
  const ingest = () => f.asA(() => importMail(Buffer.from([
    'From: ' + email,
    'To: fixture-sales@example.invalid',
    'Message-ID: <' + randomUUID() + '@fictional-mail-contact.invalid>',
    'Subject: Fictional contact reply',
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Fictional follow-up about dimensions.',
  ].join('\r\n')), 'fictional-account-mail', String(f.project._id)));
  const unmatched = await ingest();
  assert.equal(unmatched.customerId ?? null, null);
  assert.equal((await addContact(customer.id)).status, 201);
  assert.equal(String((await ingest()).customerId), customer.id);
  await f.asA(() => relinkMailCustomers({ projectId: String(f.project._id) }));
  assert.equal(String((await MailMessage.findById(unmatched.id))?.customerId), customer.id);
  assert.equal((await addContact(second.id)).status, 201);
  const ambiguous = await ingest();
  assert.equal(ambiguous.customerId ?? null, null);
  await f.asA(() => relinkMailCustomers({ projectId: String(f.project._id) }));
  assert.equal((await MailMessage.findById(ambiguous.id))?.customerId ?? null, null);
});

test('deal board pages independent deals, rejects stale moves and follows a queue across edited due dates', async () => {
  const marker = 'Fictional board ' + randomUUID();
  const due = new Date(Date.now() - 86_400_000);
  const buyer = await account(marker, { nextFollowUpAt: due });
  const extraBuyers = await Promise.all(Array.from({ length: 21 }, (_, index) => account(marker + ' ' + index, { nextFollowUpAt: due })));
  const excluded = await account(marker + ' recycled', { nextFollowUpAt: due, archivedAt: new Date() });
  const createDeal = (accountId: string, input: Record<string, unknown> = {}) => f.userRequest('/accounts/' + accountId + '/deals', {
    title: 'Fixture follow-up', source: 'inquiry', stage: 'inquiry', requestKey: randomUUID(), ...input,
  });
  const rows = await Promise.all(Array.from({ length: 4 }, () => createDeal(buyer.id)));
  assert(rows.every(row => row.status === 201));
  const oldDeal = await createDeal(buyer.id, { stage: 'lost', lossReason: 'Fictional prior order ended' });
  assert.equal(oldDeal.status, 201);
  await f.asA(() => f.m.Deal.create({
    organizationId: f.org._id, projectId: f.project._id, accountId: excluded._id,
    source: 'inquiry', sourceKey: randomUUID(), title: marker, stage: 'inquiry',
  }));
  const board = '/accounts/deal-board?search=' + encodeURIComponent(marker) + '&limit=2';
  const first = await f.userRequest(board);
  assert.equal(first.status, 200);
  assert.equal(first.body.data.find((lane: { stage: string }) => lane.stage === 'lost').total, 1);
  const inquiry = first.body.data.find((lane: { stage: string }) => lane.stage === 'inquiry');
  assert.equal(inquiry.total, 4);
  const second = await f.userRequest(board + '&stage=inquiry&page=2');
  assert.equal(second.status, 200);
  assert.equal(new Set([...inquiry.items, ...second.body.data[0].items].map(row => row.id)).size, 4);
  const outside = await f.userRequest(board, undefined, f.outsider, String(f.other._id));
  assert.equal(outside.status, 200);
  assert(outside.body.data.every((lane: { total: number }) => lane.total === 0));
  const target = oldDeal.body.data;
  const detail = '/accounts/' + buyer.id + '/deals/' + target.id;
  const move = async (stage: string, actor = f.manager) => fetch(f.base + '/api' + detail + '/stage', {
    method: 'PATCH', headers: f.headers(f.tokenFor(actor)),
    body: JSON.stringify({ stage, expectedUpdatedAt: target.updatedAt }),
  });
  assert.equal((await move('won', f.viewer)).status, 403);
  const concurrent = await Promise.all([move('quoting'), move('negotiating')]);
  assert.deepEqual(concurrent.map(response => response.status).sort(), [200, 409]);
  const latest = (await f.userRequest(detail)).body.data;
  assert.equal(latest.lossReason, null);
  assert.equal(latest.title, target.title);
  assert.equal((await f.userRequest('/customers/' + buyer.id)).body.data.status, 'pending');

  const queue = '/accounts/follow-up-queue';
  const start = await f.userRequest(queue);
  assert.equal(start.status, 200);
  assert.equal(start.body.data.items.length, 20);
  const processed = start.body.data.items[0].id;
  const saved = await f.userRequest('/customers/' + processed + '/follow-ups', {
    method: 'email', result: 'replied', content: 'Fictional specifications confirmed.',
    nextFollowUpAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
  });
  assert.equal(saved.status, 201);
  const end = await f.userRequest(queue + '?' + new URLSearchParams(start.body.data.next));
  assert.equal(end.status, 200);
  const ids = [...start.body.data.items, ...end.body.data.items].map(row => row.id);
  assert.equal(new Set(ids).size, 22);
  assert.deepEqual(new Set(ids), new Set([buyer.id, ...extraBuyers.map(row => row.id)]));
  assert.equal(end.body.data.next, null);
});
