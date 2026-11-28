const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { compose } = require('./rehearsal-compose.cjs');
const { stagingIngress } = require('./rehearsal-ingress.cjs');
const { connect } = require('./rehearsal-smoke.cjs');
const { run: writeBatch } = require('./rehearsal-workload.cjs');

const [candidate, previous] = process.argv.slice(2);
for (const tag of [candidate, previous]) assert.match(tag ?? '', /^[a-z0-9][a-z0-9.-]{0,79}$/);
assert.notEqual(candidate, previous);
const directory = path.resolve(__dirname, '../tmp/upgrade-rehearsal');
const receipt = path.join(directory, 'cutover-' + randomUUID() + '.json');

function assertRunning(tag) {
  const result = compose('staging', tag, ['ps', '--format', '{{.Service}} {{.Image}} {{.Health}}', 'server', 'worker', 'web'],
    { encoding: 'utf8', stdio: 'pipe' });
  assert.equal(result.status, 0);
  for (const service of ['server', 'worker', 'web']) {
    const artifact = service === 'worker' ? 'server' : service;
    assert(result.stdout.split(/\r?\n/).includes(service + ' globalcrm-rehearsal-' + artifact + ':' + tag + ' healthy'));
  }
}
async function start(tag) {
  const child = spawn(process.execPath, [path.join(__dirname, 'rehearsal-compose.cjs'), 'staging', tag, 'up'],
    { stdio: 'ignore', windowsHide: true });
  assert.equal(await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', resolve);
  }), 0);
  assertRunning(tag);
}
function inquiry() {
  const key = randomUUID();
  return { key, body: {
    schemaVersion: '1.0', sourceSystem: 'globalsite', externalInquiryId: key,
    site: { id: 'isolated-cutover', name: 'Fictional site' }, submittedAt: new Date().toISOString(),
    contact: { name: 'Fictional buyer', email: key + '@example.test', phone: '', company: 'Fictional company', country: '' },
    products: [], quantity: 20, message: 'Fictional inquiry.', attachments: [],
    source: { pageUrl: 'https://example.test/fixture', referrer: null, device: 'desktop', firstVisitAt: null,
      utm: { source: null, medium: null, campaign: null, term: null, content: null } }, spamScore: 0,
  } };
}
async function main() {
  assertRunning(candidate);
  const session = await connect('staging');
  const ingress = stagingIngress(candidate);
  const sample = { candidate, previous, startedAt: new Date().toISOString(), health: [], accepted: [], transitions: [] };
  const rows = [];
  const started = Date.now();
  let observing = false;
  let observer;
  let credential;
  let restoreRequired = false;
  async function submit(row) {
    const response = await fetch(ingress.origin + '/api/integrations/v1/inquiries', { method: 'POST', redirect: 'error',
      signal: AbortSignal.timeout(4000), headers: { authorization: 'Bearer ' + credential.token,
        'x-project-id': session.project, 'idempotency-key': row.key, 'content-type': 'application/json' },
      body: JSON.stringify(row.body) });
    assert.equal(response.status, 201, 'inquiry must succeed on its first attempt during handover');
    const data = (await response.json()).data;
    if (row.data) assert.deepEqual(data, row.data);
    row.data = data;
    return response.headers.get('x-rehearsal-route');
  }
  async function observe() {
    while (observing) {
      const now = Date.now();
      for (const resource of ['/api/health/ready', '/']) {
        const response = await fetch(ingress.origin + resource, { redirect: 'error', signal: AbortSignal.timeout(2500) });
        assert.equal(response.status, 200, 'availability of ' + resource);
        await response.arrayBuffer();
        sample.health.push({ ms: now - started, resource, route: response.headers.get('x-rehearsal-route') });
      }
      if (!rows.length || now - rows.at(-1).time >= 2500) {
        const row = inquiry();
        row.time = now;
        rows.push(row);
        const route = await submit(row);
        sample.accepted.push({ ms: now - started, route, key: row.key, id: row.data.inquiryId });
      }
      await delay(650);
    }
  }
  function verifyScheduled(runId, state) {
    const result = spawnSync(process.execPath, [path.join(__dirname, 'rehearsal-workload.cjs'), candidate, 'verify', runId, state],
      { encoding: 'utf8', stdio: 'pipe', timeout: 30000 });
    return result.status === 0;
  }
  try {
    ingress.start();
    await ingress.route(false);
    credential = await session.request('POST', '/projects/integrations/credentials', 201,
      { name: 'Fictional cutover test', scopes: ['inquiries:write'] });
    sample.mixed = await writeBatch(40, session);
    assert(verifyScheduled(sample.mixed.runId, 'scheduled'));
    observing = true;
    observer = observe().then(() => null, error => error);
    await delay(3200);
    await ingress.route(true);
    sample.transitions.push({ action: 'standby-serving', ms: Date.now() - started });
    restoreRequired = true;
    await start(previous);
    await ingress.route(false);
    sample.transitions.push({ action: 'previous-serving', ms: Date.now() - started });
    await delay(6500);
    await ingress.route(true);
    await start(candidate);
    restoreRequired = false;
    await ingress.route(false);
    sample.transitions.push({ action: 'candidate-restored', ms: Date.now() - started });
    await delay(3200);
    observing = false;
    const error = await observer;
    if (error) throw error;
    assert(rows.length >= 5);
    assert(sample.accepted.some(row => row.ms >= sample.transitions[1].ms && row.route === 'primary' &&
      row.ms < sample.transitions[2].ms), 'previous version received a live inquiry');
    for (const row of rows) {
      await submit(row);
      const list = await session.request('GET', '/globalsite-inquiries?customerId=' + row.data.customerId, 200);
      assert.equal(list.items.filter(item => item.id === row.data.inquiryId).length, 1);
    }
    assert.equal(new Set(rows.map(row => row.data.inquiryId)).size, rows.length);
    const deadline = Date.now() + 120000;
    while (!verifyScheduled(sample.mixed.runId, 'sent')) {
      assert(Date.now() < deadline, 'in-flight scheduled mail did not settle');
      await delay(2000);
    }
    sample.differences = 0;
    sample.elapsedMs = Date.now() - started;
    console.log(JSON.stringify({ receipt, inquiries: rows.length, firstAttemptFailures: 0,
      successfulProbes: sample.health.length, inFlightMail: sample.mixed.mail, differences: 0, elapsedMs: sample.elapsedMs }));
  } catch (error) {
    sample.failure = error.message;
    throw error;
  } finally {
    observing = false;
    if (observer) await observer;
    fs.writeFileSync(receipt, JSON.stringify(sample), { mode: 0o600, flag: 'wx' });
    if (restoreRequired) await start(candidate);
    try {
      if (credential) await session.request('POST', '/projects/integrations/credentials/' + credential.credential.id + '/revoke', 200, {});
    } finally { ingress.stop(); }
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
