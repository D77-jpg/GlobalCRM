import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, mock, test } from 'node:test';
import { Types } from 'mongoose';
import { inquiryFixture } from './fixtures/integration-inquiry';

let f: Awaited<ReturnType<typeof inquiryFixture>>;
before(async () => {
  f = await inquiryFixture();
  const { proformaPaymentLedgerMigration } = await import('../src/migrations/029-proforma-payment-ledger');
  await proformaPaymentLedgerMigration.up(f.db.connection);
});
after(async () => { await f?.cleanup(); });

async function request(path: string, method = 'GET', body?: object, actor = f.manager, project = String(f.project._id)) {
  const response = await fetch(f.base + '/api' + path, {
    method, headers: f.headers(f.tokenFor(actor), project), body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = response.headers.get('content-type')?.includes('application/json')
    ? (await response.json()).data : Buffer.from(await response.arrayBuffer());
  return { status: response.status, data, headers: response.headers };
}

test('accepted locked quote, one sample credit, two-person claims, FX, gross margin and PDF stay aligned', async () => {
  const { SampleOrder } = await import('../src/models/SampleOrder');
  const { PaymentLedger } = await import('../src/models/PaymentLedger');
  const user = (username: string) => f.asA(() => f.m.User.create({
    projectIds: [f.project._id], defaultProjectId: f.project._id, username, role: 'user', passwordHash: 'unused-fixture-hash',
  }));
  const [sales, finance] = await Promise.all([user('fictional-sales-pi'), user('fictional-finance-pi')]);
  const scope = { organizationId: f.org._id, projectId: f.project._id };
  const account = await f.asA(() => f.m.Customer.create({
    ...scope, name: 'Fictional Purchasing', company: 'Fictional Importer', ownerId: sales._id,
  }));
  const root = '/accounts/' + account.id;
  const deal = await request(root + '/deals', 'POST', { title: 'Fictional contract', source: 'inquiry', requestKey: randomUUID() }, sales);
  assert.equal(deal.status, 201);
  const dealId = new Types.ObjectId(deal.data.id);
  const quotation = await f.asA(() => f.m.Quotation.create({
    ...scope, customerId: account._id, dealId, quotationNo: 'FIXTURE-PI-1', title: 'Fictional export quote',
    currency: 'USD', incoterm: 'FOB', destinationPort: 'Fictional port', leadTime: '25 days',
    paymentTerms: '30% deposit', estimatedFreight: 40,
    items: [{ productName: '虚构纸盒 / Fictional Drawer Carton', quantity: 500, unitPrice: 5 }], createdBy: sales._id,
  }));
  const sample = await f.asA(() => SampleOrder.create({
    ...scope, accountId: account._id, dealId, title: 'Fictional signed sample', kind: 'custom', feeMinor: 8500,
    currency: 'USD', creditMinimumQuantity: 500, feeConfirmedAt: new Date(), feeConfirmedBy: f.manager._id,
    requestKey: randomUUID(), requestDigest: 'fixture-sample-pi', versions: [{ number: 1, specifications: 'Fictional carton',
      artworkVersion: 'fixture-v1', createdBy: sales._id, createdAt: new Date(), confirmedAt: new Date(), confirmedBy: sales._id }],
  }));
  const template = { key: 'usd-bank', label: 'Fictional USD bank', currency: 'USD', method: 'bank_transfer',
    paymentInstructions: 'Fictional Settlement Account 12345', depositBps: 3000, sampleCreditMode: 'balance_only' };
  const profile = { expectedVersion: 0, reviewerIds: [sales.id, finance.id], templates: [template] };
  assert.equal((await request('/fulfillment/payment-profile', 'PUT', profile, sales)).status, 403);
  assert.equal((await request('/fulfillment/payment-profile', 'PUT', { ...profile, reviewerIds: [f.outsider.id] })).status, 400);
  assert.equal((await request('/fulfillment/payment-profile', 'PUT', profile)).status, 200);
  assert.equal((await request('/fulfillment/payment-profile')).data.templates[0].paymentInstructions, template.paymentInstructions);
  assert.equal((await request('/fulfillment/payment-profile', 'GET', undefined, sales)).data.templates[0].paymentInstructions, undefined);

  const path = '/fulfillment' + root + '/deals/' + deal.data.id;
  const initial = { quotationId: quotation.id, quotationVersion: quotation.version, templateKey: template.key, templateVersion: 1 };
  assert.equal((await request(path + '/invoices', 'POST', initial, sales)).status, 409);
  assert.equal((await request('/quotations/' + quotation.id + '/submit-approval', 'POST', {}, sales)).status, 200);
  assert.equal((await request('/quotations/' + quotation.id + '/review-approval', 'POST', { decision: 'approved' })).status, 200);
  const accepted = await request('/customers/' + account.id + '/quotations/' + quotation.id + '/status', 'PUT', { status: 'accepted' }, sales);
  assert.equal(accepted.status, 200);
  assert.equal((await request(path + '/invoice-quotes', 'GET', undefined, sales)).data.total, 1);
  const payload = { ...initial, quotationVersion: accepted.data.version };
  const attempts = await Promise.all([1, 2, 3].map(() => request(path + '/invoices', 'POST', payload, sales)));
  assert(attempts.every(attempt => attempt.status === 201), JSON.stringify(attempts.map(attempt => attempt.status)));
  const invoice = attempts[0].data;
  assert(attempts.every(attempt => attempt.data.id === invoice.id));
  assert.deepEqual([invoice.itemsMinor, invoice.freightMinor, invoice.sampleCreditMinor, invoice.depositDueMinor,
    invoice.balanceDueMinor, invoice.payableMinor], [250000, 4000, 8500, 76200, 169300, 245500]);
  assert.equal(invoice.sampleId, sample.id);
  assert.equal(String((await SampleOrder.findById(sample.id).lean())?.creditedPiId), invoice.id);
  assert.equal((await request(path + '/invoices', 'POST', { ...payload, sampleId: null }, sales)).status, 409);

  const changed = await request('/fulfillment/payment-profile', 'PUT', { ...profile, expectedVersion: 1,
    templates: [{ ...template, depositBps: 2500, sampleCreditMode: 'before_split', paymentInstructions: 'Fictional newer account' }] });
  assert.equal(changed.status, 200);
  const invoicePath = '/fulfillment/invoices/' + invoice.id;
  const reloaded = await request(invoicePath, 'GET', undefined, sales);
  assert.equal(reloaded.data.template.depositBps, 3000);
  assert.equal(reloaded.data.template.paymentInstructions, template.paymentInstructions);
  for (const kind of ['proforma', 'contract']) {
    const pdf = await request(invoicePath + '/pdf?kind=' + kind, 'GET', undefined, sales);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal(pdf.data.subarray(0, 5).toString(), '%PDF-');
    assert(pdf.data.length > 2000);
  }

  const slipBytes = Buffer.from('%PDF-1.4\nFictional transfer one\n%%EOF');
  const submission = { base64: slipBytes.toString('base64'), reference: 'Fixture EUR 0101' };
  const payments = await Promise.all([1, 2, 3, 4].map(() => request(invoicePath + '/payments', 'POST', submission, sales)));
  assert(payments.every(payment => payment.status === 201));
  const receipt = payments[0].data;
  assert(payments.every(payment => payment.data.id === receipt.id));
  assert(!JSON.stringify(receipt).includes('slip'));
  const receiptPath = '/fulfillment/payments/' + receipt.id;
  assert.equal((await request('/customers/' + account.id, 'GET', undefined, finance)).status, 404);
  assert.equal((await request('/fulfillment/payments', 'GET', undefined, finance)).data.total, 1);
  assert.deepEqual((await request(receiptPath + '/slip', 'GET', undefined, finance)).data, slipBytes);
  assert.equal((await request(receiptPath + '/slip', 'GET', undefined, f.outsider, String(f.other._id))).status, 404);
  assert.equal((await request(invoicePath + '/payments', 'POST', { ...submission, reference: 'Edited reference' }, sales)).status, 409);
  const deposit = { decision: 'confirmed', currency: 'EUR', grossMinor: 90000, feeMinor: 2000, rateToInvoice: '0.875' };
  assert.equal((await request(receiptPath + '/review', 'POST', deposit, sales)).status, 403);
  assert.equal((await request(receiptPath + '/review', 'POST', deposit)).status, 403);

  const fail = mock.method(PaymentLedger.prototype, 'save', async () => { throw Error('Fixture receipt acknowledgement failure'); });
  try {
    assert.equal((await request(receiptPath + '/review', 'POST', deposit, finance)).status, 500);
  } finally {
    fail.mock.restore();
  }
  assert.equal((await request(invoicePath, 'GET', undefined, finance)).data.paidMinor, 0);
  const confirmations = await Promise.all([1, 2].map(() => request(receiptPath + '/review', 'POST', deposit, finance)));
  assert.deepEqual(confirmations.map(row => row.status).sort(), [200, 409]);
  const first = confirmations.find(row => row.status === 200)!.data;
  assert.deepEqual([first.receipt.netInvoiceMinor, first.receipt.feeInvoiceMinor, first.invoice.depositPaidMinor,
    first.invoice.balancePaidMinor, first.invoice.outstandingMinor], [77000, 1750, 76200, 800, 168500]);

  const last = await request(invoicePath + '/payments', 'POST', {
    base64: Buffer.from('%PDF-1.4\nFictional transfer two\n%%EOF').toString('base64'), reference: 'Fixture USD 0102',
  }, sales);
  assert.equal(last.status, 201);
  const paid = await request('/fulfillment/payments/' + last.data.id + '/review', 'POST', {
    decision: 'confirmed', currency: 'USD', grossMinor: 169500, feeMinor: 1000, rateToInvoice: '1',
    actualCost: { amountMinor: 140000, reference: 'Fictional posted cost' },
  }, finance);
  assert.equal(paid.status, 200);
  assert.deepEqual([paid.data.invoice.paidMinor, paid.data.invoice.outstandingMinor, paid.data.invoice.realizedMarginMinor], [245500, 0, 105500]);
  assert.equal((await request('/fulfillment/payment-profile', 'PUT', {
    expectedVersion: 2, reviewerIds: [finance.id], templates: changed.data.templates,
  })).status, 200);
  assert.equal((await request('/fulfillment/payments', 'GET', undefined, sales)).status, 403);
  assert.equal((await request(invoicePath, 'GET', undefined, sales)).data.actualCostMinor, undefined);
  assert.equal((await request(invoicePath + '/payments', 'GET', undefined, sales)).data.total, 2);
});

test('template credit modes round once on integer hundredths and preserve balanced totals', async () => {
  const { splitInvoiceAmount, settlePayment } = await import('../src/services/fulfillment-money');
  assert.deepEqual(splitInvoiceAmount(100001, 11501, { depositBps: 3000, sampleCreditMode: 'before_split' }),
    { payableMinor: 88500, depositDueMinor: 26550, balanceDueMinor: 61950 });
  assert.deepEqual(splitInvoiceAmount(100001, 11501, { depositBps: 3000, sampleCreditMode: 'balance_only' }),
    { payableMinor: 88500, depositDueMinor: 30000, balanceDueMinor: 58500 });
  assert.throws(() => splitInvoiceAmount(100, 20, { depositBps: 10000, sampleCreditMode: 'balance_only' }), /超/);
  assert.throws(() => settlePayment(100, 20, '0.99', true), /同币种/);
});
