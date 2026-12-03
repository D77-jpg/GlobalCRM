import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import { after, before, test } from 'node:test';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.AI_PROVIDER = 'mock';
process.env.MAIL_TRANSPORT = 'mock';
process.env.JWT_SECRET ||= ['wb', 'quote', 'fixture', 'jwt', 'secret', '0'.repeat(32)].join('-');
process.env.ADMIN_PASSWORD ||= 'wb-quote-fixture-admin-password';
process.env.API_RATE_LIMIT_MAX = '100000';

let memory: MongoMemoryReplSet;
let server: Server;
let base = '';
let projectId = '';
let customerId = '';
let adminJar: Record<string, string> = {};
let salesJar: Record<string, string> = {};

function mergeCookies(response: Response, previous: Record<string, string> = {}): Record<string, string> {
  const jar = { ...previous };
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const raw = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : (response.headers.get('set-cookie') ? [response.headers.get('set-cookie')!] : []);
  for (const cookie of raw) {
    const pair = cookie.split(';', 1)[0];
    const index = pair.indexOf('=');
    if (index > 0) jar[pair.slice(0, index)] = pair.slice(index + 1);
  }
  return jar;
}

async function reqAs(jarRef: 'admin' | 'sales', method: string, path: string, body?: unknown, selectedProject = projectId) {
  const jar = jarRef === 'admin' ? adminJar : salesJar;
  const headers: Record<string, string> = {
    cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '),
    'x-project-id': selectedProject,
  };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (method !== 'GET' && jar.cdlm_csrf) headers['x-csrf-token'] = jar.cdlm_csrf;
  const response = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const updated = mergeCookies(response, jar);
  if (jarRef === 'admin') adminJar = updated;
  else salesJar = updated;
  return response;
}

before(async () => {
  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(memory.getUri('wb_quotations_rfq_fixture'));
  const { createApp } = await import('../src/app');
  const models = await import('../src/models');
  const org = await models.Organization.create({
    name: 'WB Quote Org', slug: 'wb-quote-org', plan: 'starter',
    limits: { users: 10, projects: 5, monthlyEmails: 10000, monthlyAiTokens: 2_000_000, storageBytes: 5 * 1024 ** 3 },
    subscriptionStatus: 'active',
  });
  const project = await models.Project.create({
    organizationId: org._id, name: 'WB Quote Project', slug: 'wb-quote-project', code: 'WBQ',
    companyName: 'WB Quote Trading', mailProfileKey: 'default',
  });
  projectId = String(project._id);
  const [adminUser, salesUser] = await Promise.all([
    models.User.create({
      username: 'wbq-admin', passwordHash: await models.hashPassword('WBQ-Admin-Str0ng!'), displayName: 'WBQ Admin',
      role: 'admin', organizationId: org._id, projectIds: [project._id], defaultProjectId: project._id,
    }),
    models.User.create({
      username: 'wbq-sales', passwordHash: await models.hashPassword('WBQ-Sales-Str0ng!'), displayName: 'WBQ Sales',
      role: 'user', organizationId: org._id, projectIds: [project._id], defaultProjectId: project._id,
    }),
  ]);
  const customer = await models.Customer.create({
    projectId: project._id, organizationId: org._id, name: 'Astrid Mazry', company: 'A.S. Avenue LLC',
    country: 'United States', email: 'astrid@example.test', ownerId: salesUser._id,
  });
  customerId = String(customer._id);
  await Promise.all([models.Product.init(), models.Quotation.init(), models.CustomerRfq.init()]);

  server = createServer(createApp());
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Server did not bind');
  base = `http://127.0.0.1:${address.port}/api`;

  const loginAdmin = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'wbq-admin', password: 'WBQ-Admin-Str0ng!' }),
  });
  assert.equal(loginAdmin.status, 200);
  adminJar = mergeCookies(loginAdmin);

  const loginSales = await fetch(`${base}/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'wbq-sales', password: 'WBQ-Sales-Str0ng!' }),
  });
  assert.equal(loginSales.status, 200);
  salesJar = mergeCookies(loginSales);
  void adminUser;
});

after(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  await memory?.stop();
});

test('standard quotation with Incoterms, freight, margin check, historical ref, approval workflow & PDF', async () => {
  // 1. Create product with internal unitCost & targetMarginPct
  const pRes = await reqAs('admin', 'POST', '/products', {
    sku: 'KNT-25108',
    name: 'Cable Knit Cardigan',
    category: 'Knitwear',
    moq: '50 pcs',
    leadTime: '20-25 days',
    unitCost: 26,
    unitCostCurrency: 'USD',
    targetMarginPct: 20,
    floorPrice: 34,
    floorPriceCurrency: 'USD',
    priceTiers: [
      { minQuantity: 50, maxQuantity: 99, unitPrice: 38, currency: 'USD' },
      { minQuantity: 100, unitPrice: 35, currency: 'USD' },
    ],
  });
  assert.equal(pRes.status, 201);
  const prod = (await pRes.json() as any).data;
  assert.equal(prod.unitCost, 26);
  assert.equal(prod.targetMarginPct, 20);
  const salesProduct = await reqAs('sales', 'GET', `/products/${prod.id}`);
  assert.equal(salesProduct.status, 200);
  const salesData = (await salesProduct.json() as any).data;
  assert.equal(salesData.unitCost, undefined);
  assert.equal(salesData.targetMarginPct, undefined);
  assert.equal(salesData.floorPrice, 34);
  assert.equal(salesData.floorPriceCurrency, 'USD');
  const salesList = (await (await reqAs('sales', 'GET', '/products?search=KNT-25108')).json() as any).data;
  assert.equal(salesList.items[0].unitCost, undefined);
  assert.equal(salesList.items[0].targetMarginPct, undefined);
  assert.equal((await reqAs('admin', 'PUT', `/products/${prod.id}`, { floorPrice: 12 })).status, 422);

  // 2. Real-time quote-check detects low margin (< 20%)
  const priceCheck = {
    customerId,
    currency: 'USD',
    items: [{ name: 'KNT-25108', quantity: 100, unitPrice: 28 }],
  };
  const salesCheck = await reqAs('sales', 'POST', '/agent/quote-checks', priceCheck);
  assert.equal(salesCheck.status, 200);
  const salesCheckBody = JSON.stringify(await salesCheck.json());
  assert.doesNotMatch(salesCheckBody, /unitCost|targetMarginPct|marginPct|预计毛利率/);
  const lowMargin = await reqAs('admin', 'POST', '/agent/quote-checks', priceCheck);
  assert.equal(lowMargin.status, 200);
  const lowData = (await lowMargin.json() as any).data;
  assert.equal(lowData.items[0].margin.belowTarget, true);
  assert.ok(lowData.items[0].margin.marginPct < 20);

  // 3. Create foreign-trade quotation as sales user
  const qRes = await reqAs('sales', 'POST', '/quotations', {
    customerId,
    title: 'Autumn Knitwear FOB Offer',
    currency: 'USD',
    incoterm: 'FOB',
    shippingMethod: 'sea',
    destinationPort: 'Los Angeles (LAX)',
    estimatedFreight: 350,
    items: [{ productId: prod.id, sku: prod.sku, productName: prod.name, quantity: 100, unitPrice: 36, pricingStatus: 'approved' }],
    status: 'draft',
  });
  assert.equal(qRes.status, 201);
  const quote = (await qRes.json() as any).data;
  assert.equal(quote.totalAmount, 3600);
  assert.equal(quote.estimatedFreight, 350);
  assert.equal(quote.grandTotal, 3950);
  assert.equal(quote.incoterm, 'FOB');

  // 4. Summary & product history endpoints work
  const sumRes = await reqAs('sales', 'GET', '/quotations/summary');
  assert.equal(sumRes.status, 200);
  assert.equal((await sumRes.json() as any).data.draft, 1);

  const histRes = await reqAs('sales', 'GET', '/quotations/history-by-product?q=KNT-25108');
  assert.equal(histRes.status, 200);
  const hist = (await histRes.json() as any).data;
  assert.equal(hist.length, 1);
  assert.equal(hist[0].unitPrice, 36);

  // 5. Approval workflow: sales submits, sales cannot approve (403), admin approves (200)
  const subRes = await reqAs('sales', 'POST', `/quotations/${quote.id}/submit-approval`, { note: 'Please review freight' });
  assert.equal(subRes.status, 200);
  assert.equal((await subRes.json() as any).data.approvalStatus, 'pending_approval');

  const selfApprove = await reqAs('sales', 'POST', `/quotations/${quote.id}/review-approval`, { decision: 'approved' });
  assert.equal(selfApprove.status, 403);

  const adminApprove = await reqAs('admin', 'POST', `/quotations/${quote.id}/review-approval`, { decision: 'approved', note: 'Approved' });
  assert.equal(adminApprove.status, 200);
  assert.equal((await adminApprove.json() as any).data.approvalStatus, 'approved');

  // 6. PDF download returns valid PDF bytes
  const pdfRes = await reqAs('sales', 'GET', `/quotations/${quote.id}/pdf`);
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
  assert.equal(pdfBuf.subarray(0, 5).toString('utf8'), '%PDF-');
});

test('P0-4 sales receive project-wide domain warnings without another owner customer data', async () => {
  const { Customer, User } = await import('../src/models');
  const admin = await User.findOne({ username: 'wbq-admin' });
  assert.ok(admin);
  const other = await Customer.create({ projectId, ownerId: admin.id, name: 'Fictional private decision maker',
    company: 'Fictional private company label', email: 'private-contact@p04-domain.example.test', website: 'https://p04-domain.example.test/' });
  const preflight = await reqAs('sales', 'GET', '/customers/duplicates?website=https%3A%2F%2Fwww.p04-domain.example.test%2Fbuy');
  assert.equal(preflight.status, 200);
  const preflightBody = await preflight.json() as any;
  assert.deepEqual(preflightBody.data.soft, [{ id: '', name: '', company: null, email: null, matched: 'website', reason: '该客户或公司已由同事跟进' }]);
  const create = await reqAs('sales', 'POST', '/customers', { name: 'Fictional alternate buyer', email: other.email });
  assert.equal(create.status, 409);
  const importResult = await reqAs('sales', 'POST', '/customers/import', {
    customers: [
      { name: 'Fictional new buyer', email: 'new-contact@p04-domain.example.test' },
      { name: 'Fictional duplicate by email', email: other.email },
    ], onDuplicate: 'update', dryRun: true,
  });
  assert.equal(importResult.status, 200);
  const report = await importResult.json() as any;
  assert.ok(report.data.warnings.some((warning: { reason: string }) => warning.reason === '该客户或公司已由同事跟进'));
  assert.ok(report.data.failures.some((failure: { reason: string }) => failure.reason.includes('已由同事跟进')));
  for (const data of [preflightBody, await create.json(), report]) {
    const serialized = JSON.stringify(data);
    assert.ok(!serialized.includes(other.id));
    assert.ok(!serialized.includes(other.name));
    assert.ok(!serialized.includes(other.company!));
  }
  assert.equal((await reqAs('sales', 'GET', '/customers/export')).status, 403);
  assert.equal((await reqAs('sales', 'POST', '/customers/bulk/delete', { ids: [customerId] })).status, 403);
});

test('custom RFQ evaluates craft & US anti-dumping risks, exports xlsx, and converts to quotation', async () => {
  const createRes = await reqAs('sales', 'POST', '/workbench/rfqs', {
    customerId,
    title: 'US Paper Bag + Velvet Pouch System',
    destination: 'USA New York',
    incoterm: 'FOB Xiamen',
    lines: [
      { product: 'Paper shopping bag', material: 'Kraft', size: '25x30x10 cm', qty: '300/500/1000', logo: 'Gold foil', color: 'PMS 186C', approvedUnitPrice: 1.45, approvedCurrency: 'USD', pricingStatus: 'approved' },
      { product: 'Velvet pouch', material: 'Velvet', size: '6x8 cm', qty: '300/500', logo: 'Fine foil', color: 'Black', pricingStatus: 'pending' },
    ],
  });
  assert.equal(createRes.status, 201);
  const rfq = (await createRes.json() as any).data;
  assert.deepEqual(rfq.evaluation.breaks, [300, 500, 1000]);
  assert.ok(rfq.evaluation.issues.some((i: string) => i.includes('反倾销')));
  assert.ok(rfq.evaluation.issues.some((i: string) => i.includes('小尺寸')));

  // Export costing xlsx
  const xlsxRes = await reqAs('sales', 'GET', `/workbench/rfqs/${rfq.id}/costing-xlsx`);
  assert.equal(xlsxRes.status, 200);
  const xlsxBuf = Buffer.from(await xlsxRes.arrayBuffer());
  // ZIP/XLSX magic header PK\x03\x04
  assert.equal(xlsxBuf[0], 0x50);
  assert.equal(xlsxBuf[1], 0x4b);

  // Convert RFQ to formal quotation keeping pending line status
  const convRes = await reqAs('sales', 'POST', `/workbench/rfqs/${rfq.id}/convert-quotation`, {});
  assert.equal(convRes.status, 201);
  const conv = (await convRes.json() as any).data;
  assert.equal(conv.rfq.status, 'quoted');
  assert.equal(conv.quotation.items.length, 2);
  assert.equal(conv.quotation.items[0].pricingStatus, 'approved');
  assert.equal(conv.quotation.items[1].pricingStatus, 'pending');
});

test('project rates lock quote and margin across rotation, preserve original money and count unconverted history', async () => {
  const endpoint = '/quotations/exchange-rates';
  const validUntil = new Date(Date.now() + 3_600_000).toISOString();
  const rate = { expectedVersion: null, validUntil, rates: { CNY: 0.14, EUR: 1.08, JPY: 0.0064 } };
  assert.equal((await reqAs('sales', 'PUT', endpoint, rate)).status, 403);
  const first = await reqAs('admin', 'PUT', endpoint, rate);
  assert.equal(first.status, 200);
  const { data: original } = await first.json() as any;
  assert.equal((await reqAs('admin', 'PUT', endpoint, rate)).status, 409);
  assert.equal((await reqAs('admin', 'PUT', endpoint, { ...rate, rates: { USD: 2 } })).status, 422);

  const product = await reqAs('admin', 'POST', '/products', {
    sku: 'FX-MARGIN-SKU', name: 'FX Margin Product', unitCost: 15, unitCostCurrency: 'CNY', targetMarginPct: 40,
    priceTiers: [{ minQuantity: 1, unitPrice: 5, currency: 'USD' }],
  });
  assert.equal(product.status, 201);
  const quoteInput = {
    customerId, title: 'Locked CNY Quote', status: 'accepted', currency: 'CNY',
    items: [{ sku: 'FX-MARGIN-SKU', productName: 'FX Margin Product', quantity: 10, unitPrice: 50 }],
    estimatedFreight: 25, expectedExchangeRateVersion: original.version,
  };
  const before = (await (await reqAs('admin', 'GET', '/quotations/summary')).json() as any).data;
  const created = await reqAs('sales', 'POST', '/quotations', quoteInput);
  assert.equal(created.status, 201);
  const { data: quote } = await created.json() as any;
  assert.equal(quote.currency, 'CNY');
  assert.equal(quote.grandTotal, 525);
  assert.equal(quote.exchangeRate.rates.CNY, 0.14);

  const rotated = await reqAs('admin', 'PUT', endpoint, { ...rate, expectedVersion: original.version, rates: { CNY: 0.12 } });
  assert.equal(rotated.status, 200);
  assert.equal((await reqAs('sales', 'POST', '/quotations', quoteInput)).status, 409);
  const quotePath = `/customers/${customerId}/quotations/${quote.id}`;
  const freight = await reqAs('sales', 'PUT', quotePath, { estimatedFreight: 50 });
  assert.equal(freight.status, 200);
  const changed = (await freight.json() as any).data;
  assert.equal(changed.grandTotal, 550);
  assert.equal(changed.exchangeRate.version, original.version);
  assert.equal((await reqAs('sales', 'PUT', quotePath, { currency: 'USD' })).status, 400);

  const checkInput = { customerId, currency: 'USD', items: [{ name: 'FX-MARGIN-SKU', quantity: 10, unitPrice: 5 }] };
  const freshCheck = (await (await reqAs('admin', 'POST', '/agent/quote-checks', checkInput)).json() as any).data;
  assert.equal(freshCheck.items[0].margin.marginPct, 64);
  const lockedCheck = (await (await reqAs('admin', 'POST', '/agent/quote-checks', { ...checkInput, currency: 'CNY',
    quotationId: quote.id, items: [{ name: 'FX-MARGIN-SKU', quantity: 10, unitPrice: 50 }],
  })).json() as any).data;
  assert.equal(lockedCheck.items[0].margin.marginPct, 70);
  const salesCheck = await reqAs('sales', 'POST', '/agent/quote-checks', checkInput);
  assert.doesNotMatch(await salesCheck.text(), /unitCost|targetMarginPct|marginPct|预计毛利率/);

  const { Quotation } = await import('../src/models');
  const historic = await Quotation.create({
    customerId, projectId, quotationNo: 'LEGACY-JPY', title: 'Historical JPY', currency: 'JPY',
    status: 'accepted', items: [{ productName: 'Legacy', quantity: 1, unitPrice: 10000 }],
  });
  const historicalEdit = await reqAs('sales', 'PUT', `/customers/${customerId}/quotations/${historic.id}`, { notes: 'Reviewed' });
  assert.equal(historicalEdit.status, 200);
  const hist = (await historicalEdit.json() as any).data;
  assert.equal(hist.totalAmount, 10000);
  assert.equal(hist.currency, 'JPY');
  assert.equal(hist.exchangeRate, undefined);
  const after = (await (await reqAs('admin', 'GET', '/quotations/summary')).json() as any).data;
  assert.equal(after.acceptedAmount, before.acceptedAmount + 77);
  assert.equal(after.unconvertedCount, before.unconvertedCount + 1);
});

test('product loading uses scoped carton data and project industry packs apply independently', async () => {
  const { Project } = await import('../src/models/Project');
  const { buildMailCustomerPlan, classifyMail } = await import('../src/services/mail-customer-import.service');
  const { MailMessage } = await import('../src/models/MailMessage');
  const { runWithTenant } = await import('../src/models/tenant-context');
  const home = await Project.findById(projectId).lean();
  assert(home?.organizationId);
  const [fitness, decor] = await Promise.all([
    Project.create({ organizationId: home.organizationId, slug: 'fixture-fitness', code: 'FIT',
      name: 'Fictional fitness project', companyName: 'Fictional fitness', mailProfileKey: 'default' }),
    Project.create({ organizationId: home.organizationId, slug: 'fixture-decor', code: 'DEC',
      name: 'Fictional decor project', companyName: 'Fictional decor', mailProfileKey: 'default' }),
  ]);
  const projects = [projectId, fitness.id, decor.id];
  const route = '/workbench/trade-pack';
  const legacy = await reqAs('admin', 'GET', route);
  assert.equal(legacy.status, 200);
  const { pack, presets } = (await legacy.json() as any).data;
  assert.equal(pack.version, 0);
  assert.deepEqual(Object.keys(presets).sort(), ['fitness', 'homeDecor', 'packaging']);
  const definitions = [
    { ...presets.packaging, ownDomains: ['packaging.example.invalid'] },
    { ...presets.fitness, ownDomains: ['fitness.example.invalid'] },
    { ...presets.homeDecor, ownDomains: ['decor.example.invalid'] },
  ];
  for (const [index, project] of projects.entries()) {
    const body = { expectedVersion: 0, ...definitions[index] };
    const saved = await reqAs('admin', 'PUT', route, body, project);
    assert.equal(saved.status, 200);
    const expected = { ...definitions[index], version: 1 };
    assert.deepEqual((await saved.json() as any).data, expected);
    assert.equal((await reqAs('admin', 'PUT', route, body, project)).status, 409);
    const fetched = (await (await reqAs('admin', 'GET', route, undefined, project)).json() as any).data;
    assert.deepEqual(fetched.pack, expected);
    assert.deepEqual((await Project.findById(project).select('tradePack').lean())?.tradePack, expected);
  }
  assert.equal((await reqAs('sales', 'PUT', route, { expectedVersion: 1, ...definitions[0] })).status, 403);
  const form = '/workbench/rfqs/evaluate';
  const lines = [{ product: 'Fictional fitness rack', material: 'steel', size: '20', qty: '40' }];
  const results = await Promise.all(projects.map(project => reqAs('admin', 'POST', form, { lines }, project)));
  assert(results.every(result => result.status === 200));
  const evaluations = await Promise.all(results.map(response => response.json() as Promise<any>));
  assert(!evaluations[0].data.ready && evaluations[0].data.coreMissing.includes('Logo 工艺'));
  assert(evaluations[1].data.ready && evaluations[1].data.issues.length === 0);
  assert(!evaluations[2].data.ready && evaluations[2].data.coreMissing.includes('包装'));
  assert.equal(classifyMail({ from: 'staff@sub.packaging.example.invalid' }, definitions[0].ownDomains), 'system');

  const org = home.organizationId;
  const from = 'staff@fitness.example.invalid';
  await runWithTenant({ organizationId: org }, () => MailMessage.create(projects.slice(0, 2).map((project, index) => ({
    projectId: project, customerId: null, from, dedupKey: 'trade-pack-self-' + index, threadId: 'fixture-fitness-' + index,
    subject: 'Fictional order inquiry', sentAt: new Date(),
  }))));
  const [packingPlan, fitnessPlan] = await runWithTenant({ organizationId: org }, () =>
    Promise.all(projects.slice(0, 2).map(project => buildMailCustomerPlan(project))));
  assert.equal(packingPlan.items.find(row => row.email === from)?.action, 'create');
  assert.equal(fitnessPlan.items.find(row => row.email === from)?.action, 'skip-system');

  const { Customer, CustomsCompany, CustomsShipment, CustomsSource } = await import('../src/models');
  const { getCustomerCustomsEvidence } = await import('../src/services/customs.service');
  const materials = await runWithTenant({ organizationId: org }, () => Promise.all(
    [home._id, fitness._id, decor._id].map(async project => {
      const source = await CustomsSource.create({ projectId: project, name: 'Fictional trade extract', provider: 'p2-fixture' });
      const company = await CustomsCompany.create({
        projectId: project, canonicalName: 'Fictional importer', normalizedName: 'fictional importer', country: 'US',
      });
      const linked = await Customer.create({ projectId: project, name: 'Fictional trade buyer', customsCompanyId: company._id });
      await CustomsShipment.create({
        projectId: project, sourceId: source._id, sourceRecordId: 'fixture-250',
        importerCompanyId: company._id, importerNameRaw: company.canonicalName, importerCountry: 'US',
        productDescription: 'Cotton wrap, steel stand and ceramic accessories',
        shipmentDate: new Date(), fingerprint: 'fixture-250',
      });
      return (await getCustomerCustomsEvidence(project, linked.id))?.signals.importedMaterials;
    }),
  ));
  assert.deepEqual(materials, [['Textile packaging'], ['Fitness equipment'], ['Home decor']]);

  const carton = { lengthCm: 50, widthCm: 40, heightCm: 30, pcsPerCarton: 100, grossKg: 12, netKg: 10 };
  const product = { sku: 'FIXTURE-CTN', name: 'Fictional carton item', status: 'active',
    hsCode: '0123456789', taxRebateRate: 0, carton };
  assert.equal((await reqAs('admin', 'POST', '/products', { ...product, carton: { ...carton, grossKg: 9 } })).status, 422);
  const created = await reqAs('admin', 'POST', '/products', product);
  assert.equal(created.status, 201);
  const item = (await created.json() as any).data;
  assert.equal(item.hsCode, '0123456789');
  assert.equal(item.taxRebateRate, 0);
  const loading = '/products/' + item.id + '/loading-estimate?quantity=250';
  const estimate = await reqAs('sales', 'GET', loading);
  assert.equal(estimate.status, 200);
  const values = (await estimate.json() as any).data;
  assert.deepEqual([values.cartons, values.partialCartonPieces, values.cbm, values.grossKg, values.netKg], [3, 50, 0.18, 31, 25]);
  assert.equal(values.containers.find((row: any) => row.code === '20GP').remainingCartons, 463);
  assert.equal((await reqAs('admin', 'GET', loading, undefined, fitness.id)).status, 404);
  assert.equal((await reqAs('admin', 'PUT', '/products/' + item.id, { notes: 'Legacy-compatible edit' })).status, 200);
  assert.deepEqual((await (await reqAs('admin', 'GET', loading)).json() as any).data, values);
});
