import test from 'node:test';
import assert from 'node:assert/strict';
import { assertAutomaticDraftCanSend } from '../src/services/letter.service';
import { OutreachAutomationConfig } from '../src/models/OutreachAutomation';
import type { DevelopmentLetterDocument } from '../src/models';
import type { AuthUser } from '../src/types/express';

const dummyActor = {
  id: '000000000000000000000001',
  orgId: '000000000000000000000002',
  projectId: '000000000000000000000003',
  role: 'user',
  email: 'sales@example.test',
  name: 'Sales Tester',
} as unknown as AuthUser;

test('v3.2: human-approved outreach drafts bypass stale knowledge/bodyHash nits while keeping placeholder & empty-body redlines', async () => {
  const approvedDraft = {
    subject: 'Custom Velvet Pouch Packaging Sample',
    contentText: 'Hi Alex,\n\nWe manufacture custom velvet drawstring pouches with gold hardware.\n\nBest regards,\nGenesis Bags',
    review: { decision: 'approved', at: new Date(), by: dummyActor.id },
    knowledgeReview: undefined,
  } as unknown as DevelopmentLetterDocument;

  await assert.doesNotReject(async () => {
    await assertAutomaticDraftCanSend(approvedDraft, dummyActor);
  });

  const placeholderDraft = {
    subject: 'Custom Velvet Pouch Packaging Sample',
    contentText: 'Hi {{customerName}}, we can help with your pouches.',
    review: { decision: 'approved', at: new Date(), by: dummyActor.id },
  } as unknown as DevelopmentLetterDocument;

  await assert.rejects(
    async () => {
      await assertAutomaticDraftCanSend(placeholderDraft, dummyActor);
    },
    /占位符|不完整/,
  );

  const emptyDraft = {
    subject: '   ',
    contentText: 'Hi Alex',
    review: { decision: 'approved', at: new Date(), by: dummyActor.id },
  } as unknown as DevelopmentLetterDocument;

  await assert.rejects(
    async () => {
      await assertAutomaticDraftCanSend(emptyDraft, dummyActor);
    },
    /占位符|不完整/,
  );
});

test('v3.2: OutreachAutomationConfig defaults enable auto-pull from prospects with score threshold 60', () => {
  const doc = new OutreachAutomationConfig({
    projectId: '000000000000000000000003',
    userId: '000000000000000001',
    name: 'Test Live Pipeline',
  });
  assert.equal(doc.autoPullFromProspects, true);
  assert.equal(doc.autoPullMinScore, 60);
});

test('v3.2.1: assertAutomaticDraftCanSend enforces rejected & conflict redlines clearly', async () => {
  const rejectedDraft = {
    subject: 'Custom Packaging Proposal',
    contentText: 'Hi Alex, we produce rigid gift boxes.',
    review: { decision: 'rejected', at: new Date(), by: dummyActor.id },
  } as unknown as DevelopmentLetterDocument;

  await assert.rejects(
    async () => {
      await assertAutomaticDraftCanSend(rejectedDraft, dummyActor);
    },
    /不通过/,
  );

  const conflictDraft = {
    subject: 'Custom Packaging Proposal',
    contentText: 'Hi Alex, we produce rigid gift boxes.',
    knowledgeReview: {
      status: 'conflict',
      issues: [],
      claims: [],
      sources: [],
      factAudit: { contract: 's4.1', mode: 'semantic', attempts: 1, checks: [], facts: [] },
    },
  } as unknown as DevelopmentLetterDocument;

  await assert.rejects(
    async () => {
      await assertAutomaticDraftCanSend(conflictDraft, dummyActor);
    },
    /冲突/,
  );
});
