import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.AI_PROVIDER = 'mock';
process.env.MAIL_TRANSPORT = 'mock';
process.env.AI_MEMORY_EXTRACTION_ENABLED = 'true';
process.env.JWT_SECRET = 'memory-capacity-fictional-isolated-secret';
process.env.ADMIN_PASSWORD = 'memory-capacity-fictional-isolated-password';

let repl: MongoMemoryReplSet;
after(async () => { await mongoose.disconnect(); await repl?.stop(); });

test('thirty thousand owned accounts retain bounded scans, late records and revised sources without model or business writes', { timeout: 180_000 }, async () => {
  repl = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: process.env.MONGOMS_VERSION ?? '7.0.14' } });
  await mongoose.connect(repl.getUri('memory_capacity'));
  const models = await import('../src/models');
  const { MailMessage } = await import('../src/models/MailMessage');
  const { CustomerMemoryAutomation: Rule, CustomerMemoryJob: Job } = await import('../src/models/CustomerMemoryAutomation');
  const { runWithTenant } = await import('../src/models/tenant-context');
  const { saveCustomerMemoryAutomation } = await import('../src/services/agent/customer-memory-automation.service');
  const { runCustomerMemoryAutomationCycle } = await import('../src/services/agent/customer-memory-automation-worker');
  const { MockAgentProvider } = await import('../src/services/agent/mock-provider');
  await (await import('../src/migrations/035-customer-memory-automation')).customerMemoryAutomationMigration.up(mongoose.connection);
  const organization = await models.Organization.create({ name: 'Fictional capacity', slug: 'fictional-memory-capacity' });
  const project = await models.Project.create({ organizationId: organization._id, name: 'Fictional capacity', code: 'memory-capacity', slug: 'memory-capacity', companyName: 'Fictional only', mailProfileKey: 'default' });
  const owner = await models.User.create({ organizationId: organization._id, projectIds: [project._id], username: 'memory-capacity-owner', role: 'user', passwordHash: await models.hashPassword('fictional-capacity-only-password') });
  const actor = { id: owner.id, username: owner.username, displayName: 'Fictional capacity owner', role: 'user' as const, organizationId: organization.id, projectId: project.id };
  const scope = <T>(fn: () => T) => runWithTenant({ organizationId: organization.id, source: 'isolated-capacity' }, fn);
  const now = new Date(), customerIds = Array.from({ length: 30_000 }, () => new Types.ObjectId());
  for (let start = 0; start < customerIds.length; start += 1000) {
    const ids = customerIds.slice(start, start + 1000);
    await scope(() => models.Customer.insertMany(ids.map((_id, i) => ({ _id, organizationId: organization._id, projectId: project._id, ownerId: owner._id,
      name: 'Fictional buyer ' + (start + i), email: 'memory-capacity-' + (start + i) + '@example.test' }))));
    await scope(() => MailMessage.insertMany(ids.map((customerId, i) => ({ organizationId: organization._id, projectId: project._id, customerId, mailboxUserId: owner._id,
      visibility: 'project_shared', dedupKey: 'capacity-' + (start + i), threadId: 'capacity-' + (start + i), from: 'capacity-' + (start + i) + '@example.test',
      subject: 'Fictional repeated packaging requirement', text: 'For every repeat order use recyclable plain cartons.', sentAt: now }))));
  }
  await models.Customer.createIndexes(); await MailMessage.createIndexes();
  const scanMigration = (await import('../src/migrations/036-memory-mail-scan')).memoryMailScanMigration;
  await scanMigration.up(mongoose.connection); await scanMigration.up(mongoose.connection);
  const owned = await scope(() => models.Customer.distinct('_id', { organizationId: organization._id, projectId: project._id, ownerId: owner._id, archivedAt: null, publicPoolEnteredAt: null }));
  assert.equal(owned.length, 30_000);
  const filter = { organizationId: organization._id, projectId: project._id, customerId: { $in: owned }, deleted: { $ne: true },
    $or: [{ mailboxUserId: owner._id }, { visibility: 'project_shared' }] };
  const plans = [];
  // Capture server execution counters without returning an explain document
  // that repeats the 30k-account $in list across every candidate index plan.
  await mongoose.connection.db!.command({ profile: 2 });
  const sorts: Record<string, 1 | -1>[] = [{ _id: 1 }, { updatedAt: -1, _id: -1 }];
  for (const sort of sorts) {
    const rows = await MailMessage.find(filter).select('_id customerId sourceMailId').sort(sort).limit(20).maxTimeMS(5000).lean();
    assert.equal(rows.length, 20);
    const result = await mongoose.connection.db!.collection('system.profile').find({ ns: mongoose.connection.db!.databaseName + '.' + MailMessage.collection.collectionName, op: 'query', nreturned: 20 })
      .sort({ ts: -1 }).project({ nreturned: 1, docsExamined: 1, keysExamined: 1, millis: 1, planSummary: 1 }).limit(1).next();
    assert(result);
    plans.push({ sort, returned: result.nreturned, examined: result.docsExamined, keys: result.keysExamined, durationMs: result.millis, plan: result.planSummary });
  }
  await mongoose.connection.db!.command({ profile: 0 });
  assert(plans.every(plan => plan.returned === 20 && plan.examined === 20));
  assert(plans[1].plan.includes('memory_mail_recent') || plans[1].plan.includes('updatedAt'));
  await scope(() => saveCustomerMemoryAutomation({ enabled: true, expectedVersion: 0 }, actor));
  const rule = await scope(() => Rule.findOne({ userId: owner._id })); assert(rule);
  const provider = new MockAgentProvider(); provider.isAvailable = () => false;
  provider.createTurn = async () => { throw new Error('Capacity check must never call a model'); };
  const durations: number[] = [];
  async function cycle() {
    await scope(() => Rule.updateOne({ _id: rule!._id }, { $set: { scanKind: 'mail', nextScanAt: new Date(0) } }));
    const begin = performance.now();
    assert.equal(await runCustomerMemoryAutomationCycle({ automationId: rule!.id, provider }), true);
    durations.push(Math.round(performance.now() - begin));
    const fresh = await scope(() => Rule.findById(rule!._id));
    assert(!fresh!.scanLease); assert(!fresh!.lastErrorCode || fresh!.lastErrorCode === 'INTERNAL_ERROR');
  }
  await cycle(); const firstCount = await scope(() => Job.countDocuments()); assert(firstCount > 0 && firstCount <= 40);
  const primary = await scope(() => Job.findOne({ sourceKind: 'mail' })); assert(primary);
  const firstSource = await scope(() => MailMessage.findById(primary.sourceId)); assert(firstSource);
  const firstFingerprint = primary.sourceFingerprint;
  await scope(() => MailMessage.updateOne({ _id: firstSource._id }, { $set: { text: 'For every repeat order use certified recycled cartons.' } }));
  const lateId = new Types.ObjectId('000000010000000000000002');
  await scope(() => MailMessage.create({ _id: lateId, organizationId: organization._id, projectId: project._id, customerId: customerIds[0], mailboxUserId: owner._id,
    visibility: 'project_shared', dedupKey: 'capacity-late', threadId: 'capacity-late', from: 'late-capacity@example.test', subject: 'Fictional late submission',
    text: 'For all future orders use plain cartons.', sentAt: now }));
  await cycle(); await cycle();
  assert(await scope(() => Job.exists({ sourceId: firstSource._id, sourceFingerprint: { $ne: firstFingerprint } })));
  assert(await scope(() => Job.exists({ sourceId: lateId })));
  assert.equal(await scope(() => models.Customer.countDocuments()), 30_000);
  assert.equal(await scope(() => models.DevelopmentLetter.countDocuments()), 0);
  assert.equal(await scope(() => models.AgentRun.countDocuments({ kind: 'memory_extraction' })), 0);
  const jobs = await scope(() => Job.countDocuments()); assert(jobs <= 120);
  const receipt = { at: new Date().toISOString(), ownedCustomers: 30_000, inboundMessages: 30_001, cycles: durations,
    boundedCapturedJobs: jobs, lateSubmissionFound: true, revisedSourceFound: true, modelCalls: 0, externalMessages: 0, plans,
    limitation: 'Synthetic single-user owned-account stress on temporary Mongo; not multi-user production performance or real model acceptance.' };
  await mkdir('../tmp/upgrade-rehearsal', { recursive: true });
  await writeFile('../tmp/upgrade-rehearsal/memory-capacity-receipt.json', JSON.stringify(receipt, null, 2));
  console.log(JSON.stringify({ ownedCustomers: receipt.ownedCustomers, inboundMessages: receipt.inboundMessages, cycles: durations,
    examined: plans.map(plan => plan.examined), jobs, lateSubmissionFound: true, revisedSourceFound: true, modelCalls: 0 }));
});
