const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const run = process.argv[2];
assert.match(run ?? '', /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
const log = path.resolve(__dirname, '../tmp/upgrade-rehearsal', 'soak-' + run + '.jsonl');
const records = fs.readFileSync(log, 'utf8').trimEnd().split(/\r?\n/).map(line => JSON.parse(line));
const [start] = records;
const last = records.at(-1);
assert.equal(start.event, 'start');
assert.equal(start.run, run);
const ready = records.filter(row => row.event === 'ready');
const written = records.filter(row => row.event === 'written');
const verified = records.filter(row => row.event === 'reconciled');
const resources = records.filter(row => row.event === 'resources');
const terminal = records.filter(row => ['complete', 'failed'].includes(row.event));
assert(terminal.length === 0 || (terminal.length === 1 && terminal[0] === last));
// Keep the journal immutable. A missing terminal record alone cannot establish liveness.
const heartbeatStale = !terminal.length && Date.now() - Date.parse(last.at) > 180_000;
const status = terminal[0]?.event ?? (heartbeatStale ? 'interrupted' : 'in-progress');
const byBatch = new Map(written.map(row => [row.runId, row]));
assert.equal(byBatch.size, written.length);
assert.equal(new Set(verified.map(row => row.runId)).size, verified.length);
const totals = { customers: 0, quotations: 0, inquiries: 0, mail: 0, inquiryRequests: 0 };
for (const row of verified) {
  const batch = byBatch.get(row.runId);
  assert(batch && row.at >= batch.at);
  assert.equal(row.mailStatus, 'sent');
  assert.equal(row.differences, 0);
  assert.equal(row.customers, batch.customers);
  assert.equal(row.quotations, batch.customers);
  assert.equal(row.inquiries, batch.inquiries);
  assert.equal(row.mail, batch.mail);
  for (const key of ['customers', 'quotations', 'inquiries', 'mail']) totals[key] += row[key];
  totals.inquiryRequests += batch.inquiryRequests;
}
let maxGapMs = 0;
for (const [index, row] of ready.entries()) {
  assert.equal(row.sample, index);
  if (index) maxGapMs = Math.max(maxGapMs, Date.parse(row.at) - Date.parse(ready[index - 1].at));
}
const memoryPeakBytes = {};
const cpu = {};
for (const sample of resources) {
  assert.deepEqual(sample.resources.map(row => row.service).sort(), ['mongo', 'server', 'web', 'worker']);
  for (const row of sample.resources) {
    assert.equal(row.oomKills, 0);
    assert(row.cpuUsec >= (cpu[row.service] ?? 0));
    cpu[row.service] = row.cpuUsec;
    memoryPeakBytes[row.service] = Math.max(memoryPeakBytes[row.service] ?? 0, row.memoryBytes);
  }
}
if (status === 'complete') {
  assert.equal(start.durationMs, 86_400_000);
  assert(last.elapsedMs >= start.durationMs);
  assert.equal(written.length, 144);
  assert.equal(resources.length, written.length);
  assert.equal(last.batches, written.length);
  assert.equal(last.verified, verified.length);
  assert.equal(verified.length, written.length);
  assert(ready.length >= 1440 && maxGapMs < 150_000 && last.largestGapMs < 150_000);
}
console.log(JSON.stringify({ run, tag: start.tag, environment: start.environment ?? 'staging', containers: start.containers, status, heartbeatStale, firstRecord: start.at, lastRecord: last.at,
  elapsedMs: last.elapsedMs, probes: ready.length, maxGapMs, written: written.length, verified: verified.length,
  totals, slowestBatchInquiryP95ms: written.length ? Math.max(...written.map(row => row.inquiryP95ms)) : null,
  resourceSamples: resources.length, memoryPeakBytes, failure: last.reason }, null, 2));
if (status === 'failed' || status === 'interrupted') process.exitCode = 1;
