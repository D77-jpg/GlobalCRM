import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test'; process.env.AI_PROVIDER = 'mock'; process.env.MAIL_TRANSPORT = 'mock';
process.env.JWT_SECRET = 'comparison-attachment-isolated-fictional-only';
process.env.ADMIN_PASSWORD = 'comparison-attachment-isolated-admin-only';
let memory: MongoMemoryReplSet;
let actor: import('../src/types/express').AuthUser;
let models: typeof import('../src/models');
let run: typeof import('../src/models/tenant-context').runWithTenant;

before(async () => {
  assert(process.env.KNOWLEDGE_PYTHON && process.env.KNOWLEDGE_TOKENIZER_DIR, 'Real pinned parser and tokenizer are required for this separate attachment suite');
  memory = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: process.env.MONGOMS_VERSION ?? '7.0.14' } });
  await mongoose.connect(memory.getUri('fictional_comparison_attachments'));
  models = await import('../src/models'); ({ runWithTenant: run } = await import('../src/models/tenant-context'));
  const organization = await models.Organization.create({ name: 'Fictional attachment context', slug: 'comparison-attachment-context' });
  const project = await models.Project.create({ organizationId: organization._id, name: 'Fictional attachment project', slug: 'comparison-attachment', code: 'CTX', companyName: 'Fictional only', mailProfileKey: 'default' });
  const user = await models.User.create({ organizationId: organization._id, projectIds: [project._id], username: 'context-owner', role: 'user', passwordHash: 'not-a-real-login' });
  actor = { id: user.id, role: 'user', username: user.username, displayName: user.username, organizationId: organization.id, projectId: project.id };
});
after(async () => { await mongoose.disconnect(); await memory?.stop(); });

async function withMail(contents: string[], inspect: (mail: any) => Promise<void>) {
  const { MailMessage } = await import('../src/models/MailMessage');
  const { putObject } = await import('../src/services/storage.service');
  await run({ organizationId: actor.organizationId }, async () => {
    const id = new mongoose.Types.ObjectId().toString();
    const buyer = await models.Customer.create({ projectId: actor.projectId, ownerId: actor.id, name: 'Fictional attachment buyer', email: id + '@example.test' });
    const attachments = [];
    for (const [n, content] of contents.entries()) {
      const filename = id + '-' + n + '.txt'; const bytes = Buffer.from(content);
      await putObject(`mail/${actor.projectId}/${filename}`, bytes, 'text/plain');
      attachments.push({ name: 'Fictional limitations ' + n + '.txt', filename, size: bytes.length, contentType: 'text/plain' });
    }
    const mail = await MailMessage.create({ projectId: actor.projectId, customerId: buyer._id, mailboxUserId: actor.id, visibility: 'private', dedupKey: id, threadId: id,
      from: 'synthetic@example.test', to: ['sales@example.test'], subject: 'Fictional attachment constraints', text: 'Product: Canvas carryall\nQuantity: 600 pcs', attachments, sentAt: new Date() });
    await inspect(mail);
  });
}

test('real parser preserves constraints after the fifteenth paragraph without extending the old specification DTO', async () => {
  const tail = 'Mandatory restriction: no synthetic lining. No material or product substitutions.';
  const paragraphs = Array.from({ length: 18 }, (_, n) => `Fictional paragraph ${n + 1}: retail planning and packaging information.`);
  await withMail([paragraphs.join('\n\n') + '\n\n' + tail], async mail => {
    const { previewInboundSpecifications, loadInboundComparisonEvidence } = await import('../src/services/inbox-specification-preview.service');
    let comparison: import('../src/services/inbox-specification-preview.service').InboundComparisonEvidence | undefined;
    const preview = await previewInboundSpecifications('mail', mail.id, actor, evidence => { comparison = evidence; });
    assert(comparison?.complete, comparison?.issues.join(','));
    assert(comparison.sources.length > 16); assert(comparison.sources.some(source => source.text.includes(tail)));
    assert(preview.warnings.some(warning => warning.includes('附件页数较多')));
    assert(!JSON.stringify(preview).includes(tail), 'private full-document context must not be added to the old public extraction DTO');
    const again = await loadInboundComparisonEvidence('mail', mail.id, actor);
    assert.equal(again.fingerprint, comparison.fingerprint); assert(again.sources.some(source => source.text.includes(tail)));
  });
});

test('more than three real attachments returns incomplete context and never silently skips the last restrictions', async () => {
  await withMail(['Fictional first note.', 'Fictional second note.', 'Fictional third note.', 'No substitutes allowed in this fourth attachment.'], async mail => {
    const { loadInboundComparisonEvidence } = await import('../src/services/inbox-specification-preview.service');
    const evidence = await loadInboundComparisonEvidence('mail', mail.id, actor);
    assert.equal(evidence.complete, false); assert(evidence.issues.includes('attachment_limit'));
  });
});

test('real parser partial state is not presented as a complete buyer context', async () => {
  await withMail(['Fictional oversized paragraph. '.repeat(300) + 'No alternatives.'], async mail => {
    const { loadInboundComparisonEvidence } = await import('../src/services/inbox-specification-preview.service');
    const evidence = await loadInboundComparisonEvidence('mail', mail.id, actor);
    assert.equal(evidence.complete, false); assert(evidence.issues.includes('attachment_partial'));
    assert(evidence.sources.some(source => source.text.endsWith('No alternatives.')), 'parser text remains intact even when limits force manual review');
  });
});

test('encrypted worker attachment context is reused without putting the appendix text in its public preview', async () => {
  const tail = 'Fictional attachment privacy canary: pure linen only; no blends.';
  await withMail([tail], async mail => {
    const { getInboundSpecification, runInboundSpecificationJob } = await import('../src/services/inbox-specification-job.service');
    const { InboundSpecification } = await import('../src/models/InboundSpecification');
    const { getInboundComparisonContext } = await import('../src/services/inbound-comparison-context.service');
    const { decryptInboundContext } = await import('../src/services/credential-crypto');
    await getInboundSpecification('mail', mail.id, actor, true); await runInboundSpecificationJob();
    const job = await InboundSpecification.findOne({ sourceId: mail._id }).select('+comparisonContext');
    assert.equal(job?.status, 'ready'); assert(job.comparisonContext);
    assert(decryptInboundContext(job.comparisonContext).includes(tail));
    const before = JSON.stringify(job.toObject());
    const context = await getInboundComparisonContext('mail', mail.id, job.preview!.fingerprint, actor);
    const after = await InboundSpecification.findById(job._id).select('+comparisonContext');
    assert.equal(JSON.stringify(after?.toObject()), before, 'worker-captured evidence should be reused without rewriting or re-extracting');
    assert(context.sources.some(source => source.text.includes(tail))); assert(!JSON.stringify(job.preview).includes(tail));
  });
});
