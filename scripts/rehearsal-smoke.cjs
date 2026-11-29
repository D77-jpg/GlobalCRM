const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { parseEnv } = require('node:util');
const { compose, environments, settings } = require('./rehearsal-compose.cjs');

const [candidate, previous] = process.argv.slice(2);
const runId = randomUUID().slice(0, 12);
const receipts = [];

async function connect(environment) {
  const origin = `http://127.0.0.1:${environments[environment].port}`;
  const cookies = new Map();
  let project;
  async function request(method, path, status, body) {
    const headers = {
      origin,
      cookie: [...cookies].map(([key, value]) => `${key}=${value}`).join('; '),
    };
    if (project) headers['x-project-id'] = project;
    if (body) {
      headers['content-type'] = 'application/json';
      headers['x-csrf-token'] = cookies.get('cdlm_csrf') ?? '';
    }
    const response = await fetch(origin + '/api' + path, {
      method, headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(10000),
    });
    assert.equal(response.status, status, `${method} ${path.split('?')[0]}`);
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      const separator = pair.indexOf('=');
      cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
    return (await response.json()).data;
  }
  const health = await request('GET', '/health', 200);
  assert.equal(health.appEnv, environments[environment].appEnv ?? environment);
  assert.equal(health.mailChannel, 'mock');
  const { ADMIN_PASSWORD: password } = parseEnv(readFileSync(settings(environment), 'utf8'));
  await request('POST', '/auth/login', 200, { username: 'admin', password });
  assert.ok(cookies.get('cdlm_csrf'));
  const projects = await request('GET', '/projects', 200);
  project = projects.find(({ slug }) => slug === 'genesis-bags')?.id;
  assert.ok(project, 'expected rehearsal project');
  const entry = await fetch(origin, { redirect: 'error', signal: AbortSignal.timeout(10000) });
  assert.equal(entry.status, 200);
  const asset = (await entry.text()).match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
  assert.ok(asset, 'built Web entry point');
  return { request, asset, origin, project };
}

async function write(request, phase) {
  const email = `buyer-${runId}-${phase}@example.test`;
  const customer = await request('POST', '/customers', 201, { name: 'Fictional rehearsal buyer', email });
  const quotation = await request('POST', `/customers/${customer.id}/quotations`, 201, {
    title: 'Fictional packaging quotation',
    currency: 'USD',
    items: [{ productName: 'Fixture product', quantity: 500, unitPrice: 1.25 }],
  });
  assert.ok(quotation.quotationNo);
  assert.equal(quotation.totalAmount, 625);
  receipts.push({ email, customerId: customer.id, quotationId: quotation.id, quotationNo: quotation.quotationNo });
}

async function reconcile(request) {
  for (const { email, customerId, quotationId, quotationNo } of receipts) {
    const data = await request('GET', `/customers?search=${encodeURIComponent(email)}&limit=20`, 200);
    const customers = data.items.filter(item => item.email === email);
    assert.equal(customers.length, 1, 'customer business key must exist exactly once');
    assert.equal(customers[0].id, customerId);
    const quote = await request('GET', `/quotations/${quotationId}`, 200);
    assert.equal(quote.quotationNo, quotationNo);
    assert.equal(quote.currency, 'USD');
    assert.equal(quote.totalAmount, 625);
    const timeline = await request('GET', `/customers/${customerId}/timeline`, 200);
    assert.equal(timeline.items.filter(item => item.type === 'quotation').length, 1);
  }
}

function switchImages(tag, restart = true) {
  if (restart) {
    const stop = compose('staging', tag, ['stop', 'web', 'worker', 'server']);
    assert.equal(stop.status, 0, 'stop staging app and worker');
  }
  const up = compose('staging', tag, ['up', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '240']);
  assert.equal(up.status, 0, 'start staging candidate');
}

async function main() {
  assert.ok(candidate && previous && candidate !== previous && process.argv.length === 4,
    'Usage: node scripts/rehearsal-smoke.cjs <candidate-tag> <previous-tag>');
  switchImages(previous, false);
  const before = await connect('staging');
  await write(before.request, 'before');
  await reconcile(before.request);

  switchImages(candidate);
  const upgraded = await connect('staging');
  assert.notEqual(upgraded.asset, before.asset, 'candidate Web artifact must differ');
  await reconcile(upgraded.request);
  await write(upgraded.request, 'upgraded');

  switchImages(previous);
  const rolledBack = await connect('staging');
  assert.equal(rolledBack.asset, before.asset);
  await reconcile(rolledBack.request);
  await write(rolledBack.request, 'rolled-back');

  switchImages(candidate);
  const final = await connect('staging');
  assert.equal(final.asset, upgraded.asset);
  await reconcile(final.request);
  const other = await connect('development');
  for (const { email } of receipts) {
    const data = await other.request('GET', `/customers?search=${encodeURIComponent(email)}&limit=20`, 200);
    assert.equal(data.items.length, 0, 'staging customers cannot appear in development');
  }
  console.log(JSON.stringify({ runId, ok: true, customerKeys: receipts.length, quotationKeys: receipts.length, differences: 0 }));
}

if (require.main === module) {
  main().catch(error => {
    console.error(`Rehearsal ${runId} stopped: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = { connect };
