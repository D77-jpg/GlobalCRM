import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, mock, test } from 'node:test';
import { Types } from 'mongoose';
import { inquiryFixture } from './fixtures/integration-inquiry';

let f: Awaited<ReturnType<typeof inquiryFixture>>;
let sampleModel: typeof import('../src/models/SampleOrder').SampleOrder;
before(async () => {
  process.env.AI_PROVIDER = 'mock';
  process.env.SAMPLE_TRACKING_17TRACK_TOKEN = '';
  process.env.SAMPLE_TRACKING_PROJECT_IDS = '';
  f = await inquiryFixture();
  sampleModel = (await import('../src/models/SampleOrder')).SampleOrder;
  const { sampleOrderMigration } = await import('../src/migrations/028-sample-order');
  await sampleOrderMigration.up(f.db.connection);
  await Promise.all([f.m.Deal.init(), f.m.DevelopmentLetter.init(), f.m.CustomerWorkbenchItem.init()]);
});
after(async () => { await f?.cleanup(); });

async function patch(path: string, body: object, actor = f.manager) {
  const response = await fetch(f.base + '/api' + path, {
    method: 'PATCH', headers: f.headers(f.tokenFor(actor)), body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test('a sample order retains its versions, deduplicates delivery and drafts and credits only one PI', async () => {
  const owner = await f.asA(() => f.m.User.create({
    username: 'fictional-sample-sales', displayName: 'Sample Sales', role: 'user',
    passwordHash: 'unused-isolated-test-hash', projectIds: [f.project._id], defaultProjectId: f.project._id,
  }));
  const account = await f.asA(() => f.m.Customer.create({
    name: 'Fictional sample buyer', email: 'purchasing@fixture.invalid',
    ownerId: owner._id, projectId: f.project._id,
  }));
  const accountPath = '/accounts/' + account.id;
  const contact = await f.userRequest(accountPath + '/contacts', { name: 'Fixture designer', email: 'design@fixture.invalid' });
  assert.equal(contact.status, 201);
  const deal = await f.userRequest(accountPath + '/deals', {
    title: 'Fictional sample deal', source: 'inquiry', contactId: contact.body.data.id, requestKey: randomUUID(),
  });
  assert.equal(deal.status, 201);
  const path = accountPath + '/deals/' + deal.body.data.id + '/samples';
  const request = {
    requestKey: randomUUID(), title: 'Fictional drawer box', kind: 'custom', specifications: 'Red 120 mm',
    artworkVersion: 'fixture-v1', feeMinor: 8500, currency: 'USD', creditMinimumQuantity: 500,
  };
  const submissions = await Promise.all(Array.from({ length: 4 }, () => f.userRequest(path, request, owner)));
  assert(submissions.every(row => row.status === 201));
  const sample = submissions[0].body.data;
  assert(submissions.every(row => row.body.data.id === sample.id));
  assert.deepEqual(Object.keys(sample).sort(), [
    'creditMinimumQuantity', 'currency', 'feeMinor', 'id', 'kind', 'revision', 'title', 'updatedAt', 'versions',
  ]);
  assert.deepEqual(Object.keys(sample.versions[0]).sort(), ['artworkVersion', 'createdAt', 'number', 'specifications']);
  assert.equal((await f.userRequest(path, { ...request, feeMinor: 1000 }, owner)).status, 409);
  assert.equal((await f.userRequest(path, request, f.viewer)).status, 403);
  assert.equal((await f.userRequest(path, undefined, f.outsider, String(f.other._id))).status, 404);
  assert.equal((await f.userRequest(path, undefined, owner)).body.data.total, 1);

  const item = path + '/' + sample.id;
  assert.equal((await patch(item, { action: 'fee', reference: 'Fictional receipt', expectedVersion: 0 }, owner)).status, 403);
  const fee = await patch(item, { action: 'fee', reference: 'Fictional receipt', expectedVersion: 0 });
  assert.equal(fee.status, 200);
  const revisions = await Promise.all(['navy', 'blue'].map(colour => patch(item, {
    action: 'revise', specifications: colour + ' 120 mm', artworkVersion: 'fixture-v2', expectedVersion: fee.body.data.revision,
  }, owner)));
  assert.deepEqual(revisions.map(result => result.status).sort(), [200, 409]);
  const revised = revisions.find(row => row.status === 200)!.body.data;
  assert.deepEqual(revised.versions.map((version: { artworkVersion: string }) => version.artworkVersion), ['fixture-v1', 'fixture-v2']);
  const shippedAt = new Date(Date.now() - 4 * 86_400_000).toISOString();
  const deliveredAt = new Date(Date.now() - 2 * 86_400_000 - 60_000).toISOString();
  const shipped = await patch(item, { action: 'ship', carrier: 'fedex', trackingNumber: 'FIXTURETRACK01',
    shippedAt, expectedVersion: revised.revision }, owner);
  assert.equal(shipped.status, 200);
  const delivery = { action: 'tracking', status: 'delivered', eventAt: deliveredAt,
    trackingNumber: 'FIXTURETRACK01', expectedVersion: shipped.body.data.revision };
  assert.equal((await patch(item, { ...delivery, trackingNumber: 'FIXTUREWRONG02' }, owner)).status, 409);
  assert.equal((await patch(item, delivery, owner)).status, 200);
  assert.equal((await patch(item, delivery, owner)).status, 200);

  const { runSampleOrderJobs } = await import('../src/services/sample-order-worker.service');
  const due = new Date(Date.parse(deliveredAt) + 2 * 86_400_000);
  await runSampleOrderJobs(new Date(+due - 1));
  assert.equal(await f.m.CustomerWorkbenchItem.countDocuments({ customerId: account._id }), 0);
  const interrupted = mock.method(f.m.DevelopmentLetter, 'findOneAndUpdate', () => {
    throw new Error('Fictional draft write interruption');
  });
  const attemptAt = new Date();
  try {
    await runSampleOrderJobs(attemptAt);
    assert.equal(await f.m.CustomerWorkbenchItem.countDocuments({ customerId: account._id }), 1);
    assert.equal(await f.m.DevelopmentLetter.countDocuments({ customerId: account._id }), 0);
  } finally {
    interrupted.mock.restore();
  }
  const retryAt = new Date(+attemptAt + 300_001);
  await Promise.all([runSampleOrderJobs(retryAt), runSampleOrderJobs(retryAt)]);
  await runSampleOrderJobs(retryAt);
  const items = await f.m.CustomerWorkbenchItem.find({ customerId: account._id }).lean();
  assert.equal(items.length, 1);
  assert.equal(+items[0].dueAt!, +due);
  const drafts = await f.m.DevelopmentLetter.find({ customerId: account._id }).lean();
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].status, 'draft');
  assert.equal(drafts[0].recipientEmail, 'design@fixture.invalid');
  const final = (await f.userRequest(path, undefined, owner)).body.data.items[0];
  assert.equal(final.versions[1].draftId, String(drafts[0]._id));
  const approved = await patch(item, { action: 'confirm', reference: 'Fictional buyer confirmation',
    expectedVersion: final.revision }, owner);
  assert.equal(approved.status, 200);
  assert.equal((await f.m.CustomerWorkbenchItem.findById(items[0]._id).lean())?.status, 'resolved');
  assert.equal((await patch(item, delivery, owner)).status, 200);
  await runSampleOrderJobs();
  assert.equal(await f.m.DevelopmentLetter.countDocuments({ customerId: account._id }), 1);
  assert.equal(await f.m.CustomerWorkbenchItem.countDocuments({ customerId: account._id }), 1);

  const { claimSampleFeeCredit } = await import('../src/services/sample-order.service');
  const scope = { organizationId: f.org._id, projectId: f.project._id, accountId: account._id,
    dealId: new Types.ObjectId(deal.body.data.id) };
  const firstPi = new Types.ObjectId();
  const credit = { piId: firstPi, sampleId: new Types.ObjectId(sample.id), currency: 'USD' as const,
    quantity: 500, grossMinor: 100_000 };
  const call = (params: typeof credit) => f.db.connection.transaction(session => claimSampleFeeCredit(scope, params, session));
  await assert.rejects(call({ ...credit, quantity: 499 }), /抵扣条款/);
  await assert.rejects(f.db.connection.transaction(async session => {
    const result = await claimSampleFeeCredit(scope, credit, session);
    assert.equal(result.amountMinor, 8500);
    throw new Error('fixture interrupted PI persistence');
  }), /fixture interrupted PI persistence/);
  assert.equal((await sampleModel.findById(sample.id).lean())?.creditedPiId, undefined);
  const attempts = await Promise.allSettled([call(credit), call({ ...credit, piId: new Types.ObjectId() })]);
  assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 1);
  const winner = (await sampleModel.findById(sample.id).lean())?.creditedPiId;
  assert(winner);
  assert.equal((await call({ ...credit, piId: winner })).amountMinor, 8500);
  await assert.rejects(call({ ...credit, piId: new Types.ObjectId() }), /其他 PI/);
});

test('carrier only registers untracked parcels and requires the matching carrier and a delivery timestamp', async () => {
  const { createSampleCarrierLookup } = await import('../src/services/sample-carrier.service');
  const tracking = { carrier: 'ups' as const, trackingNumber: 'FIXTUREUPS020' };
  const paths: string[] = [];
  let registered = false;
  const at = '2026-01-01T09:20:00Z';
  const fakeHttp: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    paths.push(url.pathname);
    assert.equal(url.hostname, 'api.17track.net');
    assert.equal(init?.redirect, 'error');
    assert.deepEqual(JSON.parse(String(init?.body)), [{ number: tracking.trackingNumber, carrier: 100002 }]);
    const parcel = { number: tracking.trackingNumber, carrier: 100002 };
    if (url.pathname.endsWith('/register')) {
      registered = true;
      return Response.json({ code: 0, data: { accepted: [parcel], rejected: [] } });
    }
    if (!registered) return Response.json({ code: 0, data: { accepted: [], rejected: [
      { number: tracking.trackingNumber, error: { code: -18019902 } },
    ] } });
    return Response.json({ code: 0, data: { accepted: [{ ...parcel, track_info: {
      latest_status: { status: 'Delivered' }, latest_event: { time_utc: '2026-01-02T00:00:00Z' },
      tracking: { providers: [{ events: [{ sub_status: 'Delivered_Other', time_utc: at }] }] },
    } }], rejected: [] } });
  };
  const lookup = createSampleCarrierLookup('fixture-token', fakeHttp);
  assert.equal(await lookup(tracking), null);
  assert.deepEqual(await lookup(tracking), { status: 'delivered', trackingNumber: tracking.trackingNumber, eventAt: at });
  assert.deepEqual(paths.map(path => path.split('/').at(-1)), ['gettrackinfo', 'register', 'gettrackinfo']);
});
