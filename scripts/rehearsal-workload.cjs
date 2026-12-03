const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { compose, environments } = require('./rehearsal-compose.cjs');
const { connect } = require('./rehearsal-smoke.cjs');

const selected = ['--development', '--candidate', '--model-check'].includes(process.argv[2]);
const environment = selected ? process.argv[2].slice(2) : 'staging';
const [tag, command, argument, expected] = process.argv.slice(selected ? 3 : 2);
const output = path.resolve(__dirname, '../tmp/upgrade-rehearsal');

// Executed inside the selected rehearsal stack. Check both the stack and its exact fixture database.
async function database(op, input, environment, dbName) {
  const assert = require('node:assert/strict');
  const { createHash } = require('node:crypto');
  const mongoose = require('mongoose');
  const uri = new URL(process.env.MONGODB_URI);
  assert.equal(process.env.APP_ENV, environment);
  assert.equal(uri.hostname, 'mongo');
  assert.equal(uri.pathname, '/' + dbName);
  await mongoose.connect(uri.href, { autoIndex: false });
  const db = mongoose.connection.db;
  const oid = id => new mongoose.Types.ObjectId(id);
  try {
    if (op === 'seed') {
      const slugs = ['genesis-bags', 'ironhue', 'velaturo'];
      const projects = await db.collection('projects').find({ slug: { $in: slugs } }).toArray();
      assert.equal(projects.length, slugs.length);
      const now = new Date('2026-10-01T00:00:00Z');
      const totals = {};
      for (const project of projects) {
        const scope = { projectId: project._id, organizationId: project.organizationId };
        assert.ok(scope.organizationId);
        const owner = await db.collection('users').findOne({ role: 'admin', organizationId: scope.organizationId });
        assert.ok(owner);
        const fixtureId = (kind, row) => oid(createHash('sha256').update(`scale-v1:${project.slug}:${kind}:${row}`).digest('hex').slice(0, 24));
        for (let offset = 0; offset < input; offset += 500) {
          const rows = { customers: [], quotations: [], developmentletters: [], followups: [] };
          function add(collection, id, fields) {
            rows[collection].push({ updateOne: {
              filter: { _id: id, ...scope },
              update: { $setOnInsert: { ...scope, ...fields, createdAt: now, updatedAt: now } },
              upsert: true,
            } });
          }
          for (let index = offset; index < Math.min(input, offset + 500); index++) {
            const customerId = fixtureId('customer', index);
            const email = `volume-${project.slug}-${index}@example.test`;
            add('customers', customerId, {
              ownerId: owner._id, name: `Rehearsal buyer ${index}`, email,
              company: `Fictional Trading ${Math.floor(index / 3)}`, tags: ['rehearsal-volume'], source: 'manual',
              status: ['pending', 'contacted', 'replied', 'quoting'][index % 4], letterCount: 1,
            });
            add('developmentletters', fixtureId('letter', index), {
              customerId, recipientEmail: email, sentBy: owner._id, status: 'sent', channel: 'mock', sentAt: now,
              subject: 'Historical rehearsal correspondence', content: '<p>Fictional historical content</p>',
              contentText: 'Fictional historical content', messageId: `<volume-${project.slug}-${index}@example.test>`,
            });
            add('followups', fixtureId('followup', index), {
              customerId, userId: owner._id, type: 'note', content: 'Fictional follow-up',
            });
            if (index % 3 === 0) add('quotations', fixtureId('quotation', index), {
              customerId, createdBy: owner._id, title: 'Historical rehearsal quote',
              quotationNo: `REHEARSAL-${project.slug.toUpperCase()}-${index}`, status: 'draft', currency: 'USD',
              items: [{ productName: 'Fixture SKU', quantity: 500, unitPrice: 1.25, amount: 625 }],
              totalAmount: 625, grandTotal: 625,
            });
          }
          for (const [collection, writes] of Object.entries(rows)) {
            if (!writes.length) continue;
            const result = await db.collection(collection).bulkWrite(writes, { ordered: false });
            const total = totals[collection] ?? { new: 0, existing: 0 };
            total.new += result.upsertedCount;
            total.existing += result.matchedCount;
            totals[collection] = total;
          }
        }
      }
      console.log(JSON.stringify({ projects: projects.length, customersPerProject: input, totals }));
      return;
    }
    const { projectId, customers, inquiries, mail, status } = input;
    const scope = { projectId: oid(projectId) };
    const project = await db.collection('projects').findOne({ _id: scope.projectId });
    scope.organizationId = project.organizationId;
    for (const row of customers) {
      const matches = await db.collection('customers').find({ ...scope, email: row.email }).toArray();
      assert.equal(matches.length, 1, 'customer receipt count');
      assert.equal(String(matches[0]._id), row.customerId);
      const quotation = await db.collection('quotations').findOne({ ...scope, _id: oid(row.quotationId) });
      assert.ok(quotation);
      assert.equal(quotation.quotationNo, row.quotationNo);
      assert.equal(String(quotation.customerId), row.customerId);
      assert.equal(quotation.currency, 'USD');
      assert.equal(quotation.totalAmount, 625);
    }
    for (const row of inquiries) {
      const matches = await db.collection('integrationinquiries').find({
        ...scope, sourceSystem: 'globalsite', externalInquiryId: row.externalId,
      }).project({ _id: 1, customerId: 1, notifyUserIds: 1 }).toArray();
      assert.equal(matches.length, 1, 'inquiry receipt count');
      assert.equal(String(matches[0]._id), row.inquiryId);
      assert.equal(String(matches[0].customerId), row.customerId);
      assert.ok(matches[0].notifyUserIds.length > 0);
      assert.ok(await db.collection('customers').findOne({ ...scope, _id: oid(row.customerId) }));
    }
    for (const row of mail) {
      const matches = await db.collection('developmentletters').find({ ...scope, messageId: row.messageId }).toArray();
      assert.equal(matches.length, 1, 'mail receipt count');
      assert.equal(String(matches[0]._id), row.id);
      assert.equal(String(matches[0].customerId), row.customerId);
      assert.equal(matches[0].channel, 'mock');
      assert.equal(matches[0].status, status);
      assert.equal(matches[0].attempts, status === 'sent' ? 1 : 0);
    }
    console.log(JSON.stringify({ customers: customers.length, quotations: customers.length, inquiries: inquiries.length, mail: mail.length, mailStatus: status, differences: 0 }));
  } finally {
    await mongoose.disconnect();
  }
}

function onDatabase(op, input) {
  const args = [op, input, environments[environment].appEnv ?? environment, environments[environment].db];
  const result = compose(environment, tag, ['exec', '-T', 'server', 'node', '-'], {
    input: `(${database.toString()})(...${JSON.stringify(args)}).catch(error => { console.error(error.message); process.exitCode = 1; })`,
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  assert.equal(result.status, 0, environment + ' database check');
}

function percentile(samples, portion) {
  const sorted = samples.toSorted((a, b) => a - b);
  return Math.round(sorted[Math.ceil(sorted.length * portion) - 1]);
}

async function run(scheduledSeconds, { request, origin, project }) {
  const runId = randomUUID();
  const receipts = { projectId: project, customers: [], inquiries: [], mail: [] };
  const latencies = [];
  const scheduledAt = new Date(Date.now() + scheduledSeconds * 1000).toISOString();
  const credentials = '/projects/integrations/credentials';
  const issued = await request('POST', credentials, 201, { name: 'Fictional workload credential', scopes: ['inquiries:write'] });
  async function submit(payload, key) {
    const start = performance.now();
    const response = await fetch(origin + '/api/integrations/v1/inquiries', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: {
        authorization: `Bearer ${issued.token}`, 'x-project-id': project,
        'idempotency-key': key, 'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    assert.equal(response.status, 201, 'C3 inquiry HTTP');
    const { data } = await response.json();
    latencies.push(performance.now() - start);
    return data;
  }
  try {
    for (let wave = 0; wave < 4; wave++) {
      const operations = [];
      for (let row = 0; row < 6; row++) {
        const id = `${runId}-${wave}-${row}`;
        operations.push((async () => {
          const email = `buyer-${id}@example.test`;
          const customer = await request('POST', '/customers', 201, { name: 'Fictional workload buyer', email });
          const quote = await request('POST', `/customers/${customer.id}/quotations`, 201, {
            title: 'Workload rehearsal quote', currency: 'USD',
            items: [{ productName: 'Rehearsal SKU', quantity: 500, unitPrice: 1.25 }],
          });
          receipts.customers.push({ email, customerId: customer.id, quotationId: quote.id, quotationNo: quote.quotationNo });
          if (row < 2) {
            const { letter } = await request('POST', `/customers/${customer.id}/letters`, 201, {
              subject: 'Scheduled fictional correspondence', content: '<p>Fictional rehearsal body</p>',
              scheduledAt, requestKey: id,
            });
            assert.equal(letter.status, 'scheduled');
            assert.ok(letter.messageId);
            receipts.mail.push({ id: letter.id, customerId: customer.id, messageId: letter.messageId });
          }
        })());
        if (row >= 4) continue;
        operations.push((async () => {
          const payload = {
            schemaVersion: '1.0', sourceSystem: 'globalsite', externalInquiryId: id,
            site: { id: 'fictional-workload', name: 'Fictional Workload' }, submittedAt: new Date().toISOString(),
            contact: { name: 'Fictional inquiry', email: `rfq@${id}.example.test`, phone: '', company: 'Fictional Inquiry', country: 'Germany' },
            products: [], quantity: 500, message: 'Fictional request for quotation.', attachments: [],
            source: {
              pageUrl: 'https://example.test/rfq', referrer: null, device: 'desktop', firstVisitAt: null,
              utm: { source: null, medium: null, campaign: null, term: null, content: null },
            },
            spamScore: 0,
          };
          const [first, duplicate] = await Promise.all([submit(payload, id), submit(payload, id)]);
          const replay = await submit(payload, randomUUID());
          assert.deepEqual(duplicate, first);
          assert.deepEqual(replay, first);
          receipts.inquiries.push({ externalId: id, inquiryId: first.inquiryId, customerId: first.customerId });
        })());
      }
      const results = await Promise.allSettled(operations);
      const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
      if (errors.length) throw new AggregateError(errors, errors.map(error => error.message).join(' | '));
    }
    const unseen = await request('GET', '/globalsite-inquiries/notifications', 200);
    assert.ok(unseen.count >= receipts.inquiries.length, 'unread inquiry count must include this batch');
    // The top-bar preview holds twenty rows, including other concurrent batches.
    for (const row of receipts.inquiries) {
      const inbox = await request('GET', `/globalsite-inquiries?customerId=${row.customerId}`, 200);
      assert.equal(inbox.items.filter(item => item.id === row.inquiryId && item.read === false).length, 1);
    }
    return {
      runId, scheduledAt, scheduledEpochMs: Date.parse(scheduledAt),
      customers: receipts.customers.length, inquiries: receipts.inquiries.length, mail: receipts.mail.length,
      inquiryRequests: latencies.length, inquiryP95ms: percentile(latencies, 0.95),
    };
  } finally {
    fs.writeFileSync(path.join(output, `receipts-${runId}.json`), JSON.stringify(receipts), { flag: 'wx', mode: 0o600 });
    await request('POST', `${credentials}/${issued.credential.id}/revoke`, 200, {});
  }
}

async function main() {
  assert.match(tag ?? '', /^[a-z0-9][a-z0-9.-]{0,79}$/);
  if (command === 'seed') {
    const rows = Number(argument ?? 10000);
    assert.ok(Number.isSafeInteger(rows) && rows > 0 && rows <= 100000);
    onDatabase('seed', rows);
  } else if (command === 'run') {
    const seconds = Number(argument ?? 180);
    assert.ok(Number.isSafeInteger(seconds) && seconds >= 30 && seconds <= 900);
    console.log(JSON.stringify(await run(seconds, await connect(environment))));
  } else {
    assert.ok(command === 'verify' && /^[0-9a-f-]{36}$/.test(argument ?? '') && ['scheduled', 'sent'].includes(expected),
      'Usage: rehearsal-workload.cjs <tag> seed [customers-per-project] | run [schedule-seconds] | verify <run-id> <scheduled|sent>');
    const data = JSON.parse(fs.readFileSync(path.join(output, `receipts-${argument}.json`), 'utf8'));
    assert.equal(data.customers.length, 24);
    assert.equal(data.inquiries.length, 16);
    assert.equal(data.mail.length, 8);
    onDatabase('verify', { ...data, status: expected });
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { run };
