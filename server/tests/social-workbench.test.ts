import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { inquiryFixture } from './fixtures/integration-inquiry';

let f: Awaited<ReturnType<typeof inquiryFixture>>;
let alice: any;
let bob: any;
let aliceCustomer: any;
let config: any;

async function req(method: string, path: string, body?: unknown, user = alice, pid?: string) {
  const response = await fetch(`${f.base}/api/social-workbench${path}`, {
    method,
    headers: f.headers(f.tokenFor(user), pid ?? f.project.id),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, ...(await response.json()) };
}

before(async () => {
  f = await inquiryFixture();
  [alice, bob] = await f.asA(() =>
    f.m.User.create(
      ['alice', 'bob'].map((name) => ({
        organizationId: f.org._id,
        username: `fictional-social-${name}`,
        displayName: name,
        role: 'user',
        passwordHash: 'Fictional only',
        projectIds: [f.project._id, f.another._id],
      })),
    ),
  );
  const { OutreachAutomationConfig: Config, OutreachAutomationEnrollment: Enrollment } = await import(
    '../src/models/OutreachAutomation'
  );
  await Promise.all([Config.init(), Enrollment.init()]);
  config = await f.asA(() =>
    Config.create({
      projectId: f.project._id,
      userId: alice._id,
      actorRole: 'user',
      enabled: false,
      dailyLimit: 15,
      timezone: 'Asia/Shanghai',
    }),
  );
  aliceCustomer = await f.asA(() =>
    f.m.Customer.create({
      projectId: f.project._id,
      ownerId: alice._id,
      name: 'Emma Lindqvist',
      company: 'Nordic Bloom AB',
      email: 'emma@nordic-bloom.example',
      phone: '+46 70 842 1190',
      whatsapp: '+46708421190',
      country: 'Sweden',
      grade: 'A',
      source: 'manual',
      status: 'contacted',
      interestedProducts: 'Organic cotton tote bags',
    }),
  );
  await f.asA(() =>
    Enrollment.create({
      projectId: f.project._id,
      campaignId: config._id,
      userId: alice._id,
      customerId: aliceCustomer._id,
      status: 'active',
      currentStep: 1,
      nextRunAt: new Date(),
    }),
  );
});

after(async () => {
  await f?.cleanup();
});

test('social-workbench matches customer by phone/name, binds contact, syncs follow-up & pauses auto-outreach with strict RBAC', async () => {
  // 1. Phone digit matching works even with spaces/hyphens
  const matched = await req('GET', '/match?phone=%2B46-70-842-1190&platform=whatsapp');
  assert.equal(matched.status, 200);
  assert.equal(matched.data.matched?.id, aliceCustomer.id);
  assert.equal(matched.data.matched?.autoProgress?.currentStep, 1);

  // 2. RBAC: Bob cannot match, view, bind, or sync Alice's customer
  const bobMatch = await req('GET', '/match?phone=%2B46708421190', undefined, bob);
  assert.equal(bobMatch.status, 200);
  assert.equal(bobMatch.data.matched, null);
  assert.equal((await req('GET', `/customers/${aliceCustomer.id}`, undefined, bob)).status, 404);
  assert.equal(
    (await req('POST', '/bind-contact', { customerId: aliceCustomer.id, platform: 'instagram', value: '@nordicbloom' }, bob)).status,
    404,
  );
  assert.equal(
    (
      await req(
        'POST',
        '/sync-followup',
        { customerId: aliceCustomer.id, platform: 'whatsapp', result: 'replied', content: 'Unauthorized' },
        bob,
      )
    ).status,
    404,
  );

  // 3. Project boundary: wrong project returns 404
  assert.equal((await req('GET', `/customers/${aliceCustomer.id}`, undefined, alice, f.another.id)).status, 404);

  // 4. Bind Instagram handle & match by handle
  const bound = await req('POST', '/bind-contact', {
    customerId: aliceCustomer.id,
    platform: 'instagram',
    value: '@nordicbloom_se',
  });
  assert.equal(bound.status, 200);
  assert.equal(bound.data.instagram, '@nordicbloom_se');

  const handleMatch = await req('GET', '/match?handle=@nordicbloom_se&platform=instagram');
  assert.equal(handleMatch.status, 200);
  assert.equal(handleMatch.data.matched?.id, aliceCustomer.id);

  // 5. Sync follow-up with pauseAutoOutreach=true persists FollowUp & pauses active enrollment
  const synced = await req('POST', '/sync-followup', {
    customerId: aliceCustomer.id,
    platform: 'whatsapp',
    result: 'interested',
    content: '客户询问有机棉袋 GOTS 认证及 1000 个起订价格',
    pauseAutoOutreach: true,
    focusTags: ['支持小单试销', '环保与品质认证'],
  });
  assert.equal(synced.status, 200);
  assert.equal(synced.data.pausedEnrollments, 1);
  assert.equal(synced.data.customer.autoProgress.paused, true);
  assert.ok(synced.data.customer.focusTags.includes('环保与品质认证'));
  assert.equal(synced.data.customer.recentFollowUps.length, 1);
  assert.ok(synced.data.customer.recentFollowUps[0].content.startsWith('【WhatsApp】'));

  // 6. Translate short-circuits pure Chinese to zh without hitting external model
  const tr = await req('POST', '/translate', { text: '好的，明天发您报价单', targetLang: 'zh' });
  assert.equal(tr.status, 200);
  assert.equal(tr.data.translated, '好的，明天发您报价单');
  assert.equal(tr.data.skipped, true);
});
