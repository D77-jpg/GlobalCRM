import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { after, before, test } from 'node:test';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.AI_PROVIDER = 'mock';
process.env.MAIL_TRANSPORT = 'mock';
process.env.JWT_SECRET = 'isolated-p33-fictional-test-key-never-used-elsewhere';
process.env.ADMIN_PASSWORD = 'isolated-p33-fictional-admin-password';

let memory: MongoMemoryReplSet;
let app: Server;
let origin: string;
let organizationId: string;
let projectId: string;
let ownerId: string;
let customerId: string;
let dealId: string;
let ownerHeaders: Record<string, string>;
let colleagueHeaders: Record<string, string>;
let foreignHeaders: Record<string, string>;
let models: typeof import('../src/models');

before(async () => {
  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: process.env.MONGOMS_VERSION ?? '7.0.14' } });
  await mongoose.connect(memory.getUri('p33_inbound_fixture'));
  models = await import('../src/models');
  const { inboundSpecificationMigration } = await import('../src/migrations/031-inbound-specification');
  await inboundSpecificationMigration.up(mongoose.connection);
  await models.CustomerRfq.init();
  const org = await models.Organization.create({ name: 'Synthetic P33', slug: 'p33-fixture-org' });
  const foreignOrg = await models.Organization.create({ name: 'Synthetic P33 Foreign', slug: 'p33-fixture-foreign' });
  const project = await models.Project.create({ organizationId: org._id, name: 'P33', code: 'P33', slug: 'p33-fixture', companyName: 'Fixture', mailProfileKey: 'default' });
  const foreignProject = await models.Project.create({ organizationId: foreignOrg._id, name: 'P33F', code: 'P33F', slug: 'p33-foreign', companyName: 'Fixture', mailProfileKey: 'default' });
  organizationId = org.id;
  projectId = project.id;
  const password = 'p33-fixture-local-login-only';
  const passwordHash = await models.hashPassword(password);
  const makeUser = (username: string, orgId: Types.ObjectId, id: Types.ObjectId) => models.User.create({
    username, passwordHash, role: 'user', organizationId: orgId, projectIds: [id],
  });
  const owner = await makeUser('p33-owner', org._id, project._id);
  await makeUser('p33-colleague', org._id, project._id);
  await makeUser('p33-foreign', foreignOrg._id, foreignProject._id);
  ownerId = owner.id;
  const customer = await models.Customer.create({ organizationId: org._id, projectId: project._id, name: 'Synthetic buyer',
    ownerId: owner._id, email: 'p33-buyer@example.test' });
  customerId = customer.id;
  const deal = await models.Deal.create({ organizationId: org._id, projectId: project._id, accountId: customer._id,
    title: 'Synthetic purchase', source: 'inquiry', sourceKey: 'p33-fixture', stage: 'inquiry' });
  dealId = deal.id;
  const { createApp } = await import('../src/app');
  app = createServer(createApp()).listen(0, '127.0.0.1');
  await once(app, 'listening');
  origin = `http://127.0.0.1:${(app.address() as import('node:net').AddressInfo).port}/api`;
  async function login(username: string, project: string) {
    const response = await fetch(`${origin}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
    assert.equal(response.status, 200);
    const cookies = response.headers.getSetCookie().map(value => value.split(';')[0]);
    return { 'content-type': 'application/json', cookie: cookies.join('; '), 'x-project-id': project,
      'x-csrf-token': cookies.find(value => value.startsWith('cdlm_csrf='))!.slice('cdlm_csrf='.length) };
  }
  ownerHeaders = await login('p33-owner', projectId);
  colleagueHeaders = await login('p33-colleague', projectId);
  foreignHeaders = await login('p33-foreign', foreignProject.id);
});

after(async () => {
  if (app) {
    app.closeAllConnections();
    await new Promise<void>(resolve => app.close(() => resolve()));
  }
  await mongoose.disconnect();
  await memory?.stop();
});

async function request(method: string, route: string, expected: number, body?: unknown, headers = ownerHeaders) {
  const response = await fetch(origin + route, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const result = await response.json() as { data: any; error?: { code: string } };
  assert.equal(response.status, expected, result.error?.code);
  return result.data;
}

const brands = [
  'Product: Arcadia Drawstring Pouch\nMaterial: Velvet\nSize: 120 x 160 mm\nQuantity: 500 pcs\nLogo: Gold foil\nColor: Black\nPrinting: No print\nClosure: Drawstring\nInsert: Cotton pad\nPackaging: Kraft carton',
  'Producto: Boreal Folding Box\nMaterial: Kraft\nMedidas: 200 x 130 x 40 mm\nCantidad: 1,500 piezas\nLogotipo: Emboss\nColor: Brown\nImpresión: Black\nCierre: Magnetic\nInserto: Cardboard\nEmbalaje: Carton',
  '产品：Cirrus Steel Pullup Bar\n材质：碳钢\n尺寸：900 x 140 mm\n数量：800 件\n标识：贴标\n颜色：哑黑\n印刷：白色丝印\n开合：螺栓式\n内托：纸托\n包装：独立纸箱',
];

test('three-brand source offsets, conflicting specifications, numeric units and missing products stay grounded', async () => {
  const { attachExactSpecEvidence, extractInboundSpecs, inboundSpecsToRfq } = await import('../src/services/inbox-specifications');
  const expected = [
    ['Arcadia Drawstring Pouch', 'Velvet', '120 x 160 mm', '500', 'Gold foil', 'Black', 'No print', 'Drawstring', 'Cotton pad', 'Kraft carton'],
    ['Boreal Folding Box', 'Kraft', '200 x 130 x 40 mm', '1500', 'Emboss', 'Brown', 'Black', 'Magnetic', 'Cardboard', 'Carton'],
    ['Cirrus Steel Pullup Bar', '碳钢', '900 x 140 mm', '800', '贴标', '哑黑', '白色丝印', '螺栓式', '纸托', '独立纸箱'],
  ];
  const fields = ['product', 'material', 'size', 'qty', 'logo', 'color', 'print', 'closure', 'insert', 'packaging'] as const;
  let manual = 0;
  for (const [index, text] of brands.entries()) {
    const evidence = { id: String(index), title: 'Synthetic inquiry', text };
    const [line] = extractInboundSpecs([evidence]);
    assert.equal(Object.keys(line.fields).length, 10);
    const [rfq] = inboundSpecsToRfq([line]);
    assert.equal(rfq.pricingStatus, 'pending');
    manual += fields.filter((field, column) => rfq[field] !== expected[index][column]).length;
    for (const field of Object.values(line.fields)) {
      const span = field.evidence[0];
      assert.equal(text.slice(span.start, span.end), span.quote);
      assert.equal(field.value, span.quote);
    }
  }
  assert.ok(manual / 30 < 0.15);
  const lines = extractInboundSpecs([{ id: 'm', title: 'Synthetic mail', text: 'Product: Arcadia Drawstring Pouch\nQuantity: 500 pcs' },
    { id: 'p', title: 'Synthetic drawing', page: 2, text: 'Quantity: 1000 pcs', reviewRequired: true }]);
  assert.deepEqual(lines[0].conflicts, ['qty']);
  assert.equal(inboundSpecsToRfq(lines)[0].qty, '');
  assert.deepEqual(inboundSpecsToRfq(extractInboundSpecs([{ id: 'a', title: 'Attachment', text: 'Size: 200 mm' }])), []);
  const prose = { id: 'free-text', title: 'Synthetic request', text: 'We need 150 pcs of Arcadia Drawstring Pouch in velvet.' };
  const [grounded] = attachExactSpecEvidence([prose], [{ sourceId: prose.id, fields: [
    { field: 'product', value: 'Arcadia Drawstring Pouch', quote: prose.text },
    { field: 'qty', value: '50 pcs', quote: prose.text },
    { field: 'material', value: 'velvet', quote: prose.text },
    { field: 'color', value: 'black', quote: 'in black' },
  ] }]);
  assert.equal(grounded.fields.material?.value, 'velvet');
  assert.equal(grounded.fields.qty, undefined);
  assert.equal(grounded.fields.color, undefined);
  console.log(JSON.stringify({ evaluation: 'fixed-three-brand-labeled-specifications', expected: 30, manual, ratio: manual / 30 }));
});

test('prose and inline clauses preserve business units, conflicts and product boundaries', async () => {
  const { extractInboundSpecs, inboundSpecsToRfq, attachExactSpecEvidence, mergeInboundSpecs } = await import('../src/services/inbox-specifications');
  const text = 'We would like to order 2,740 pieces of Rook envelope.\nMaterial is woven flax; color is burgundy; size: 80 x 90 mm\nProduct: TBD\nColor: mustard';
  const source = { id: 'note', title: 'Synthetic procurement request', text };
  const fields = extractInboundSpecs([source]);
  assert.deepEqual(inboundSpecsToRfq(fields), [{ product: 'Rook envelope', qty: '2740', material: 'woven flax',
    color: 'burgundy', size: '80 x 90 mm', pricingStatus: 'pending' }]);
  for (const value of Object.values(fields[0].fields)) for (const span of value.evidence) {
    assert.equal(text.slice(span.start, span.end), span.quote);
  }
  const terms = 'Rook envelope: label 2,740 pieces; packing 32 cartons.';
  const lines = attachExactSpecEvidence([{ ...source, text: terms }], [{ sourceId: 'note', fields: [
    { field: 'product', value: 'Rook envelope', quote: terms },
    { field: 'qty', value: '740 pieces', quote: terms },
    { field: 'qty', value: '32', quote: terms },
  ] }]);
  assert.equal(lines[0].fields.qty, undefined);
  const alternate = extractInboundSpecs([{ ...source, text: 'Item: Rook envelope; Qty: 2740 pcs' }]);
  assert.equal(inboundSpecsToRfq(mergeInboundSpecs(fields, alternate))[0].qty, '2740');
  for (const sentence of ['Do not order 95 pcs of Zeta.', 'We need 8 pcs of Zeta or 15 pcs of Kappa.',
    "We don't need 40 pieces of Lind.", 'Please quote 26 pcs of the previous model.',
    'We need 4 pcs of Series A.9', 'We need 24 boxes of Zeta.']) {
    assert.deepEqual(inboundSpecsToRfq(extractInboundSpecs([{...source, text:sentence}])), []);
  }
  for (const [sentence, product] of [['Please quote 40 pieces of an ivory tablet.', 'ivory tablet'],
    ['Solicitamos 12 piezas de los paneles acústicos.', 'paneles acústicos'], ['We need 61 pcs of The North.', 'The North']]) {
    const fields = extractInboundSpecs([{ ...source, text: sentence }])[0].fields;
    assert.equal(fields.product?.value, product);
    const span = fields.product!.evidence[0];
    assert.equal(sentence.slice(span.start, span.end), product);
  }
  const twoProducts = 'Item: Alpha\nQuantity: 9 pcs\nItem: Beta\nColor: ochre';
  const [first] = attachExactSpecEvidence([{...source, text:twoProducts}], [{ sourceId:source.id, fields:[
    {field:'product', value:'Alpha', quote:'Item: Alpha'}, {field:'color',value:'ochre',quote:'Color: ochre'},
  ] }]);
  assert.equal(first.fields.color, undefined);
});

test('piece evidence excludes partial numbers, pack sizes and durations even with a Korean counting suffix', async () => {
  const { attachExactSpecEvidence, inboundSpecsToRfq } = await import('../src/services/inbox-specifications');
  for (const [expression, value, expected] of [['921개를', '921개', '921'], ['921개월', '921개', ''],
    ['921개입', '921', ''], ['1,921개', '921개', ''], ['9.21개', '21개', '']]) {
    const text = 'Orbit ' + expression;
    const rows = attachExactSpecEvidence([{ id: 'mail', title: 'Synthetic', text }], [{ sourceId: 'mail', fields: [
      { field: 'product', value: 'Orbit', quote: text }, { field: 'qty', value, quote: text },
    ] }]);
    assert.equal(inboundSpecsToRfq(rows)[0].qty, expected, expression);
  }
});

test('explicit piece units normalize consistently across languages without converting packs or measures', async () => {
  const { extractInboundSpecs, attachExactSpecEvidence, inboundSpecsToRfq, mergeInboundSpecs } = await import('../src/services/inbox-specifications');
  for (const unit of ['units','unidad','unidades','unidade','pièces','pezzi','Stück','Stuecke','個','个']) {
    const text=`Product: Synthetic component\nQuantity: 713 ${unit}`;
    const source={id:'unit-fixture',title:'Synthetic buyer request',text};
    const base=extractInboundSpecs([source]);
    const model=attachExactSpecEvidence([source],[{sourceId:source.id,fields:[{field:'product',value:'Synthetic component',quote:'Product: Synthetic component'},
      {field:'qty',value:`713 ${unit}`,quote:`Quantity: 713 ${unit}`}]}]);
    assert.equal(inboundSpecsToRfq(mergeInboundSpecs(base,model))[0].qty,'713',unit);
    const bare=attachExactSpecEvidence([source],[{sourceId:source.id,fields:[{field:'product',value:'Synthetic component',quote:'Product: Synthetic component'},
      {field:'qty',value:'713',quote:`Quantity: 713 ${unit}`}]}]);
    assert.equal(inboundSpecsToRfq(bare)[0].qty,'713',`bare exact number before ${unit}`);
  }
  for(const expression of ['713 cartons','713 sets','713 kg','713 weeks','7.13 unidades','713 unidades por caja','713 unités de poids']) {
    const lines=extractInboundSpecs([{id:'negative',title:'Synthetic buyer request',text:`Product: Synthetic component\nQuantity: ${expression}`}]);
    assert.equal(inboundSpecsToRfq(lines)[0].qty,'',expression);
  }
});

test('quoted labels end at the product name while later model evidence stays linked to the right item', async () => {
  const { extractInboundSpecs, attachExactSpecEvidence, mergeInboundSpecs, inboundSpecsToRfq } = await import('../src/services/inbox-specifications');
  const text = '产品是「山。影」。想要72件。\n品名：白瓷碗。随后再谈报价。\n颜色：雾灰。需要寄样！';
  const source = { id: 'letter', title: 'Synthetic order', text };
  const base = extractInboundSpecs([source]);
  const model = attachExactSpecEvidence([source], [{ sourceId: source.id, fields: [
    { field: 'product', value: '山。影', quote: '产品是「山。影」' },
    { field: 'qty', value: '72件', quote: '想要72件。' },
    { field: 'color', value: '雾灰', quote: '颜色：雾灰。' },
  ] }]);
  const lines = mergeInboundSpecs(base, model);
  assert.deepEqual(inboundSpecsToRfq(lines), [
    { product: '山。影', qty: '72', pricingStatus: 'pending' },
    { product: '白瓷碗', color: '雾灰', qty: '', pricingStatus: 'pending' },
  ]);
  for (const line of lines) for (const field of Object.values(line.fields)) {
    for (const span of field.evidence) assert.equal(text.slice(span.start, span.end), field.value);
  }
});

test('model request reads the body beyond the old cutoff and accepts evidence from the supplied context only', async () => {
  const { modelSpecificationSuggestions } = await import('../src/services/inbox-specification-preview.service');
  const { MockAgentProvider } = await import('../src/services/agent/mock-provider');
  const provider = new MockAgentProvider();
  const description = 'Please consider the Juniper portfolio in umber.';
  const prefix = 'Synthetic introduction. '.repeat(95);
  const evidence = [{ id: 'mail', title: 'Synthetic source', text: prefix + description },
    { id:'attachment', title:'Synthetic appendix', text:'x'.repeat(24000)+'inaccessible detail' },
    { id:'drawing', title:'Last drawing', text:'Product: Slate tile' }];
  provider.createTurn = async request => {
    assert.equal(request.outputFormat?.type, 'json_schema');
    assert.deepEqual(request.tools, []);
    const input = JSON.parse(String(request.input[0].content));
    const passage = input[0].passages.find((item: {text: string}) => item.text.includes(description)).passage;
    assert(passage >= 0);
    type Passage = { text: string; passage: number };
    const supplied = input.map((source: {passages: Passage[]}) => source.passages.map(item => item.text).join(''));
    assert(!supplied[1].includes('inaccessible detail'));
    assert.equal(supplied[2], evidence[2].text);
    assert(supplied.join('').length <= 24_000);
    const rows = [{ sourceId:'mail', fields:[
      {field:'product',value:'Juniper portfolio',passage}, {field:'color',value:'umber',passage},
      {field:'material',value:'portfolio',passage:999},
    ] }, {sourceId:'attachment',fields:[{field:'product',value:'inaccessible detail',passage:0}]}];
    return {text:JSON.stringify({rows}),output:[],toolCalls:[],usage:{inputTokens:0,outputTokens:0,totalTokens:0}};
  };
  const result = await modelSpecificationSuggestions(evidence, provider);
  assert.equal(result.truncated, true);
  assert.equal(result.lines.length, 1);
  assert.equal(result.lines[0].fields.material,undefined);
  const span = result.lines[0].fields.product!.evidence[0];
  assert.equal(evidence[0].text.slice(span.start,span.end), 'Juniper portfolio');
});

test('automatic mail intake reuses OCR and survives duplicate adoption, failure, permission change and channel alias', async () => {
  const { runWithTenant } = await import('../src/models/tenant-context');
  const { importMail } = await import('../src/services/mail-sync.service');
  const { runInboundSpecificationJob } = await import('../src/services/inbox-specification-job.service');
  const { InboundSpecification } = await import('../src/models/InboundSpecification');
  const ocrPath = process.env.P33_OCR_FIXTURE;
  const bytes = ocrPath ? await readFile(ocrPath) : undefined;
  const original = [
    'From: Fixture <p33-buyer@example.test>', 'To: fixture@example.test', 'Subject: Synthetic order specifications', 'Message-ID: <p33-fixture@example.test>',
    ...(bytes ? ['MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="fixture"', '', '--fixture', 'Content-Type: text/plain; charset=utf-8'] : []),
    '', bytes ? 'Product: Arcadia Drawstring Pouch\nQuantity: 500 pcs' : brands[0],
    ...(bytes ? ['', '--fixture', 'Content-Type: image/png; name="spec.png"', 'Content-Disposition: attachment; filename="spec.png"',
      'Content-Transfer-Encoding: base64', '', bytes.toString('base64').match(/.{1,76}/g)!.join('\r\n'), '--fixture--', ''] : []),
  ].join('\r\n');
  const mail = await runWithTenant({ organizationId }, () => importMail(Buffer.from(original), 'p33-fixture', projectId,
    { mailAccountId: String(new Types.ObjectId()), userId: ownerId, address: 'fixture@example.test' }));
  assert.equal(String(mail.customerId), customerId);
  const route = `/inbox/specifications/mail/${mail.id}`;
  assert.equal((await request('GET', route, 200)).status, 'pending');
  await request('GET', route, 404, undefined, colleagueHeaders);
  await request('GET', route, 404, undefined, foreignHeaders);
  const worker = await Promise.all([runInboundSpecificationJob(), runInboundSpecificationJob()]);
  assert.deepEqual(worker.sort(), [false, true]);
  const result = await request('GET', route, 200);
  assert.equal(result.status, 'ready');
  const preview = result.preview;
  assert.equal(preview.rfqLines[0].qty, '500');
  await request('POST', route, 409, { retryFingerprint: '0'.repeat(64) });
  const retries = await Promise.all(Array.from({length:3}, () => request('POST', route, 202, { retryFingerprint:preview.fingerprint })));
  assert.ok(retries.every(job => job.status === 'pending'));
  assert.deepEqual((await Promise.all([runInboundSpecificationJob(), runInboundSpecificationJob()])).sort(), [false,true]);
  const refreshed = await request('GET', route, 200);
  assert.equal(refreshed.preview.fingerprint, preview.fingerprint);
  if (bytes) {
    assert.ok(preview.lines[0].fields.material.evidence.some((item: { title: string; reviewRequired: boolean }) => item.title === 'spec.png' && item.reviewRequired));
    assert.equal(preview.rfqLines[0].material, 'Velvet');
  }

  const conversation = await models.ChannelConversation.create({ organizationId, projectId, customerId, ownerId,
    channel: 'alibaba', externalContactId: 'p33-alibaba-fixture', contactName: 'Fixture buyer', mode: 'manual_assist', status: 'open' });
  const mirror = await models.ChannelMessage.create({ organizationId, projectId, customerId,
    conversationId: conversation._id, sourceMailId: mail._id, channel: 'alibaba', direction: 'inbound', text: brands[0] });
  assert.equal((await request('GET', `/inbox/specifications/channel/${mirror.id}`, 200)).preview.fingerprint, preview.fingerprint);
  await request('POST', `${route}/adopt`, 404, { fingerprint: preview.fingerprint, dealId: new Types.ObjectId().toString() });

  const save = models.CustomerRfq.prototype.save;
  models.CustomerRfq.prototype.save = async function () { throw new Error('synthetic write failure'); };
  try {
    await request('POST', `${route}/adopt`, 500, { fingerprint: preview.fingerprint, dealId });
  } finally { models.CustomerRfq.prototype.save = save; }
  assert.equal((await InboundSpecification.findOne({ sourceId: mail._id }))?.adoptedAt, undefined);
  assert.equal(await models.CustomerRfq.countDocuments({ customerId }), 0);

  const write = (path: string) => fetch(origin + path + '/adopt', { method: 'POST', headers: ownerHeaders,
    body: JSON.stringify({ fingerprint: preview.fingerprint, dealId }) });
  const writes = await Promise.all(Array.from({ length: 6 }, (_, index) => write(index % 2 ? route : `/inbox/specifications/channel/${mirror.id}`)));
  assert.deepEqual(writes.map(row => row.status).sort(), [200, 200, 200, 200, 200, 201]);
  const stored = await models.CustomerRfq.findOne({ customerId });
  assert.equal(stored?.lines[0].qty, '500');
  assert.equal(stored?.lines[0].pricingStatus, 'pending');
  assert.equal(String(stored?.dealId), dealId);
  assert.equal(await models.CustomerRfq.countDocuments({ customerId }), 1);
  await request('POST', route, 409, { retryFingerprint:preview.fingerprint });
  assert.equal(await models.DevelopmentLetter.countDocuments({ customerId }), 0);
  assert.equal(await models.Quotation.countDocuments({ customerId }), 0);
  await request('GET', route, 404, undefined, colleagueHeaders);
  const converted = await request('POST', `/workbench/rfqs/${stored!.id}/convert-quotation`, 201, {});
  assert.equal(converted.quotation.status, 'draft');
  assert.equal(converted.quotation.items[0].pricingStatus, 'pending');
  const quotes = await request('GET', `/accounts/${customerId}/deals/${dealId}/quotations`, 200);
  assert.ok(quotes.items.some((row: { id: string }) => row.id === converted.quotation.id));
  mail.text += '\nBuyer changed the specifications.';
  await mail.save();
  const stale = await request('POST', route, 202, {});
  assert.equal(stale.status, 'stale');
  assert.equal(stale.rfqId, stored!.id);
  assert.equal(stale.preview, undefined);
  assert.equal(await models.CustomerRfq.countDocuments({ customerId }), 1);
});

test('HTML-only and multipart reply mail use the current visible body, with scoped evidence and stale-result protection', async () => {
  const { MailMessage } = await import('../src/models/MailMessage');
  const { runWithTenant } = await import('../src/models/tenant-context');
  const { runInboundSpecificationJob } = await import('../src/services/inbox-specification-job.service');
  const cases = [
    {product:'Morrow gift pouch',qty:'380',text:'',html:'<html><head><style>.x{content:"Product: Style noise"}</style></head><body><p>Product: Morrow gift pouch</p><p>Quantity: 380 pcs</p><script>Product: Script noise</script></body></html>'},
    {product:'Valley sleeve',qty:'620',text:'Product: Valley sleeve\nQuantity: 620 pcs\nProduct: Previous order\nQuantity: 9000 pcs',html:'<p>Product: Valley sleeve</p><p>Quantity: 620 pcs</p><div class="gmail_quote"><p>Product: Previous order</p><p>Quantity: 9000 pcs</p></div>'},
    {product:'海晏礼盒',qty:'640',text:'',html:'<p>产品：海晏礼盒</p><p>数量：640 件</p><div class="gmail_quote"><p>产品：旧礼盒</p><p>数量：9000 件</p></div>'},
  ];
  for(const [index,item] of cases.entries()) {
    const mail=await runWithTenant({organizationId},()=>MailMessage.create({projectId,customerId,mailboxUserId:ownerId,visibility:'private',dedupKey:'p33-html-'+index,threadId:'p33-html-'+index,messageId:'p33-html-'+index+'@example.test',from:'p33-buyer@example.test',to:['fixture@example.test'],subject:'Fictional HTML-only purchase',text:item.text,html:item.html,sentAt:new Date()}));
    const route=`/inbox/specifications/mail/${mail.id}`;
    await request('GET',route,404,undefined,colleagueHeaders);
    await request('GET',route,404,undefined,foreignHeaders);
    await request('POST',route,202,{});
    await runInboundSpecificationJob();
    const ready=await request('GET',route,200);assert.equal(ready.status,'ready');
    assert.equal(ready.preview.rfqLines.length,1);assert.equal(ready.preview.rfqLines[0].product,item.product);assert.equal(ready.preview.rfqLines[0].qty,item.qty);
    assert.equal(ready.preview.rfqLines[0].pricingStatus,'pending');
    for(const field of Object.values(ready.preview.lines[0].fields) as {evidence:{quote:string}[]}[]) {
      for(const proof of field.evidence)assert(!/Previous order|9000|Style noise|Script noise/.test(proof.quote));
    }
    if(index===0) {
      mail.html=mail.html.replace('380 pcs','450 pcs');await mail.save();
      const stale=await request('GET',route,200);assert.equal(stale.status,'stale','HTML body changes must invalidate the saved preview');
    }
  }
});

test('a new extraction revision retires old previews while keeping adopted RFQ data intact', async () => {
  const {createHash}=await import('node:crypto');
  const {MailMessage}=await import('../src/models/MailMessage');
  const {InboundSpecification}=await import('../src/models/InboundSpecification');
  const {runWithTenant}=await import('../src/models/tenant-context');
  const {runInboundSpecificationJob}=await import('../src/services/inbox-specification-job.service');
  const text='Product: Synthetic revision case\nMaterial: linen\nQuantity: 713 unidades',title='Synthetic revision test';
  const mail=await runWithTenant({organizationId},()=>MailMessage.create({projectId,customerId,mailboxUserId:ownerId,visibility:'private',dedupKey:'spec-revision-test',threadId:'spec-revision-test',from:'synthetic@example.test',to:['fixture@example.test'],subject:title,text,html:'',sentAt:new Date()}));
  const route=`/inbox/specifications/mail/${mail.id}`;
  await request('POST',route,202,{});await runInboundSpecificationJob();const ready=await request('GET',route,200);
  const legacy=createHash('sha256').update(JSON.stringify([title,customerId,text,[],false])).digest('hex');
  assert.notEqual(ready.preview.sourceFingerprint,legacy);assert.equal(ready.preview.rfqLines[0].qty,'713');
  const retire=()=>runWithTenant({organizationId},()=>InboundSpecification.updateOne({projectId,sourceId:mail._id},{$set:{'preview.sourceFingerprint':legacy}}));
  await retire();assert.equal((await request('GET',route,200)).status,'stale');
  assert.equal((await request('POST',route,202,{})).status,'pending');await runInboundSpecificationJob();
  const fresh=await request('GET',route,200);assert.equal(fresh.status,'ready');
  const adopted=await request('POST',route+'/adopt',201,{fingerprint:fresh.preview.fingerprint,dealId});
  const before=await models.CustomerRfq.findById(adopted.id).lean();assert(before);
  await retire();const stale=await request('POST',route,202,{});assert.equal(stale.status,'stale');assert.equal(stale.rfqId,adopted.id);
  assert.deepEqual(await models.CustomerRfq.findById(adopted.id).lean(),before);
});

test('cached accepted references must still belong to this customer, version and accepted state when read', async () => {
  const rfqCountBefore=await models.CustomerRfq.countDocuments({customerId});
  const { MailMessage }=await import('../src/models/MailMessage');
  const { runWithTenant }=await import('../src/models/tenant-context');
  const { runInboundSpecificationJob }=await import('../src/services/inbox-specification-job.service');
  const quote=await runWithTenant({organizationId},()=>models.Quotation.create({projectId,customerId,quotationNo:'HISTORY-READ-CHECK',title:'Synthetic accepted precedent',currency:'USD',status:'accepted',version:1,items:[{productName:'Fictional history pouch',quantity:500,unitPrice:2}],totalAmount:1000}));
  const mail=await runWithTenant({organizationId},()=>MailMessage.create({projectId,customerId,mailboxUserId:ownerId,visibility:'private',dedupKey:'history-read-check',threadId:'history-read-check',from:'history-buyer@example.test',to:['fixture@example.test'],subject:'Synthetic history check',text:'Product: Fictional history pouch\nQuantity: 680 pcs',sentAt:new Date()}));
  const route=`/inbox/specifications/mail/${mail.id}`;
  await request('POST',route,202,{});await runInboundSpecificationJob();
  const first=await request('GET',route,200);assert.equal(first.preview.history.length,1);assert.equal(first.preview.history[0].id,quote.id);assert.equal(first.preview.history[0].items[0].qty,500);
  quote.status='draft';await quote.save();assert.deepEqual((await request('GET',route,200)).preview.history,[],'unaccepted quote is no longer a valid precedent');
  quote.status='accepted';quote.version=2;await quote.save();assert.deepEqual((await request('GET',route,200)).preview.history,[],'a different version cannot reuse the cached precedent');
  quote.version=1;quote.items[0].quantity=750;await quote.save();assert.deepEqual((await request('GET',route,200)).preview.history,[],'legacy edits without version increments must not retain an obsolete quantity');
  quote.items[0].quantity=500;await quote.save();assert.equal((await request('GET',route,200)).preview.history.length,1);
  const other=await models.Customer.create({organizationId,projectId,ownerId,name:'Fictional other buyer',email:'other-history@example.test'});
  quote.customerId=other._id;await quote.save();assert.deepEqual((await request('GET',route,200)).preview.history,[],'moved quotations must not leak across customers');
  await request('GET',route,404,undefined,colleagueHeaders);
  assert.equal(await models.CustomerRfq.countDocuments({customerId}),rfqCountBefore,'reading history must not create or alter adopted RFQs');
  const { InboundSpecification }=await import('../src/models/InboundSpecification');
  await runWithTenant({organizationId},()=>InboundSpecification.updateOne({sourceId:mail._id},{$unset:{'preview.history':1}}));
  assert.deepEqual((await request('GET',route,200)).preview.history,[],'legacy previews without history remain readable');
});
