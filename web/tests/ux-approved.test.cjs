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
