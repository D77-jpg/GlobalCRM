const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const webRoot = path.resolve(__dirname, '..');

test('ux-approved zh/en dictionary keys match exactly with non-empty translations', () => {
  const src = fs.readFileSync(path.join(webRoot, 'src/i18n/ux-approved.ts'), 'utf8');
  const zhBlock = src.slice(src.indexOf('uxApprovedZh'), src.indexOf('uxApprovedEn'));
  const enBlock = src.slice(src.indexOf('uxApprovedEn'));
  const extractKeys = (block) => [...block.matchAll(/'([a-zA-Z0-9._-]+)'\s*:\s*'([^']+)'/g)].map((m) => m[1]);
  const zhKeys = extractKeys(zhBlock);
  const enKeys = extractKeys(enBlock);
  assert.ok(zhKeys.length >= 20, 'Expected at least 20 zh keys');
  assert.deepEqual(enKeys, zhKeys, 'zh and en key lists must match identically');
});

test('approved UI wiring preserves RFQ hint, dialog auto-dodge, quotation list pagination and recipient hint fix', () => {
  const customerDetail = fs.readFileSync(path.join(webRoot, 'src/pages/customer-detail.tsx'), 'utf8');
  assert.ok(customerDetail.includes('<CustomerActionHint'), 'customer-detail mounts CustomerActionHint');
  assert.ok(!customerDetail.includes('采购品类与目标数量尚未登记'), 'removed stale hardcoded RFQ-blind hint');

  const companion = fs.readFileSync(path.join(webRoot, 'src/components/agent/agent-companion.tsx'), 'utf8');
  assert.ok(companion.includes('useDialogOcclusion'), 'AgentCompanion tracks open CRM dialogs');
  assert.ok(companion.includes('companion-dodged'), 'AgentCompanion renders docked capsule when dodged');

  const quotations = fs.readFileSync(path.join(webRoot, 'src/pages/quotations.tsx'), 'utf8');
  assert.ok(quotations.includes('DataPagination'), 'quotations list uses DataPagination');
  assert.ok(quotations.includes('quotation-list-toolbar'), 'quotations list has search/status/approval toolbar');
  assert.ok(!quotations.includes('params: { limit: 50 }'), 'removed hardcoded 50-item quotation cap');

  const sendDialog = fs.readFileSync(path.join(webRoot, 'src/components/letters/send-letter-dialog.tsx'), 'utf8');
  assert.ok(sendDialog.includes("t('inbox.quotationRecipient')"), 'send-letter-dialog uses accurate quotation recipient hint');

  const channels = fs.readFileSync(path.join(webRoot, 'src/pages/channels.tsx'), 'utf8');
  assert.ok(channels.includes("usePageTitle(t('inbox.channels'))"), 'channels page sets its own browser tab title');
});

test('next-batch approved UI wiring preserves similar deals option A, memory review option A and workspace citation links option 1', () => {
  const specDialog = fs.readFileSync(path.join(webRoot, 'src/components/workbench/inbound-specifications.tsx'), 'utf8');
  assert.ok(specDialog.includes('<InboundSimilarDeals'), 'inbound-specifications mounts InboundSimilarDeals option A');

  const similarDeals = fs.readFileSync(path.join(webRoot, 'src/components/workbench/inbound-similar-deals.tsx'), 'utf8');
  assert.ok(similarDeals.includes('/similar-deals'), 'InboundSimilarDeals calls official similar-deals endpoint');
  assert.ok(similarDeals.includes('similar-deals-partial-banner'), 'InboundSimilarDeals surfaces partial coverage limit');

  const sidebar = fs.readFileSync(path.join(webRoot, 'src/components/workbench/customer-workbench-sidebar.tsx'), 'utf8');
  assert.ok(sidebar.includes('<CustomerMemoryReview'), 'customer sidebar mounts CustomerMemoryReview option A');

  const memReview = fs.readFileSync(path.join(webRoot, 'src/components/customers/customer-memory-review.tsx'), 'utf8');
  assert.ok(memReview.includes('/agent/customer-memory-automation'), 'CustomerMemoryReview reads/toggles personal automation');
  assert.ok(memReview.includes('/agent/customer-memory-jobs'), 'CustomerMemoryReview loads and submits conflict review proposals');

  const agentPanel = fs.readFileSync(path.join(webRoot, 'src/components/agent/agent-panel.tsx'), 'utf8');
  assert.ok(agentPanel.includes('onNavigateInternal='), 'AgentPanel routes internal business citations into top workspace tabs');
});

test('home dashboard option 1 mounts anchored Trade OS shell, shared AI rail and C1 15-card precision battle deck', () => {
  const dailyWork = fs.readFileSync(path.join(webRoot, 'src/pages/daily-work.tsx'), 'utf8');
  assert.ok(dailyWork.includes('<HomeViewSwitcher active="daily"'), 'daily-work mounts anchored HomeViewSwitcher');
  assert.ok(dailyWork.includes('className="dashboard-telemetry"'), 'daily-work uses unified Trade OS hairline telemetry ribbon');
  assert.ok(dailyWork.includes('data-testid="daily-battle-deck"'), 'daily-work mounts C1 15-card precision battle deck');
  assert.ok(dailyWork.includes('data-testid="daily-slot-rail"'), 'daily-work mounts 1-15 interactive sprint slot rail');
  assert.ok(dailyWork.includes('<SendLetterDialog'), 'daily-work mounts direct SendLetterDialog for precision outreach');
  assert.ok(dailyWork.includes('<EmbeddedAiDock'), 'daily-work shares anchored EmbeddedAiDock right rail');
  assert.ok(!dailyWork.includes('xl:h-[calc(100dvh-23rem)]'), 'daily-work removed forced blank-void height clamp');

  const battleCard = fs.readFileSync(path.join(webRoot, 'src/components/dashboard/daily-battle-card.tsx'), 'utf8');
  assert.ok(battleCard.includes('battle-card-coop-banner'), 'DailyBattleCard shows Auto vs Human division-of-labor banner');
  assert.ok(battleCard.includes('battle-card-mission-toolkit'), 'DailyBattleCard mounts tailored human mission toolkit');
  assert.ok(battleCard.includes('battle-card-complete-next'), 'DailyBattleCard provides complete-and-next flow');
  assert.ok(battleCard.includes('battle-card-draft-email'), 'DailyBattleCard provides bespoke email drafting');

  const dashboard = fs.readFileSync(path.join(webRoot, 'src/pages/dashboard.tsx'), 'utf8');
  assert.ok(dashboard.includes('<HomeViewSwitcher'), 'overview dashboard mounts symmetric HomeViewSwitcher for user role');
  assert.ok(dashboard.includes('useSalesWorkBadges'), 'overview dashboard syncs switcher badge counts to avoid layout shift');
  assert.ok(dashboard.includes('data-testid="dashboard-greeting-bar"'), 'overview dashboard uses refined compact greeting bar');
  assert.ok(dailyWork.includes('data-testid="dashboard-greeting-bar"'), 'daily-work uses matching compact greeting bar');

  const shared = fs.readFileSync(path.join(webRoot, 'src/components/dashboard/dashboard-shared.tsx'), 'utf8');
  assert.ok(shared.includes('xl:sticky xl:top-0'), 'EmbeddedAiDock uses sticky positioning without blank tail');

  const workspace = fs.readFileSync(path.join(webRoot, 'src/components/workspace/business-workspace.tsx'), 'utf8');
  assert.ok(workspace.includes('compactModuleTabs'), 'BusinessWorkspace compacts redundant module tabs');
  assert.ok(workspace.includes('workspace-clear-objects'), 'BusinessWorkspace offers one-click object tab cleanup');
});
