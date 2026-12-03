/**
 * Integration API v1 契约 / 集成测试
 * ------------------------------------------------------------------
 * 运行：npm run test:integration（server/ 目录）
 *
 * 覆盖验收点（阶段 2 Wave B/C 前置）：
 *  - 无 token / 错 token → 401 UNAUTHORIZED
 *  - 缺 scope → 403 FORBIDDEN_SCOPE
 *  - 未绑定项目 / 缺 X-Project-Id → 404 PROJECT_MISMATCH / 400
 *  - upsert 幂等：同 Idempotency-Key 重放返回相同结果；同键不同载荷 409 CONFLICT
 *  - upsert 业务幂等：同 (project, sourceSystem, externalId) 重复投递只产生 1 个客户
 *  - 邮箱辅助判重：已存在邮箱客户被 linked 而非报错
 *  - 并发 10 次投递只产生 1 个客户
 *  - 组织 A 的凭证不能写项目 B
 *  - outcomes 游标回流 won/lost 事件，按 eventId 可幂等消费
 *  - schemaVersion 不符 → 400 UNSUPPORTED_CONTRACT_VERSION
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { MongoMemoryServer } from 'mongodb-memory-server';

// env 校验在模块加载时执行，必须在 import app 之前设置
process.env.JWT_SECRET = process.env.JWT_SECRET || 'integration-test-secret-key-0123456789';
process.env.ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'integration-test-admin';
process.env.NODE_ENV = 'test';

let memory: MongoMemoryServer;
let mongoose: typeof import('mongoose');
let server: Server;
let baseUrl: string;

let Project: typeof import('../src/models').Project;
let Customer: typeof import('../src/models').Customer;
let CustomerEvent: typeof import('../src/models').CustomerEvent;
let Quotation: typeof import('../src/models').Quotation;
let IntegrationRequestLog: typeof import('../src/models').IntegrationRequestLog;
let IntegrationIdempotency: typeof import('../src/models').IntegrationIdempotency;
let createCredential: typeof import('../src/services/integration-credential.service').createCredential;

let projectA: { _id: unknown };
let projectB: { _id: unknown };
let tokenA = '';
let credentialAId = '';
let tokenLimited = ''; // 只有 stats:read

const ALL_SCOPES = [
  'customers:upsert',
  'outcomes:read',
  'stats:read',
  'quotations:draft',
  'quotations:read',
];

function authHeaders(token: string, projectId: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'X-Project-Id': projectId,
    'Content-Type': 'application/json',
  };
}

async function api(
  method: string,
  path: string,
  options: { token?: string; projectId?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; json: Record<string, unknown> }> {
  const headers: Record<string, string> = { ...options.headers };
  if (options.token && options.projectId) {
    Object.assign(headers, authHeaders(options.token, options.projectId));
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

function sampleUpsert(externalId: string, overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: '1.0',
    sourceSystem: 'autoforce',
    externalId,
    name: 'Jane Miller',
    company: 'Sunrise Retail GmbH',
    email: `${externalId.replace(/[^a-z0-9]/gi, '')}@example.com`,
    country: 'Germany',
    interestedProducts: 'canvas tote bags',
    leadSource: 'AutoForceAI / Website AI Chat',
    tags: ['autoforce', 'channel:website-ai-chat'],
    ...overrides,
  };
}

function sampleQuotationDraft(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: '1.0',
    sourceSystem: 'autoforce',
    title: 'Recycled canvas bags',
    currency: 'USD',
    items: [
      { productName: 'Canvas Bag A', model: 'CB-A', quantity: 3, unitPrice: 1.235 },
      { productName: 'Canvas Bag B', quantity: 2, unitPrice: 4 },
    ],
    validityDate: '2026-10-24T00:00:00.000Z',
    paymentTerms: '30% deposit, 70% before shipment',
    leadTime: '30 days',
    moq: '100 pcs',
    notes: 'FOB Xiamen',
    markCustomerAsQuoting: true,
    proposalTrace: {
      proposalId: 'quote-proposal:test-001',
      generatedBy: 'autoforce_ai',
      model: 'configured-model',
      sources: [{ kind: 'lead', referenceId: 'lead:quote-test', title: 'Website inquiry' }],
    },
    ...overrides,
  };
}

before(async () => {
  memory = await MongoMemoryServer.create();
  mongoose = await import('mongoose');
  await mongoose.default.connect(memory.getUri(), { dbName: 'integration-tests' });

  const models = await import('../src/models');
  Project = models.Project;
  Customer = models.Customer;
  CustomerEvent = models.CustomerEvent;
  Quotation = models.Quotation;
  IntegrationRequestLog = models.IntegrationRequestLog;
  IntegrationIdempotency = models.IntegrationIdempotency;
  ({ createCredential } = await import('../src/services/integration-credential.service'));

  const { ensureDefaultOrganization } = await import('../src/services/organization.service');
  const organization = await ensureDefaultOrganization();
  projectA = await Project.create({
    organizationId: organization._id,
    name: '项目 A',
    slug: 'project-a',
    code: 'PA',
    companyName: 'Company A',
    mailProfileKey: 'default',
  });
  projectB = await Project.create({
    organizationId: organization._id,
    name: '项目 B',
    slug: 'project-b',
    code: 'PB',
    companyName: 'Company B',
    mailProfileKey: 'default',
  });

  await Customer.init();
  await CustomerEvent.init();
  await Quotation.init();
  await models.IntegrationCredential.init();
  await models.IntegrationIdempotency.init();

  const createdA = await createCredential({
    name: 'AutoForceAI 测试凭证',
    projectIds: [String(projectA._id)],
    scopes: ALL_SCOPES,
  });
  tokenA = createdA.token;
  credentialAId = String(createdA.credential._id);
  ({ token: tokenLimited } = await createCredential({
    name: '只读统计凭证',
    projectIds: [String(projectA._id)],
    scopes: ['stats:read'],
  }));

  const { createApp } = await import('../src/app');
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}/api/integrations/v1`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await mongoose.default.disconnect();
  await memory.stop();
});

const pid = () => String(projectA._id);
const pidB = () => String(projectB._id);

test('quotation-draft.v1 契约镜像哈希已冻结', () => {
  const contract = readFileSync('../docs/integration/quotation-draft-v1.1.openapi.yaml');
  assert.equal(
    createHash('sha256').update(contract).digest('hex'),
    'c2b7921dfe076dd1748ca220a2435de26eabc05161264f01514c4a5def397e33',
  );
});

test('health：无 token → 401 UNAUTHORIZED', async () => {
  const res = await fetch(`${baseUrl}/health`, { headers: { 'X-Project-Id': pid() } });
  assert.equal(res.status, 401);
  const json = (await res.json()) as { error: { code: string } };
  assert.equal(json.error.code, 'UNAUTHORIZED');
});

test('health：错 token → 401 UNAUTHORIZED', async () => {
  const res = await api('GET', '/health', { token: 'gci_deadbeef', projectId: pid() });
  assert.equal(res.status, 401);
  assert.equal((res.json.error as { code: string }).code, 'UNAUTHORIZED');
});

test('health：缺 X-Project-Id → 400；未绑定项目 → 404 PROJECT_MISMATCH', async () => {
  const noHeader = await fetch(`${baseUrl}/health`, {
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert.equal(noHeader.status, 400);

  const wrongProject = await api('GET', '/health', { token: tokenA, projectId: pidB() });
  assert.equal(wrongProject.status, 404);
  assert.equal((wrongProject.json.error as { code: string }).code, 'PROJECT_MISMATCH');
});

test('health：正确凭证返回契约版本、项目与 scope', async () => {
  const res = await api('GET', '/health', { token: tokenA, projectId: pid() });
  assert.equal(res.status, 200);
  const data = res.json.data as Record<string, unknown>;
  assert.equal(data.ok, true);
  assert.equal(data.contractVersion, '1.0');
  assert.deepEqual(data.capabilities, ['quotation-draft.v1']);
  assert.equal(data.projectId, pid());
  assert.equal(data.projectName, '项目 A');
  assert.deepEqual(data.scopes, ALL_SCOPES);
});

test('scope 守卫：只有 stats:read 的凭证调用 upsert → 403 FORBIDDEN_SCOPE', async () => {
  const res = await api('POST', '/customers/upsert', {
    token: tokenLimited,
    projectId: pid(),
    body: sampleUpsert('lead:scope-test'),
    headers: { 'Idempotency-Key': 'scope-test-1' },
  });
  assert.equal(res.status, 403);
  assert.equal((res.json.error as { code: string }).code, 'FORBIDDEN_SCOPE');
});

test('upsert：缺 Idempotency-Key → 400；schemaVersion 不符 → UNSUPPORTED_CONTRACT_VERSION', async () => {
  const noKey = await api('POST', '/customers/upsert', {
    token: tokenA,
    projectId: pid(),
    body: sampleUpsert('lead:no-key'),
  });
  assert.equal(noKey.status, 400);

  const badVersion = await api('POST', '/customers/upsert', {
    token: tokenA,
    projectId: pid(),
    body: sampleUpsert('lead:bad-version', { schemaVersion: '2.0' }),
    headers: { 'Idempotency-Key': 'bad-version-1' },
  });
  assert.equal(badVersion.status, 400);
  assert.equal((badVersion.json.error as { code: string }).code, 'UNSUPPORTED_CONTRACT_VERSION');
});

test('upsert：创建 → 重复投递（业务幂等）→ 幂等键重放 / 冲突', async () => {
  const body = sampleUpsert('lead:100');

  const created = await api('POST', '/customers/upsert', {
    token: tokenA,
    projectId: pid(),
    body,
    headers: { 'Idempotency-Key': 'lead-100-v1' },
  });
  assert.equal(created.status, 201);
  const createdData = created.json.data as Record<string, unknown>;
  assert.equal(createdData.action, 'created');

  // 相同幂等键 + 相同载荷 → 重放首次响应（201 + created）
  const replay = await api('POST', '/customers/upsert', {
    token: tokenA,
    projectId: pid(),
    body,
    headers: { 'Idempotency-Key': 'lead-100-v1' },
  });
  assert.equal(replay.status, 201);
  assert.deepEqual(replay.json.data, created.json.data);

  // 相同幂等键 + 不同载荷 → 409 CONFLICT
  const conflict = await api('POST', '/customers/upsert', {
    token: tokenA,
    projectId: pid(),
    body: sampleUpsert('lead:100', { name: 'Someone Else' }),
    headers: { 'Idempotency-Key': 'lead-100-v1' },
  });
  assert.equal(conflict.status, 409);
  assert.equal((conflict.json.error as { code: string }).code, 'CONFLICT');

  // 新幂等键 + 相同 externalId → 业务幂等 unchanged，不产生新客户
  const dup = await api('POST', '/customers/upsert', {
    token: tokenA,
    projectId: pid(),
    body: sampleUpsert('lead:100', { phone: '+49 30 999999' }),
    headers: { 'Idempotency-Key': 'lead-100-v2' },
  });
  assert.equal(dup.status, 200);
  assert.equal((dup.json.data as { action: string }).action, 'unchanged');

  const count = await Customer.countDocuments({
    projectId: projectA._id,
    externalSystem: 'autoforce',
    externalId: 'lead:100',
  });
  assert.equal(count, 1);

  // 补齐空字段但不覆盖已有字段
  const customer = await Customer.findOne({ projectId: projectA._id, externalId: 'lead:100' });
  assert.equal(customer?.phone, '+49 30 999999'); // 空字段被补齐
  assert.equal(customer?.name, 'Jane Miller'); // 已有字段不被覆盖
});

test('upsert：并发 10 次投递同一线索只产生 1 个客户', async () => {
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      api('POST', '/customers/upsert', {
        token: tokenA,
        projectId: pid(),
        body: sampleUpsert('lead:concurrent'),
        headers: { 'Idempotency-Key': `lead-concurrent-${i}` },
      }),
    ),
  );
  for (const res of results) {
    assert.ok([200, 201].includes(res.status), `unexpected status ${res.status}`);
  }
  const count = await Customer.countDocuments({
    projectId: projectA._id,
    externalSystem: 'autoforce',
    externalId: 'lead:concurrent',
  });
  assert.equal(count, 1);
  assert.ok(results.some((r) => (r.json.data as { action: string }).action === 'created'));
});

test('upsert：同一幂等键并发相同载荷只执行一次并重放同一响应', async () => {
  const externalId = 'lead:same-key-race';
  const body = sampleUpsert(externalId);
  const key = 'same-key-race-0001';
  const customerModel = Customer as unknown as {
    create: (...args: unknown[]) => Promise<unknown>;
  };
  const originalCreate = customerModel.create.bind(Customer);
  let release!: () => void;
  let entered!: () => void;
  const enteredPromise = new Promise<void>((resolve) => { entered = resolve; });
  const releasePromise = new Promise<void>((resolve) => { release = resolve; });
  customerModel.create = async (...args: unknown[]) => {
    if ((args[0] as { externalId?: string })?.externalId === externalId) {
      entered();
      await releasePromise;
    }
    return originalCreate(...args);
  };

  try {
    const firstPromise = api('POST', '/customers/upsert', {
      token: tokenA, projectId: pid(), body, headers: { 'Idempotency-Key': key },
    });
    await enteredPromise;
    const secondPromise = api('POST', '/customers/upsert', {
      token: tokenA, projectId: pid(), body, headers: { 'Idempotency-Key': key },
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    release();
    const [first, second] = await Promise.all([firstPromise, secondPromise]);
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    assert.deepEqual(second.json.data, first.json.data);
  } finally {
    release();
    customerModel.create = originalCreate;
  }

  assert.equal(await Customer.countDocuments({ projectId: projectA._id, externalId }), 1);
  const record = await IntegrationIdempotency.findOne({ credentialId: credentialAId, key }).lean();
  assert.equal(record?.state, 'completed');
  assert.equal(record?.owner, undefined);
});

test('upsert：同一幂等键并发不同载荷在业务写入前冲突', async () => {
  const firstExternalId = 'lead:key-conflict-a';
  const secondExternalId = 'lead:key-conflict-b';
  const key = 'same-key-conflict-0001';
  const customerModel = Customer as unknown as {
    create: (...args: unknown[]) => Promise<unknown>;
  };
  const originalCreate = customerModel.create.bind(Customer);
  let release!: () => void;
  let entered!: () => void;
  const enteredPromise = new Promise<void>((resolve) => { entered = resolve; });
  const releasePromise = new Promise<void>((resolve) => { release = resolve; });
  customerModel.create = async (...args: unknown[]) => {
    if ((args[0] as { externalId?: string })?.externalId === firstExternalId) {
      entered();
      await releasePromise;
    }
    return originalCreate(...args);
  };

  try {
    const firstPromise = api('POST', '/customers/upsert', {
      token: tokenA,
      projectId: pid(),
      body: sampleUpsert(firstExternalId),
      headers: { 'Idempotency-Key': key },
    });
    await enteredPromise;
    const conflict = await api('POST', '/customers/upsert', {
      token: tokenA,
      projectId: pid(),
      body: sampleUpsert(secondExternalId),
      headers: { 'Idempotency-Key': key },
    });
    assert.equal(conflict.status, 409);
    assert.equal((conflict.json.error as { code: string }).code, 'CONFLICT');
    release();
    assert.equal((await firstPromise).status, 201);
  } finally {
    release();
    customerModel.create = originalCreate;
  }

  assert.equal(await Customer.countDocuments({ projectId: projectA._id, externalId: firstExternalId }), 1);
  assert.equal(await Customer.countDocuments({ projectId: projectA._id, externalId: secondExternalId }), 0);
});

test('upsert：过期 processing 占位可被新请求接管并完成', async () => {
  const externalId = 'lead:expired-idempotency-lease';
  const key = 'expired-lease-0001';
  const body = sampleUpsert(externalId);
  const { hashUpsertPayload } = await import('../src/services/integration.service');
  await IntegrationIdempotency.create({
    credentialId: credentialAId,
    projectId: pid(),
    key,
    requestHash: hashUpsertPayload(body),
    state: 'processing',
    owner: 'crashed-worker',
    leaseExpiresAt: new Date(Date.now() - 1_000),
  });

  const response = await api('POST', '/customers/upsert', {
    token: tokenA,
    projectId: pid(),
    body,
    headers: { 'Idempotency-Key': key },
  });
  assert.equal(response.status, 201);
  const record = await IntegrationIdempotency.findOne({ credentialId: credentialAId, key }).lean();
  assert.equal(record?.state, 'completed');
  assert.equal(record?.owner, undefined);
  assert.equal(await Customer.countDocuments({ projectId: projectA._id, externalId }), 1);
});

test('upsert：邮箱已存在的 CRM 原生客户被 linked，且不覆盖人工字段', async () => {
  const manual = await Customer.create({
    projectId: projectB._id, // 注意：邮箱判重只在同项目内生效，这里用 B 项目隔离干扰
    name: 'Existing Buyer',
    email: 'buyer@existing.com',
    status: 'negotiating',
    source: 'manual',
  });

  const res = await api('POST', '/customers/upsert', {
    token: tokenA,
    projectId: pid(), // 项目 A：同邮箱不存在 → created
    body: sampleUpsert('lead:link-a', { email: 'buyer@existing.com' }),
    headers: { 'Idempotency-Key': 'lead-link-a' },
  });
  assert.equal(res.status, 201);
  assert.equal((res.json.data as { action: string }).action, 'created');

  // 给项目 A 的凭证换成绑定 B 项目来验证 linked 路径
  const { token: tokenB } = await createCredential({
    name: 'B 项目凭证',
    projectIds: [String(projectB._id)],
    scopes: ALL_SCOPES,
  });
  const linked = await api('POST', '/customers/upsert', {
    token: tokenB,
    projectId: pidB(),
    body: sampleUpsert('lead:link-b', { email: 'buyer@existing.com', company: 'New Co' }),
    headers: { 'Idempotency-Key': 'lead-link-b' },
  });
  assert.equal(linked.status, 200);
  const linkedData = linked.json.data as { action: string; customerId: string };
  assert.equal(linkedData.action, 'linked');
  assert.equal(linkedData.customerId, String(manual._id));

  const after = await Customer.findById(manual._id);
  assert.equal(after?.status, 'negotiating'); // 人工状态不被覆盖
  assert.equal(after?.externalId, 'lead:link-b');
  assert.equal(after?.company, 'New Co'); // 空字段补齐
});

test('项目隔离：项目 A 的凭证不能读写项目 B', async () => {
  const writeB = await api('POST', '/customers/upsert', {
    token: tokenA,
    projectId: pidB(),
    body: sampleUpsert('lead:cross-project'),
    headers: { 'Idempotency-Key': 'cross-project-1' },
  });
  assert.equal(writeB.status, 404);
  assert.equal((writeB.json.error as { code: string }).code, 'PROJECT_MISMATCH');

  const statsB = await api('GET', '/stats/overview', { token: tokenA, projectId: pidB() });
  assert.equal(statsB.status, 404);
});

test('quotation draft：缺 scope 与权威字段注入均被拒绝', async () => {
  const denied = await api('POST', '/customers/lead:quote-scope/quotation-drafts', {
    token: tokenLimited,
    projectId: pid(),
    body: sampleQuotationDraft(),
    headers: { 'Idempotency-Key': 'quote-scope-0001' },
  });
  assert.equal(denied.status, 403);
  assert.equal((denied.json.error as { code: string }).code, 'FORBIDDEN_SCOPE');

  const injected = await api('POST', '/customers/lead:quote-scope/quotation-drafts', {
    token: tokenA,
    projectId: pid(),
    body: sampleQuotationDraft({ totalAmount: 0, status: 'accepted' }),
    headers: { 'Idempotency-Key': 'quote-injection-0001' },
  });
  assert.equal(injected.status, 422);
  assert.equal((injected.json.error as { code: string }).code, 'VALIDATION_ERROR');
  assert.equal(await Quotation.countDocuments({ projectId: projectA._id }), 0);
});

test('quotation draft：创建、金额重算、Timeline、重放与同键冲突', async () => {
  const externalRef = 'lead:quote-test';
  const sharedKey = 'shared-operation-key-0001';
  const upsert = await api('POST', '/customers/upsert', {
    token: tokenA,
    projectId: pid(),
    body: sampleUpsert(externalRef),
    headers: { 'Idempotency-Key': sharedKey },
  });
  assert.equal(upsert.status, 201);

  // 与 customers/upsert 使用相同外部 key，操作命名空间应避免互相冲突。
  const body = sampleQuotationDraft();
  const created = await api('POST', `/customers/${externalRef}/quotation-drafts`, {
    token: tokenA,
    projectId: pid(),
    body,
    headers: { 'Idempotency-Key': sharedKey },
  });
  assert.equal(created.status, 201);
  const data = created.json.data as Record<string, unknown>;
  assert.equal(data.externalRef, externalRef);
  assert.equal(data.status, 'draft');
  assert.equal(data.version, 1);
  assert.equal(data.totalAmount, 11.71);
  assert.equal((data.items as { amount: number }[])[0].amount, 3.71);
  assert.equal((data.items as { amount: number }[])[1].amount, 8);
  assert.equal(
    ((data.proposalTrace as { sources: { referenceId: string }[] }).sources[0]).referenceId,
    externalRef,
  );

  const quotationId = String(data.quotationId);
  const stored = await Quotation.findById(quotationId).select('+integrationIdempotencyKey');
  assert.ok(stored?.integrationIdempotencyKey);
  assert.equal(stored?.status, 'draft');
  assert.equal(stored?.totalAmount, 11.71);

  const customer = await Customer.findOne({ projectId: projectA._id, externalId: externalRef });
  assert.equal(customer?.status, 'quoting');
  assert.equal(
    await CustomerEvent.countDocuments({
      projectId: projectA._id,
      customerId: customer?._id,
      type: 'status_changed',
      toStatus: 'quoting',
    }),
    1,
  );

  const replay = await api('POST', `/customers/${externalRef}/quotation-drafts`, {
    token: tokenA,
    projectId: pid(),
    body,
    headers: { 'Idempotency-Key': sharedKey },
  });
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.json.data, created.json.data);
  assert.equal(await Quotation.countDocuments({ projectId: projectA._id, customerId: customer?._id }), 1);

  // 模拟进程在“报价写入成功、幂等响应落盘前”中断：过期接管必须找回原报价。
  const idempotency = await IntegrationIdempotency.findOne({
    credentialId: credentialAId,
    'response.quotationId': quotationId,
  });
  assert.ok(idempotency);
  await IntegrationIdempotency.updateOne(
    { _id: idempotency!._id },
    {
      $set: { state: 'processing', owner: 'crashed-worker', leaseExpiresAt: new Date(0) },
      $unset: { response: 1, statusCode: 1 },
    },
  );
  const recovered = await api('POST', `/customers/${externalRef}/quotation-drafts`, {
    token: tokenA,
    projectId: pid(),
    body,
    headers: { 'Idempotency-Key': sharedKey },
  });
  assert.equal(recovered.status, 200);
  assert.equal((recovered.json.data as { quotationId: string }).quotationId, quotationId);
  assert.equal(await Quotation.countDocuments({ projectId: projectA._id, customerId: customer?._id }), 1);

  const conflict = await api('POST', `/customers/${externalRef}/quotation-drafts`, {
    token: tokenA,
    projectId: pid(),
    body: sampleQuotationDraft({ title: 'Different payload' }),
    headers: { 'Idempotency-Key': sharedKey },
  });
  assert.equal(conflict.status, 409);
  assert.equal((conflict.json.error as { code: string }).code, 'CONFLICT');
});

test('quotation detail：返回权威详情并按项目隔离', async () => {
  const quotation = await Quotation.findOne({ projectId: projectA._id, title: 'Recycled canvas bags' });
  assert.ok(quotation);

  const detail = await api('GET', `/quotations/${quotation!._id}`, {
    token: tokenA,
    projectId: pid(),
  });
  assert.equal(detail.status, 200);
  const data = detail.json.data as Record<string, unknown>;
  assert.equal(data.quotationId, String(quotation!._id));
  assert.equal(data.externalRef, 'lead:quote-test');
  assert.equal(data.totalAmount, 11.71);

  const { token: crossProjectToken } = await createCredential({
    name: '跨项目只读测试凭证',
    projectIds: [pid(), pidB()],
    scopes: ['quotations:read'],
  });
  const hidden = await api('GET', `/quotations/${quotation!._id}`, {
    token: crossProjectToken,
    projectId: pidB(),
  });
  assert.equal(hidden.status, 404);
  assert.equal((hidden.json.error as { code: string }).code, 'NOT_FOUND');
});

test('quotation version migration：历史报价补齐为 1 且可安全递增', async () => {
  const customer = await Customer.findOne({ projectId: projectA._id, externalId: 'lead:quote-test' });
  assert.ok(customer);
  const legacyId = new mongoose.default.Types.ObjectId();
  const now = new Date('2026-09-24T00:00:00.000Z');
  await Quotation.collection.insertOne({
    _id: legacyId,
    projectId: projectA._id,
    quotationNo: 'QT-LEGACY-PDF-001',
    customerId: customer!._id,
    title: 'Legacy quotation',
    items: [{ productName: 'Legacy item', quantity: 1, unitPrice: 10, amount: 10 }],
    currency: 'USD',
    totalAmount: 10,
    status: 'draft',
    createdAt: now,
    updatedAt: now,
  });

  const { migrateLegacyQuotationVersion } = await import('../src/services/quotation.service');
  assert.equal(await migrateLegacyQuotationVersion(), 1);
  assert.equal((await Quotation.findById(legacyId).lean())?.version, 1);

  const updated = await Quotation.findOneAndUpdate(
    { _id: legacyId },
    { $set: { title: 'Updated legacy quotation' }, $inc: { version: 1 } },
    { new: true },
  );
  assert.equal(updated?.version, 2);
  await Quotation.deleteOne({ _id: legacyId });
});

test('quotation PDF：中文可嵌入、draft 水印、稳定 ETag、304 与版本失效', async () => {
  const quotation = await Quotation.findOne({ projectId: projectA._id, title: 'Recycled canvas bags' });
  assert.ok(quotation);
  const path = `${baseUrl}/quotations/${quotation!._id}/pdf`;
  const headers = authHeaders(tokenA, pid());

  const first = await fetch(path, { headers });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('content-type'), 'application/pdf');
  assert.equal(first.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(first.headers.get('x-quotation-version'), '1');
  assert.match(first.headers.get('content-disposition') ?? '', /filename="Quotation-/);
  assert.match(first.headers.get('content-disposition') ?? '', /filename\*=UTF-8''/);
  const etagV1 = first.headers.get('etag');
  assert.match(etagV1 ?? '', /^"[a-f\d]{64}"$/);
  const pdfV1 = Buffer.from(await first.arrayBuffer());
  assert.equal(pdfV1.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdfV1.length > 5_000, 'PDF 应嵌入字体并包含完整报价内容');
  assert.ok(pdfV1.length < 1_000_000, 'PDF 不应嵌入未经裁剪的超大字体');
  assert.equal(
    (pdfV1.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length,
    1,
    '单页内容不得因页脚绘制产生额外空白页',
  );
  assert.ok(pdfV1.includes(Buffer.from('DRAFT')), 'draft PDF 必须包含 DRAFT 水印文本');

  const repeated = await fetch(path, { headers });
  const repeatedPdf = Buffer.from(await repeated.arrayBuffer());
  assert.equal(repeated.headers.get('etag'), etagV1);
  assert.deepEqual(repeatedPdf, pdfV1, '同一 quotationId + version 的 PDF 字节必须稳定');

  const notModified = await fetch(path, { headers: { ...headers, 'If-None-Match': etagV1! } });
  assert.equal(notModified.status, 304);
  assert.equal((await notModified.arrayBuffer()).byteLength, 0);

  quotation!.title = '厦门再生帆布袋报价';
  quotation!.version = 2;
  await quotation!.save();
  const secondVersion = await fetch(path, { headers: { ...headers, 'If-None-Match': etagV1! } });
  assert.equal(secondVersion.status, 200);
  assert.equal(secondVersion.headers.get('x-quotation-version'), '2');
  assert.notEqual(secondVersion.headers.get('etag'), etagV1);
  assert.notDeepEqual(Buffer.from(await secondVersion.arrayBuffer()), pdfV1);
});

test('quotation PDF：项目品牌独立，品牌修改使缓存和 ETag 失效', async () => {
  const quotation = await Quotation.findOne({ projectId: projectA._id, title: '厦门再生帆布袋报价' });
  assert.ok(quotation);
  const path = `${baseUrl}/quotations/${quotation!._id}/pdf`;
  const headers = authHeaders(tokenA, pid());
  await Project.updateOne({ _id: projectA._id }, { companyName: 'Acceptance Supplier A', website: 'https://supplier-a.example.invalid' });
  const first = await fetch(path, { headers });
  assert.equal(first.status, 200);
  const firstPdf = Buffer.from(await first.arrayBuffer());
  assert.ok(firstPdf.includes(Buffer.from('(Acceptance Supplier A)')), 'PDF Author must use the owning project');
  const firstEtag = first.headers.get('etag')!;
  await Project.updateOne({ _id: projectB._id }, { companyName: 'Unrelated Supplier B' });
  assert.equal((await fetch(path, { headers: { ...headers, 'If-None-Match': firstEtag } })).status, 304);

  // A website-only edit must invalidate the same quotation version.
  await Project.updateOne({ _id: projectA._id }, { website: '' });
  const withoutWebsite = await fetch(path, { headers: { ...headers, 'If-None-Match': firstEtag } });
  assert.equal(withoutWebsite.status, 200);
  const noWebsiteEtag = withoutWebsite.headers.get('etag')!;
  assert.notEqual(noWebsiteEtag, firstEtag);
  assert.notDeepEqual(Buffer.from(await withoutWebsite.arrayBuffer()), firstPdf);
  assert.equal(withoutWebsite.headers.get('x-quotation-version'), first.headers.get('x-quotation-version'));

  await Project.updateOne({ _id: projectA._id }, { companyName: 'Renamed Supplier A' });
  const renamed = await fetch(path, { headers: { ...headers, 'If-None-Match': noWebsiteEtag } });
  assert.equal(renamed.status, 200);
  assert.ok(Buffer.from(await renamed.arrayBuffer()).includes(Buffer.from('(Renamed Supplier A)')));
  assert.notEqual(renamed.headers.get('etag'), noWebsiteEtag);
  const stable = await fetch(path, { headers: { ...headers, 'If-None-Match': renamed.headers.get('etag')! } });
  assert.equal(stable.status, 304);
});

test('quotation PDF：缺 scope 与跨项目读取均被拒绝', async () => {
  const quotation = await Quotation.findOne({ projectId: projectA._id, title: '厦门再生帆布袋报价' });
  assert.ok(quotation);

  const denied = await fetch(`${baseUrl}/quotations/${quotation!._id}/pdf`, {
    headers: authHeaders(tokenLimited, pid()),
  });
  assert.equal(denied.status, 403);
  assert.equal(((await denied.json()) as { error: { code: string } }).error.code, 'FORBIDDEN_SCOPE');

  const { token: crossProjectToken } = await createCredential({
    name: 'PDF 跨项目测试凭证',
    projectIds: [pid(), pidB()],
    scopes: ['quotations:read'],
  });
  const hidden = await fetch(`${baseUrl}/quotations/${quotation!._id}/pdf`, {
    headers: authHeaders(crossProjectToken, pidB()),
  });
  assert.equal(hidden.status, 404);
  assert.equal(((await hidden.json()) as { error: { code: string } }).error.code, 'NOT_FOUND');
});

test('stats/overview：返回 8 段漏斗与报价摘要', async () => {
  const res = await api('GET', '/stats/overview', { token: tokenLimited, projectId: pid() });
  assert.equal(res.status, 200);
  const data = res.json.data as {
    totalCustomers: number;
    funnel: { status: string; count: number }[];
    quotations: unknown[];
  };
  assert.equal(data.funnel.length, 8);
  assert.ok(data.totalCustomers >= 2);
  assert.ok(Array.isArray(data.quotations));
});

test('outcomes：游标回流 won/lost 事件且增量推进', async () => {
  const customer = await Customer.findOne({ projectId: projectA._id, externalId: 'lead:100' });
  assert.ok(customer);

  await CustomerEvent.create([
    { projectId: projectA._id, customerId: customer!._id, type: 'status_changed', at: new Date('2026-09-01T00:00:00Z'), fromStatus: 'pending', toStatus: 'contacted' },
    { projectId: projectA._id, customerId: customer!._id, type: 'status_changed', at: new Date('2026-09-02T00:00:00Z'), fromStatus: 'negotiating', toStatus: 'won' },
    { projectId: projectA._id, customerId: customer!._id, type: 'followup_scheduled', at: new Date('2026-09-03T00:00:00Z') },
  ]);

  const first = await api('GET', '/outcomes?limit=10', { token: tokenA, projectId: pid() });
  assert.equal(first.status, 200);
  const feed = first.json.data as {
    items: { eventId: string; toStatus: string; externalId: string | null }[];
    nextCursor: string | null;
  };
  // 只有 won/lost 进入 feed；contacted / followup_scheduled 不出现
  assert.equal(feed.items.length, 1);
  assert.equal(feed.items[0].toStatus, 'won');
  assert.equal(feed.items[0].externalId, 'lead:100');
  assert.ok(feed.nextCursor);

  // 用 cursor 继续：无新事件 → 空
  const second = await api('GET', `/outcomes?cursor=${encodeURIComponent(feed.nextCursor!)}`, {
    token: tokenA,
    projectId: pid(),
  });
  assert.equal((second.json.data as { items: unknown[] }).items.length, 0);

  // 新增 lost 事件后，从 cursor 能取到
  await CustomerEvent.create({
    projectId: projectA._id,
    customerId: customer!._id,
    type: 'status_changed',
    at: new Date('2026-09-04T00:00:00Z'),
    fromStatus: 'won',
    toStatus: 'lost',
  });
  const third = await api('GET', `/outcomes?cursor=${encodeURIComponent(feed.nextCursor!)}`, {
    token: tokenA,
    projectId: pid(),
  });
  const items3 = (third.json.data as { items: { toStatus: string }[] }).items;
  assert.equal(items3.length, 1);
  assert.equal(items3[0].toStatus, 'lost');

  // 非法 cursor → 400
  const bad = await api('GET', '/outcomes?cursor=not-a-cursor', { token: tokenA, projectId: pid() });
  assert.equal(bad.status, 400);
});

test('审计日志：请求被记录且不含敏感内容', async () => {
  const logs = await IntegrationRequestLog.find({ route: '/api/integrations/v1/health' }).lean();
  assert.ok(logs.length >= 3);
  for (const log of logs) {
    assert.ok(log.requestId);
    assert.ok(typeof log.latencyMs === 'number');
    const raw = JSON.stringify(log);
    assert.ok(!raw.includes(tokenA), '审计日志不得包含 token');
  }
  // 错误请求也记录了错误码
  const denied = await IntegrationRequestLog.findOne({ statusCode: 401 }).lean();
  assert.ok(denied);
});


test('集成审计和响应使用相同的服务端请求 ID', async () => {
  const response = await fetch(`${baseUrl}/health?fixture=PRIVATE_REQUEST_MARKER`, {
    headers: { 'x-request-id': 'PRIVATE_REQUEST_MARKER' },
  });
  assert.equal(response.status, 401);
  const id = response.headers.get('x-request-id');
  assert.ok(id);
  assert.match(id, /^[0-9a-f-]{36}$/);
  const { error } = await response.json() as { error: { requestId: string } };
  assert.equal(error.requestId, id);
  let row: Awaited<ReturnType<typeof IntegrationRequestLog.findOne>> = null;
  for (let attempt = 0; attempt < 25; attempt++) {
    row = await IntegrationRequestLog.findOne({ requestId: id });
    if (row) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(row?.route, '/api/integrations/v1/health');
  assert.equal(row?.requestId, id);
  assert.doesNotMatch(JSON.stringify(row), /PRIVATE_REQUEST_MARKER/);
});
