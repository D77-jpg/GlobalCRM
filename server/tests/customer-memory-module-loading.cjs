const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const orders = [
  ['../deal-briefing-worker', '../deal-briefing.service', 'tool-registry'],
  ['tool-registry', '../deal-briefing.service', '../deal-briefing-worker'],
  ['customer-memory-source', 'controlled-sales-actions', 'customer-memory-extraction'],
  ['controlled-sales-actions', 'customer-memory-extraction', 'customer-memory-source'],
  ['customer-memory-extraction', 'customer-memory-source', 'controlled-sales-actions'],
  ['customer-memory-automation-worker', 'customer-memory-automation.service', 'customer-memory-extraction'],
  ['customer-memory-automation.service', 'customer-memory-automation-worker', 'controlled-sales-actions'],
  ['controlled-chat', 'tool-registry', 'controlled-sales-actions'],
  ['controlled-sales-actions', 'tool-registry', 'controlled-chat'],
  ['tool-registry', 'controlled-chat', 'controlled-sales-actions'],
  ['../inbound-reply-strategies.service', 'tool-registry', 'controlled-sales-actions'],
  ['tool-registry', '../inbound-reply-strategies.service', 'controlled-chat'],
  ['rfq-context', 'tool-registry', 'controlled-chat'],
  ['tool-registry', 'rfq-context', 'quotation-context'],
];
for (const order of orders) {
  const source = `const assert=require('node:assert/strict');for(const name of ${JSON.stringify(order)})require('./dist/services/agent/'+name);const {controlledSalesActionInput}=require('./dist/services/agent/controlled-sales-actions');assert(controlledSalesActionInput.safeParse({kind:'memory',customerId:'111111111111111111111111',sourceId:'222222222222222222222222',sourceKind:'mail',requestKey:'load-order-test-request',field:'target_price_band',value:'Fictional target',expectedVersion:0}).success);assert.equal(require('./dist/config/env').default.AI_MEMORY_EXTRACTION_ENABLED,false);const worker=require('./dist/services/agent/customer-memory-automation-worker');assert.equal(typeof worker.startCustomerMemoryAutomationWorker,'function');const {CustomerMemoryAutomation,CustomerMemoryJob}=require('./dist/models/CustomerMemoryAutomation');assert(CustomerMemoryAutomation.schema.path('organizationId'));assert(CustomerMemoryJob.schema.path('organizationId'));assert(require('./dist/migrations/registry').migrations.some(m=>m.id==='20261201-035-customer-memory-automation'));worker.runCustomerMemoryAutomationCycle().then(r=>assert.equal(r,false)).catch(()=>process.exitCode=1);`;
  const result = spawnSync(process.execPath, ['--require', path.join(__dirname, 'isolated-env.cjs'),
    '--require', path.join(__dirname, 'os-user-info.cjs'), '-e', source], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, NODE_ENV: 'test', AI_PROVIDER: 'mock', AI_MEMORY_EXTRACTION_ENABLED: 'false', AI_CONTROLLED_CHAT_ENABLED: 'false',
      JWT_SECRET: 'memory-load-order-isolated-only-secret', ADMIN_PASSWORD: 'memory-load-order-isolated-only-password' },
  });
  assert.equal(result.status, 0, `CommonJS load order failed: ${order.join(' -> ')}`);
}
console.log(JSON.stringify({ commonJsLoadOrders: orders.length, passed: true, databaseAccess: false, modelCalls: 0 }));
