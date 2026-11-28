const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { compose } = require('./rehearsal-compose.cjs');
const { connect } = require('./rehearsal-smoke.cjs');

const [tag, command, argument] = process.argv.slice(2);
const output = path.resolve(__dirname, '../tmp/upgrade-rehearsal');

// Age the synthetic cadences in the local replica set and exercise a real
// transaction abort after the customer's update but before its event write.
async function prepareFixtures(projectId, cases) {
  const assert = require('node:assert/strict');
  const mongoose = require('mongoose');
  const uri = new URL(process.env.MONGODB_URI);
  assert.equal(process.env.APP_ENV, 'staging');
  assert.equal(uri.hostname, 'mongo');
  assert.equal(uri.pathname, '/cdlm_upgrade_stage');
  await mongoose.connect(uri.href, { autoIndex: false });
  try {
    const { Customer, CustomerEvent } = require('./dist/models');
    const { syncOutreachFollowUps } = require('./dist/services/outreach-followup.service');
    const due = new Date(Date.now() - 86_400_000);
    const sent = new Date(Date.now() - 15 * 86_400_000);
    for (const row of cases) {
      const result = await Customer.updateOne({ _id: row.id, projectId }, { $set: {
        status: row.key === 'quote' ? 'quoting' : 'contacted',
        outreachStep: 3, outreachLastAt: sent,
        nextFollowUpAt: row.manualDate ? new Date(row.manualDate) : due,
      } });
      assert.equal(result.modifiedCount, 1);
    }
    const faultId = cases.find(row => row.key === 'fault').id;
    const original = CustomerEvent.create;
    CustomerEvent.create = function (records, ...args) {
      if (Array.isArray(records) && records.some(event => String(event.customerId) === faultId)) {
        throw new Error('fixture timeline insert failure');
      }
      return original.call(this, records, ...args);
    };
    try {
      await assert.rejects(syncOutreachFollowUps(projectId), /fixture timeline insert failure/);
    } finally {
      CustomerEvent.create = original;
    }
    const customer = await Customer.findOne({ _id: faultId, projectId }).lean();
    assert.equal(customer?.status, 'contacted');
    assert.equal(await CustomerEvent.countDocuments({ customerId: faultId, projectId, toStatus: 'lost' }), 0);
    console.log('Replica-set transaction aborted without a partial status change.');
  } finally {
    await mongoose.disconnect();
  }
}

async function verify(request, cases) {
  for (const row of cases) {
    const customer = await request('GET', `/customers/${row.id}`, 200);
    assert.equal(customer.status, row.status, row.key);
    assert.equal(customer.ownerId ?? customer.owner?.id ?? null, row.ownerId ?? null);
    if (row.manualDate) assert.equal(customer.nextFollowUpAt, row.manualDate);
    const timeline = await request('GET', `/customers/${row.id}/timeline`, 200);
    const transitions = timeline.items.filter(item => item.type === 'status_changed');
    assert.equal(transitions.filter(item => item.statusChange?.to === 'lost').length, row.status === 'lost' ? 1 : 0);
    if (row.status === 'replied') {
      assert.equal(transitions.filter(item => item.statusChange?.to === 'replied').length, 1);
    }
    if (row.quoteId) {
      const quote = await request('GET', `/quotations/${row.quoteId}`, 200);
      assert.equal(quote.quotationNo, row.quoteNo);
      assert.equal(quote.customerId, row.id);
      assert.equal(quote.totalAmount, 625);
    }
  }
}

async function main() {
  assert.match(tag ?? '', /^[a-z0-9][a-z0-9.-]{0,79}$/);
  const { request, project } = await connect('staging');
  if (command === 'verify') {
    assert.match(argument ?? '', /^[0-9a-f-]{36}$/);
    const cases = JSON.parse(fs.readFileSync(path.join(output, `outreach-${argument}.json`), 'utf8'));
    await verify(request, cases);
    console.log(JSON.stringify({ runId: argument, cases: cases.length, differences: 0 }));
    return;
  }
  assert.equal(command, 'run', 'Usage: rehearsal-outreach.cjs <tag> run | verify <run-id>');
  const runId = randomUUID();
  const cases = [
    { key: 'silent', status: 'lost' }, { key: 'fault', status: 'lost' },
    { key: 'quote', status: 'quoting' }, { key: 'reply', status: 'replied' },
    { key: 'manual', status: 'replied', manualDate: new Date(Date.now() + 86_400_000).toISOString() },
    { key: 'manual-no-reply', status: 'contacted', manualDate: new Date(Date.now() - 86_400_000).toISOString() },
  ];
  for (const row of cases) {
    const customer = await request('POST', '/customers', 201, {
      name: 'Fictional cadence buyer', email: `cadence-${row.key}-${runId}@example.test`,
    });
    row.id = customer.id;
    row.ownerId = customer.ownerId ?? customer.owner?.id ?? null;
    if (row.key === 'quote') {
      const quote = await request('POST', `/customers/${row.id}/quotations`, 201, {
        title: 'Fictional existing quotation', currency: 'USD', markCustomerAsQuoting: true,
        items: [{ productName: 'Fixture SKU', quantity: 500, unitPrice: 1.25 }],
      });
      row.quoteId = quote.id;
      row.quoteNo = quote.quotationNo;
    }
    if (row.manualDate) {
      await request('POST', `/customers/${row.id}/follow-ups`, 201, {
        method: 'phone', result: row.key === 'manual' ? 'interested' : 'no_reply',
        content: 'Fictional sales follow-up.', nextFollowUpAt: row.manualDate,
      });
    }
    if (row.key === 'reply' || row.key === 'silent') {
      const phone = (row.key === 'reply' ? '15551' : '15552') + runId.replace(/\D/g, '').slice(0, 8);
      const { conversation } = await request('POST', '/channels/conversations', 201, {
        channel: 'whatsapp', customerId: row.id, externalContactId: phone,
      });
      assert.equal(conversation.customerId, row.id);
      await request('POST', `/channels/conversations/${conversation.id}/messages`, 201, {
        direction: row.key === 'reply' ? 'inbound' : 'outbound',
        text: 'Fictional channel message.', autoTranslate: false,
      });
    }
  }
  fs.writeFileSync(path.join(output, `outreach-${runId}.json`), JSON.stringify(cases), { flag: 'wx', mode: 0o600 });
  const result = compose('staging', tag, ['exec', '-T', 'server', 'node', '-'], {
    input: `(${prepareFixtures.toString()})(${JSON.stringify(project)},${JSON.stringify(cases)}).catch(error => { console.error(error.message); process.exitCode = 1; })`,
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  assert.equal(result.status, 0, 'replica-set fault scenario');
  await Promise.all(Array.from({ length: 2 }, () => request('GET', '/mail/outreach-followups', 200)));
  await verify(request, cases);
  console.log(JSON.stringify({ runId, cases: cases.length, differences: 0 }));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
