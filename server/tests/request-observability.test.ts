import assert from 'node:assert/strict';
import { after, before, mock, test } from 'node:test';
import { createServer, type Server } from 'node:http';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'traceability-fixture-secret-only-123456789';
process.env.ADMIN_PASSWORD ||= 'trace-fixture-admin-password';
process.env.MAIL_TRANSPORT = 'mock';
process.env.API_RATE_LIMIT_MAX = '4000';

let mongo: MongoMemoryServer;
let http: Server;
let origin: string;
let platformToken: string;
let salesToken: string;
let User: typeof import('../src/models').User;

before(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri('request_observability_fixture'));
  const { createApp } = await import('../src/app');
  const { ensureDefaultOrganization } = await import('../src/services/organization.service');
  const { signToken } = await import('../src/services/auth.service');
  ({ User } = await import('../src/models'));
  const org = await ensureDefaultOrganization();
  const [platform, sales] = await User.create([
    { organizationId: org._id, username: 'trace-platform', passwordHash: 'fixture', role: 'admin', isPlatformAdmin: true },
    { organizationId: org._id, username: 'trace-sales', passwordHash: 'fixture', role: 'user' },
  ]);
  const token = (user: typeof platform) => signToken({
    id: user.id, role: user.role, username: user.username, displayName: user.username,
  }).token;
  platformToken = token(platform);
  salesToken = token(sales);
  http = createServer(createApp());
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve));
  const address = http.address();
  assert.ok(address && typeof address === 'object');
  origin = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  if (http) {
    http.closeAllConnections();
    await new Promise<void>(resolve => http.close(() => resolve()));
  }
  await mongoose.disconnect();
  await mongo?.stop();
});

test('one request ID joins the HTTP error, structured log and privileged sanitized diagnostic', async () => {
  const canary = 'PRIVATE_TRACE_SENTINEL';
  const warn = mock.method(console, 'warn', () => undefined);
  const errorLog = mock.method(console, 'error', () => undefined);
  const { createLogger } = await import('../src/config/logger');
  try {
    const missing = await fetch(origin + `/api/no-route/${canary}?token=${canary}`, {
      headers: { 'X-Request-Id': canary },
    });
    const missingBody = await missing.json() as { error: { requestId: string } };
    const requestId = missing.headers.get('x-request-id');
    assert.equal(missing.status, 404);
    assert.ok(requestId);
    assert.equal(missingBody.error.requestId, requestId);
    assert.match(requestId, /^[0-9a-f-]{36}$/);
    assert.ok(warn.mock.calls.some(call => JSON.parse(String(call.arguments[0])).requestId === requestId));

    const injection = mock.method(User, 'findById', () => {
      createLogger('fixture-service').warn(canary);
      throw new Error(canary);
    });
    let failedId: string | null;
    try {
      const failed = await fetch(origin + '/api/auth/me', { headers: { authorization: `Bearer ${salesToken}` } });
      assert.equal(failed.status, 500);
      failedId = failed.headers.get('x-request-id');
      const json = await failed.json();
      assert.ok(!JSON.stringify(json).includes(canary));
    } finally {
      injection.mock.restore();
    }
    assert.ok(failedId);
    assert.ok(warn.mock.calls.some(call => {
      const record = JSON.parse(String(call.arguments[0]));
      return record.scope === 'fixture-service' && record.requestId === failedId;
    }));
    assert.ok(errorLog.mock.calls.some(call => JSON.parse(String(call.arguments[0])).requestId === failedId));

    const query = origin + '/api/platform/errors?requestId=' + failedId;
    assert.equal((await fetch(query, { headers: { authorization: `Bearer ${salesToken}` } })).status, 403);
    const result = await fetch(query, { headers: { authorization: `Bearer ${platformToken}` } });
    assert.equal(result.status, 200);
    assert.match(result.headers.get('cache-control') ?? '', /no-store/);
    const { data } = await result.json() as { data: { requestId: string; status: number; stack: string }[] };
    assert.equal(data.length, 1);
    assert.equal(data[0].requestId, failedId);
    assert.equal(data[0].status, 500);
    assert.match(data[0].stack, /^sha256:[0-9a-f]{64} frames=\d+$/);
    assert.doesNotMatch(JSON.stringify([data, warn.mock.calls, errorLog.mock.calls]), /PRIVATE_TRACE_SENTINEL/);
  } finally {
    warn.mock.restore();
    errorLog.mock.restore();
  }
});

test('warning and error events are preserved after informational logs reach their budget', async () => {
  const info = mock.method(console, 'log', () => undefined);
  const warn = mock.method(console, 'warn', () => undefined);
  const error = mock.method(console, 'error', () => undefined);
  const { createLogger } = await import('../src/config/logger');
  try {
    const log = createLogger('observability-test');
    for (let i = 0; i < 300; i++) {
      log.info('omitted arbitrary text', { status: 200 });
      log.warn('omitted email text', { status: 422, code: 'VALIDATION_ERROR' });
      log.error('omitted error details', { status: 500, code: 'INTERNAL_ERROR' });
    }
    assert.ok(info.mock.callCount() <= 100);
    assert.equal(warn.mock.callCount(), 300);
    assert.equal(error.mock.callCount(), 300);
  } finally {
    info.mock.restore();
    warn.mock.restore();
    error.mock.restore();
  }
});
