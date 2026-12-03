import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, mock, test } from 'node:test';
import { Types } from 'mongoose';
import * as XLSX from 'xlsx';
import { inquiryFixture } from './fixtures/integration-inquiry';

let f: Awaited<ReturnType<typeof inquiryFixture>>;
before(async () => {
  f = await inquiryFixture();
  const { tradeShipmentMigration } = await import('../src/migrations/030-trade-shipment');
  const { proformaPaymentLedgerMigration } = await import('../src/migrations/029-proforma-payment-ledger');
  await proformaPaymentLedgerMigration.up(f.db.connection);
  await tradeShipmentMigration.up(f.db.connection);
  await Promise.all([f.m.Deal.init(), f.m.CustomerWorkbenchItem.init()]);
});
after(async () => { await f?.cleanup(); });

async function request(path: string, method = 'GET', body?: object, actor = f.manager, project = String(f.project._id)) {
  const reply = await fetch(f.base + '/api' + path, { method, headers: f.headers(f.tokenFor(actor), project),
    body: body === undefined ? undefined : JSON.stringify(body) });
  const data = reply.headers.get('content-type')?.includes('application/json')
    ? (await reply.json()).data : Buffer.from(await reply.arrayBuffer());
  return { status: reply.status, data, headers: reply.headers };
}

test('a split-carton shipment produces consistent CI and PL, blocks unpaid release and creates one reminder and repeat deal', async () => {
  const { ProformaInvoice } = await import('../src/models/ProformaInvoice');
  const { TradeShipment } = await import('../src/models/TradeShipment');
  const { runTradeShipmentJobs } = await import('../src/services/trade-shipment-worker.service');
  const scope = { organizationId: f.org._id, projectId: f.project._id };
  const user = (username: string) => f.asA(() => f.m.User.create({ ...scope, username, role: 'user',
    passwordHash: 'fixture-unused-hash', projectIds: [scope.projectId], defaultProjectId: scope.projectId }));
  const [sales, finance] = await Promise.all([user('fictional-shipment-sales'), user('fictional-shipment-finance')]);
  const account = await f.asA(() => f.m.Customer.create({ ...scope, name: 'Fictional buyer', ownerId: sales._id }));
  const deal = await request('/accounts/' + account.id + '/deals', 'POST', { title: 'Fictional order', requestKey: randomUUID(), source: 'inquiry' }, sales);
  assert.equal(deal.status, 201);
  const dealId = new Types.ObjectId(deal.data.id);
  const carton = { lengthCm: 50, widthCm: 40, heightCm: 30, pcsPerCarton: 100, grossKg: 12, netKg: 10 };
  const catalog = await f.asA(() => f.m.Product.create({ ...scope, sku: 'FICTIONAL-CARTON-PL', name: '虚构纸盒', carton, hsCode: '0123456789' }));
  const template = { key: 'fixture', label: 'Fictional bank', currency: 'USD', method: 'bank_transfer', paymentInstructions: 'Internal test instructions',
    sampleCreditMode: 'balance_only', depositBps: 3000 };
  const invoice = await f.asA(() => ProformaInvoice.create({ ...scope, accountId: account._id, dealId,
    quotationId: new Types.ObjectId(), quotationNo: 'S-TEST', quotationVersion: 3, invoiceNo: 'PI-S-TEST', title: 'Fictional carton order',
    seller: '虚构商贸', buyer: 'Fictional importer', items: [{ productId: catalog._id, sku: catalog.sku, productName: catalog.name,
      quantity: 250, unitPrice: 8, amountMinor: 200000 }], currency: 'USD', incoterm: 'FOB', destination: 'Fictional destination',
    template, templateVersion: 1, itemsMinor: 200000, freightMinor: 2000, sampleCreditMinor: 5000,
    payableMinor: 197000, depositDueMinor: 60600, balanceDueMinor: 136400, issuedBy: sales._id, issuedAt: new Date(),
  }));
  assert.equal((await request('/fulfillment/payment-profile', 'PUT', { expectedVersion: 0, reviewerIds: [finance.id], templates: [template] })).status, 200);
  const invoicePath = '/fulfillment/invoices/' + invoice.id;
  const shipPath = invoicePath + '/shipment';
  const initial = await request(shipPath, 'GET', undefined, sales);
  assert.deepEqual(initial.data.draft.lines[0].carton, carton);
  assert.equal((await request(shipPath, 'GET', undefined, f.outsider, String(f.other._id))).status, 404);
  assert.equal((await request(shipPath + '/document?kind=pl', 'GET', undefined, sales)).status, 404);
  const dateOffset = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  const plan = { sellerAddress: 'Fictional Export Town', buyerAddress: 'Fictional Import Town', origin: 'Fictional Port A',
    destination: 'Fictional Port B', etd: dateOffset(-40), eta: dateOffset(-30), vessel: 'Fictional Vessel', voyage: 'TEST-V1', packages: [] };
  const created = await Promise.all([1, 2, 3].map(() => request(shipPath, 'POST', plan, sales)));
  assert(created.every(row => row.status === 201));
  let shipment = created[0].data;
  assert(created.every(row => row.data.id === shipment.id));
  assert.deepEqual(shipment.totals, { quantity: 250, cartons: 3, cbm: 0.18, grossKg: 31, netKg: 25 });
  assert.equal(shipment.lines[0].partialCartonPieces, 50);
  assert.equal(shipment.lines[0].hsCode, '0123456789');
  await f.asA(() => f.m.Product.updateOne({ _id: catalog._id }, { $set: { 'carton.grossKg': 40 } }));
  assert.deepEqual((await request(shipPath, 'GET', undefined, sales)).data.shipment.totals, shipment.totals);

  for (const kind of ['ci', 'pl']) {
    const workbook = await request(shipPath + '/document?kind=' + kind + '&format=xlsx', 'GET', undefined, sales);
    assert.equal(workbook.status, 200);
    const file = XLSX.read(workbook.data, { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json(file.Sheets[file.SheetNames[0]], { header: 1 }) as unknown[][];
    const cells = rows.flat();
    assert(cells.includes('PI-S-TEST') && cells.includes(250) && cells.includes('虚构纸盒'));
    assert(!cells.includes('Internal test instructions'));
    if (kind === 'ci') {
      assert(cells.includes('0123456789') && cells.includes('USD 1970.00'));
    } else {
      for (const value of [3, 50, 0.18, 31, 25]) assert(cells.includes(value));
      assert(!cells.includes('USD 1970.00'));
    }
    const pdf = await request(shipPath + '/document?kind=' + kind, 'GET', undefined, sales);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.data.subarray(0, 5).toString(), '%PDF-');
  }

  const change = (body: object, actor = sales, version = shipment.revision) =>
    request(shipPath, 'PATCH', { ...body, expectedVersion: version }, actor);
  const dispatch = await change({ action: 'dispatch', departedOn: dateOffset(-40), reference: 'Fictional shipping receipt', consumptionDays: 60 });
  assert.equal(dispatch.status, 200);
  shipment = dispatch.data;
  assert.equal(shipment.restockDueAt.slice(0, 10), dateOffset(-10));
  assert.equal(shipment.restockExpectedAt.slice(0, 10), dateOffset(20));
  assert.equal((await change({ action: 'request_bill' })).status, 409);
  assert.equal((await change({ action: 'record_bill', reference: 'Early dispatch attempt' }, f.manager)).status, 409);
  await runTradeShipmentJobs(new Date(Date.parse(shipment.restockDueAt) - 1));
  assert.equal(await f.m.CustomerWorkbenchItem.countDocuments({ customerId: account._id }), 0);
  await Promise.all([runTradeShipmentJobs(), runTradeShipmentJobs()]);
  assert.equal(await f.m.CustomerWorkbenchItem.countDocuments({ customerId: account._id }), 1);
  shipment = (await request(shipPath, 'GET', undefined, sales)).data.shipment;

  const slip = await request(invoicePath + '/payments', 'POST', { reference: 'FICTIONAL-PAYMENT-SHIP',
    base64: Buffer.from('%PDF-1.4\nShipment test payment\n%%EOF').toString('base64') }, sales);
  assert.equal(slip.status, 201);
  assert.equal((await request('/fulfillment/payments/' + slip.data.id + '/review', 'POST', {
    decision: 'confirmed', grossMinor: 197000, feeMinor: 0, currency: 'USD', rateToInvoice: '1',
  }, finance)).status, 200);
  const requestedBill = await change({ action: 'request_bill' });
  assert.equal(requestedBill.status, 200);
  shipment = requestedBill.data;
  assert.equal((await change({ action: 'record_bill', reference: 'Fictional BL 01' })).status, 403);
  const released = await change({ action: 'record_bill', reference: 'Fictional BL 01' }, f.manager);
  assert.equal(released.status, 200);
  shipment = released.data;
  assert.equal(shipment.billReference, 'Fictional BL 01');

  const complaint = { action: 'complaint', requestKey: randomUUID(), category: 'quality', description: 'Fictional color issue' };
  const registered = await change(complaint);
  assert.equal(registered.status, 200);
  assert.equal((await change(complaint)).status, 200);
  shipment = registered.data;
  assert.equal(shipment.complaints.length, 1);
  const resolution = { action: 'resolve_complaint', complaintId: shipment.complaints[0].id, disposition: 'Fictional fix: inspect the next dye lot.',
    compensation: { amountMinor: 2200, reference: 'Fictional approved compensation record' } };
  assert.equal((await change(resolution)).status, 403);
  const resolved = await change(resolution, finance);
  assert.equal(resolved.status, 200);
  shipment = resolved.data;
  assert.equal(shipment.complaints[0].compensationMinor, 2200);
  assert.equal((await request(invoicePath, 'GET', undefined, sales)).data.paidMinor, 197000);

  const fail = mock.method(TradeShipment.prototype, 'save', async () => { throw Error('Fixture interrupted return order'); });
  try { assert.equal((await change({ action: 'repeat_deal' })).status, 500); } finally { fail.mock.restore(); }
  assert.equal(await f.m.Deal.countDocuments({ accountId: account._id, source: 'repeat_order' }), 0);
  const repeats = await Promise.all([change({ action: 'repeat_deal' }), change({ action: 'repeat_deal' })]);
  assert(repeats.every(row => row.status === 200));
  assert.equal(repeats[0].data.repeatDealId, repeats[1].data.repeatDealId);
  assert.equal(await f.m.Deal.countDocuments({ accountId: account._id, source: 'repeat_order' }), 1);
});
