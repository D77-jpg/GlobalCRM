import assert from 'node:assert/strict';
import { after, before, mock, test } from 'node:test';
import { inquiryFixture } from './fixtures/integration-inquiry';

let f: Awaited<ReturnType<typeof inquiryFixture>>;
let lead: Awaited<ReturnType<typeof salesperson>>;
let member: Awaited<ReturnType<typeof salesperson>>;
let independent: Awaited<ReturnType<typeof salesperson>>;

function salesperson(username: string) {
  return f.m.User.create({
    organizationId: f.org._id, username, displayName: username, passwordHash: 'Fictional only', role: 'user',
    projectIds: [f.project._id, f.another._id], defaultProjectId: f.project._id,
  });
}

before(async () => {
  f = await inquiryFixture();
  [lead, member, independent] = await Promise.all([
    salesperson('fictional-team-lead'), salesperson('fictional-team-member'), salesperson('fictional-independent'),
  ]);
  await f.m.Quotation.init();
});
after(async () => { await f?.cleanup(); });

async function request(role: 'lead' | 'member' | 'independent' | 'manager' | 'viewer', method: string, path: string, body?: unknown, projectId?: string) {
  const users = { lead, member, independent, manager: f.manager, viewer: f.viewer };
  const headers = f.headers(f.tokenFor(users[role]), projectId ?? String(f.project._id));
  return fetch(f.base + '/api' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}
async function json(role: Parameters<typeof request>[0], method: string, path: string, expected: number, body?: unknown, projectId?: string) {
  const response = await request(role, method, path, body, projectId);
  const data = await response.json();
  assert.equal(response.status, expected, JSON.stringify(data));
  return data.data;
}

test('project membership grants only current team access and same-team handoff', async () => {
  const teams = [{ name: 'Fictional design team', leadId: lead.id, memberIds: [member.id] }];
  await json('member', 'PUT', '/projects/sales-teams', 403, { version: 0, teams });
  await json('manager', 'PUT', '/projects/sales-teams', 400, { version: 0, teams: [...teams, { ...teams[0], name: 'Duplicate member' }] });
  const configured = await json('manager', 'PUT', '/projects/sales-teams', 200, { version: 0, teams });
  assert.equal(configured.version, 1);
  await json('manager', 'PUT', '/projects/sales-teams', 409, { version: 0, teams: [] });
  assert.equal((await json('lead', 'GET', '/projects/sales-teams/access', 200)).canReview, true);
  assert.equal((await json('lead', 'GET', '/projects/sales-teams/access', 200, undefined, String(f.another._id))).canReview, false);
  const customer = await json('member', 'POST', '/customers', 201, { name: 'Fictional group business' });
  const outsider = await json('independent', 'POST', '/customers', 201, { name: 'Fictional other business' });
  await json('lead', 'GET', '/customers/' + customer.id, 200);
  await json('lead', 'GET', '/customers/' + outsider.id, 404);
  await json('member', 'GET', '/customers/' + outsider.id, 404);
  await json('lead', 'GET', '/customers/' + customer.id, 404, undefined, String(f.another._id));
  assert.equal((await json('lead', 'GET', '/customers?ownerId=' + independent.id, 200)).total, 0);
  const { MailMessage } = await import('../src/models/MailMessage');
  await f.asA(() => MailMessage.create({
    projectId: f.project._id, customerId: customer.id, mailboxUserId: member._id, visibility: 'private',
    from: 'fixture@private-mail.invalid', subject: 'Fictional member-private marker', sentAt: new Date(),
    threadId: 'fictional-team-mail-thread', dedupKey: 'fictional-team-mail-dedup',
  }));
  const timeline = await json('lead', 'GET', '/customers/' + customer.id + '/timeline', 200);
  assert.doesNotMatch(JSON.stringify(timeline), /Fictional member-private marker/);
  await json('lead', 'GET', '/customers/' + customer.id + '/reply-mails', 404);
  await json('lead', 'POST', '/customers/' + customer.id + '/handoff', 404, { ownerId: independent.id });
  const moved = await json('lead', 'POST', '/customers/' + customer.id + '/handoff', 200, { ownerId: lead.id });
  assert.equal(moved.ownerId, lead.id);
  await json('member', 'GET', '/customers/' + customer.id, 404);
});

test('priced quote approval gates single status, all-or-nothing batch and PDF, with invalidation', async () => {
  const product = await f.asA(() => f.m.Product.create({
    projectId: f.project._id, name: 'Fictional protected item', sku: 'P12-APPROVAL',
    floorPrice: 10, floorPriceCurrency: 'USD', unitCost: 8, unitCostCurrency: 'USD', targetMarginPct: 25,
  }));
  const customer = await json('member', 'POST', '/customers', 201, { name: 'Fictional permitted business' });
  const outside = await json('independent', 'POST', '/customers', 201, { name: 'Fictional unrelated business' });
  const create = (role: 'member' | 'independent', target: string, title: string, unitPrice: number) =>
    json(role, 'POST', '/customers/' + target + '/quotations', 201, {
      title, status: 'sent', currency: 'USD', items: [{ productId: product.id, productName: product.name, quantity: 50, unitPrice }],
    });
  const floor = await create('member', customer.id, 'Fictional below floor', 9);
  const margin = await create('member', customer.id, 'Fictional below margin', 10);
  const approvedPrice = await create('member', customer.id, 'Fictional above thresholds', 12);
  const other = await create('independent', outside.id, 'Fictional other team quote', 9);
  assert.equal(floor.approvalStatus, 'pending_approval');
  assert.equal(margin.approvalStatus, 'pending_approval');
  assert.equal(floor.status, 'draft');
  assert.equal(approvedPrice.status, 'sent');
  assert.doesNotMatch(JSON.stringify(floor), /approvalFingerprint|unitCost|targetMarginPct/);
  const quotePath = '/customers/' + customer.id + '/quotations/';
  const rates = await json('manager', 'PUT', '/quotations/exchange-rates', 200, {
    expectedVersion: null, validUntil: new Date(Date.now() + 86400000).toISOString(), rates: { CNY: 0.15 },
  });
  const cny = await json('member', 'POST', quotePath, 201, {
    title: 'Fictional CNY price verification', currency: 'CNY', expectedExchangeRateVersion: rates.version,
    items: [{ productId: product.id, productName: product.name, quantity: 10, unitPrice: 60 }],
  });
  assert.equal(cny.currency, 'CNY');
  assert.equal(cny.totalAmount, 600);
  assert.equal(cny.exchangeRate.version, rates.version);
  assert.equal(cny.approvalStatus, 'pending_approval');
  await json('member', 'PUT', quotePath + floor.id + '/status', 409, { status: 'sent' });
  const draft = await request('member', 'GET', '/quotations/' + floor.id + '/pdf');
  assert.equal(draft.status, 200);
  assert.ok(Buffer.from(await draft.arrayBuffer()).includes(Buffer.from('DRAFT')));
  await json('lead', 'POST', '/quotations/' + other.id + '/review-approval', 404, { decision: 'approved' });
  await json('member', 'POST', '/quotations/' + floor.id + '/review-approval', 403, { decision: 'approved' });
  const allowed = await json('lead', 'POST', '/quotations/' + floor.id + '/review-approval', 200, { decision: 'approved' });
  assert.equal(allowed.approvalStatus, 'approved');
  const official = await request('member', 'GET', '/quotations/' + floor.id + '/pdf');
  assert.equal(official.status, 200);
  assert.notEqual(official.headers.get('etag'), draft.headers.get('etag'));
  assert.ok(!Buffer.from(await official.arrayBuffer()).includes(Buffer.from('DRAFT')));
  const bulk = (status: string, ids: string[], result: number) => json('member', 'POST', '/quotations/bulk/status', result, {
    status, entries: ids.map(quotationId => ({ quotationId, customerId: customer.id })),
  });
  await bulk('sent', [floor.id, margin.id], 409);
  assert.equal((await json('member', 'GET', '/quotations/' + floor.id, 200)).status, 'draft');
  const sent = await bulk('sent', [floor.id, approvedPrice.id], 200);
  assert(sent.every((row: { status: string }) => row.status === 'sent'));

  await f.asA(() => f.m.Product.updateOne({ _id: product._id, projectId: f.project._id }, { $set: { floorPrice: 11 } }));
  const stale = await request('member', 'GET', '/quotations/' + floor.id + '/pdf', undefined);
  assert.equal(stale.status, 200);
  assert.ok(Buffer.from(await stale.arrayBuffer()).includes(Buffer.from('DRAFT')));
  await json('member', 'PUT', quotePath + floor.id + '/status', 409, { status: 'negotiating' });
  const pending = await json('member', 'GET', '/quotations/' + floor.id, 200);
  assert.equal(pending.approvalStatus, 'pending_approval');
});

test('15 Shanghai calendar days produce reminders; supervisor confirms and only one seller can claim', async () => {
  const { customerProtectionCutoff } = await import('../src/services/customer-public-pool.service');
  assert.equal(customerProtectionCutoff(new Date('2026-11-29T00:05:00+08:00')).toISOString(), '2026-11-14T16:00:00.000Z');
  async function dormant(name: string, owner = member) {
    const active = await f.asA(() => f.m.Customer.create({ name, projectId: f.project._id, ownerId: owner._id, status: 'pending' }));
    await f.m.Customer.collection.updateOne({ _id: active._id, projectId: f.project._id }, {
      $set: { createdAt: new Date(Date.now() - 20 * 86400000) },
    });
    return active;
  }
  const eligible = await dormant('Fictional overdue');
  const outside = await dormant('Fictional outside group', independent);
  const protectedByTask = await dormant('Fictional pending transmission');
  await f.m.DevelopmentLetter.collection.insertOne({
    organizationId: f.org._id, projectId: f.project._id, customerId: protectedByTask._id, status: 'scheduled',
  });
  const protectedByDeal = await dormant('Fictional active deal');
  await f.m.Deal.create({
    organizationId: f.org._id, projectId: f.project._id, accountId: protectedByDeal._id, source: 'inquiry',
    sourceKey: 'fixture-open-deal', title: 'Fictional quotation discussion', stage: 'inquiry',
  });
  const protectedByFollowup = await dormant('Fictional recent followup');
  await f.m.FollowUp.collection.insertOne({
    organizationId: f.org._id, projectId: f.project._id, customerId: protectedByFollowup._id, followUpAt: new Date(),
  });
  const path = '/customers/public-pool';
  const listed = await json('lead', 'GET', path + '/reminders', 200);
  assert.deepEqual(listed.items.map((row: { id: string }) => row.id), [eligible.id]);
  assert.equal(String((await f.m.Customer.findById(eligible.id))?.ownerId), member.id);
  await json('member', 'GET', path + '/reminders', 403);
  await json('lead', 'POST', path + '/' + outside.id + '/release', 404, {});
  await json('lead', 'POST', path + '/' + protectedByTask.id + '/release', 409, {});
  const release = (status: number) => json('lead', 'POST', path + '/' + eligible.id + '/release', status, {});
  const failAudit = mock.method(f.m.AuditLog.prototype, 'save', async () => { throw new Error('Fictional audit failure'); });
  try {
    await release(500);
    assert.equal(String((await f.m.Customer.findById(eligible.id))?.ownerId), member.id);
  } finally { failAudit.mock.restore(); }
  await release(200);
  assert.deepEqual((await json('member', 'GET', path, 200)).items.map((row: { id: string }) => row.id), [eligible.id]);
  const claims = await Promise.all(['member', 'independent'].map(role => request(role as 'member' | 'independent', 'POST', path + '/' + eligible.id + '/claim', {})));
  assert.deepEqual(claims.map(reply => reply.status).sort(), [200, 404]);
  assert.equal((await json('member', 'GET', path, 200)).total, 0);
  const events = await f.m.CustomerEvent.find({ projectId: f.project._id, customerId: eligible._id, type: 'owner_changed' });
  assert.equal(events.length, 2);
});
