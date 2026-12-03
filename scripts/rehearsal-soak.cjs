const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { compose, environments } = require('./rehearsal-compose.cjs');
const { connect } = require('./rehearsal-smoke.cjs');
const { run: writeBatch } = require('./rehearsal-workload.cjs');

const selected = ['--development', '--candidate', '--model-check'].includes(process.argv[2]);
const environment = selected ? process.argv[2].slice(2) : 'staging';
const tag = process.argv[selected ? 3 : 2];
assert.equal(process.argv.length, selected ? 4 : 3);
assert.match(tag ?? '', /^[a-z0-9][a-z0-9.-]{0,79}$/);
const directory = path.resolve(__dirname, '../tmp/upgrade-rehearsal');
const run = randomUUID();
const minute = 60_000;
const duration = 24 * 60 * minute;
const started = Date.now();
fs.mkdirSync(directory, { recursive: true });
const log = path.join(directory, 'soak-' + run + '.jsonl');
function record(event, data) {
  fs.appendFileSync(log, JSON.stringify({ at: new Date().toISOString(), event, ...data }) + '\n', { mode: 0o600 });
}

function docker(args) {
  const result = compose(environment, tag, args, { encoding: 'utf8', stdio: 'pipe', timeout: 30_000 });
  assert.equal(result.status, 0, 'local ' + environment + ' ' + args[0]);
  return result.stdout.trim();
}

function workload(args) {
  const result = spawnSync(process.execPath, [path.join(__dirname, 'rehearsal-workload.cjs'), ...(selected ? ['--' + environment] : []), tag, ...args],
    { encoding: 'utf8', stdio: 'pipe', timeout: minute });
  assert.equal(result.status, 0, 'synthetic workload ' + args[0] + ' failed');
  return JSON.parse(result.stdout.trim().split(/\r?\n/).at(-1));
}

async function main() {
  const services = ['server', 'worker', 'web', 'mongo'];
  function identities() {
    const raw = docker(['ps', '--format', 'json', ...services]);
    const rows = raw.startsWith('[') ? JSON.parse(raw) : raw.split(/\r?\n/).map(row => JSON.parse(row));
    return services.map(service => {
      const row = rows.find(item => item.Service === service);
      assert.equal(row?.Health, 'healthy', service + ' health');
      if (service !== 'mongo') assert.equal(row.Image, 'globalcrm-rehearsal-' + (service === 'worker' ? 'server' : service) + ':' + tag);
      return [service, row.ID];
    });
  }
  const initial = identities();
  record('start', { run, tag, environment, containers: initial, durationMs: duration });
  console.log(JSON.stringify({ run, log, started: new Date(started).toISOString() }));
  let previous = started;
  let batches = 0;
  let verified = 0;
  let largestGapMs = 0;
  let pending;
  let session;
  for (let sample = 0; ; sample++) {
    const time = Date.now();
    largestGapMs = Math.max(largestGapMs, time - previous);
    assert(time >= previous && largestGapMs < 2.5 * minute, 'gap in continuous observation');
    previous = time;
    const response = await fetch(`http://127.0.0.1:${environments[environment].port}/api/health/ready`, { redirect: 'error', signal: AbortSignal.timeout(8000) });
    assert.equal(response.status, 200);
    record('ready', { sample, latencyMs: Date.now() - time });
    if (pending && time >= pending.scheduledEpochMs + 2 * minute) {
      const checked = workload(['verify', pending.runId, 'sent']);
      assert.equal(checked.differences, 0);
      record('reconciled', { runId: pending.runId, ...checked });
      verified++;
      pending = undefined;
    }
    if (time >= started + duration) break;
    if (sample % 10 === 0 && started + duration - time > 5 * minute) {
      assert(!pending, 'previous batch still pending');
      assert.deepEqual(identities(), initial, 'candidate identity changed');
      const resources = services.map(service => {
        const [memoryBytes, cpuUsec, oomKills] = docker(['exec', '-T', service, 'sh', '-ec',
          "cat /sys/fs/cgroup/memory.current; awk '/^usage_usec /{print $2}' /sys/fs/cgroup/cpu.stat; awk '/^oom_kill /{print $2}' /sys/fs/cgroup/memory.events"])
          .split(/\s+/).map(Number);
        assert(Number.isFinite(memoryBytes) && memoryBytes > 0 && Number.isFinite(cpuUsec));
        assert.equal(oomKills, 0, service + ' OOM count');
        return { service, memoryBytes, cpuUsec, oomKills };
      });
      record('resources', { resources });
      // A representative operator keeps one CRM session across batches.
      if (session) await session.request('POST', '/auth/refresh', 200, {});
      else session = await connect(environment);
      pending = await writeBatch(60, session);
      record('written', pending);
      const queued = workload(['verify', pending.runId, 'scheduled']);
      assert.equal(queued.differences, 0);
      batches++;
    }
    await delay(Math.max(0, started + (sample + 1) * minute - Date.now()));
  }
  assert.equal(batches, 144);
  assert.equal(verified, batches);
  assert.deepEqual(identities(), initial);
  record('complete', { elapsedMs: Date.now() - started, batches, verified, largestGapMs });
}
main().catch(error => {
  record('failed', { reason: error.message });
  console.error(error.message);
  process.exitCode = 1;
});
