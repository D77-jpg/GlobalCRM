import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { createServer, type Server } from 'node:http';
import mongoose, { Types } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import type { AuthUser } from '../src/types/express';

let memory: MongoMemoryServer, http: Server, base: string;
let models: typeof import('../src/models');
let service: typeof import('../src/services/agent/agent.service');
let tools: typeof import('../src/services/agent/tool-registry');
let tenant: typeof import('../src/models/tenant-context');
let actor: AuthUser, foreignSales: AuthUser, otherProject: string, otherOrganization: string;
const password = 'synthetic-quotation-context-password';
const frontend = 'http://127.0.0.1:5187';
const own = <T>(operation: () => Promise<T>) => tenant.runWithTenant({ organizationId: actor.organizationId! }, operation);

before(async () => {
  process.env.CORS_ORIGIN = frontend;
  memory = await MongoMemoryServer.create();
  await mongoose.connect(memory.getUri('quotation_agent_only'));
  models = await import('../src/models'); tenant = await import('../src/models/tenant-context');
  const org = await (await import('../src/services/organization.service')).ensureDefaultOrganization();
  const foreignOrg = await models.Organization.create({ name: 'Synthetic other organization', slug: 'quotation-other' });
  otherOrganization = foreignOrg.id;
  await tenant.runWithTenant({ organizationId: org.id }, async () => {
    const project = await models.Project.create({ organizationId: org._id, name: 'Synthetic quote A', slug: 'quotation-a', code: 'QCA', companyName: 'Fictional A', mailProfileKey: 'fixture' });
    const second = await models.Project.create({ organizationId: org._id, name: 'Synthetic quote B', slug: 'quotation-b', code: 'QCB', companyName: 'Fictional B', mailProfileKey: 'fixture' });
    otherProject = second.id;
    const user = await models.User.create({ organizationId: org._id, username: 'quotation-context-owner', passwordHash: await models.hashPassword(password), role: 'user', projectIds: [project._id, second._id] });
    const foreign = await models.User.create({ organizationId: org._id, username: 'quotation-context-other', passwordHash: await models.hashPassword(password), role: 'user', projectIds: [project._id] });
    actor = { id: user.id, username: user.username, displayName: user.username, role: 'user', projectId: project.id, organizationId: org.id };
    foreignSales = { id: foreign.id, username: foreign.username, displayName: foreign.username, role: 'user', projectId: project.id, organizationId: org.id };
  });
  await own(async () => { await Promise.all([models.AgentSession.init(), models.AgentMessage.init(), models.AgentRun.init(), models.AgentAction.init(), models.AgentQuotaBucket.init(), models.Customer.init(), models.Quotation.init()]); });
  service = await import('../src/services/agent/agent.service'); tools = await import('../src/services/agent/tool-registry');
  http = createServer((await import('../src/app')).createApp());
  await new Promise<void>(done => http.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(http.address() as import('node:net').AddressInfo).port}`;
});

after(async () => {
  if (http) await new Promise<void>(done => http.close(() => done()));
  await mongoose.disconnect(); await memory?.stop();
});

async function fixture(projectId = actor.projectId!) {
  const tag = new Types.ObjectId().toHexString();
  const customer = await models.Customer.create({ projectId, ownerId: actor.id, name: 'Fictional quote buyer ' + tag, company: 'Fictional Quote Company', source: 'manual' });
  const quotation = await models.Quotation.create({ projectId, customerId: customer._id, createdBy: actor.id, quotationNo: 'QCTX-' + tag, title: 'Synthetic saved quote', currency: 'USD', status: 'draft', approvalStatus: 'none', version: 1,
    items: [{ productName: 'Fictional carrier', quantity: 10, unitPrice: 4.2 }, { productName: 'Fictional sleeve', quantity: 3, unitPrice: 2.1 }], totalAmount: 48.3, grandTotal: 48.3 });
  return { customer, quotation };
}

async function approvedFixture() {
  const f=await fixture();
  await models.Customer.updateOne({_id:f.customer._id},{$set:{email:`quotation-${f.customer.id}@example.test`}});
  await models.Quotation.updateOne({_id:f.quotation._id},{$set:{approvalStatus:'approved',validityDate:new Date(Date.now()+86400000)}});
  return f;
}

test('approved quote evidence binds each exact line without authorizing a different quote, customer or version', async()=>own(async()=>{
  const f=await approvedFixture();
  const {readApprovedAgentQuotation}=await import('../src/services/agent/quotation-context');
  const {collectConditionalEvidence}=await import('../src/services/agent/conditional-facts');
  const result=await readApprovedAgentQuotation(f.quotation.id,actor);
  assert.equal(String(result.attachment.quotationId),f.quotation.id);assert.equal(result.attachment.version,1);
  const context={customerId:f.customer.id,quotationId:f.quotation.id,quotationVersion:1,products:result.source.products};
  const bundle={projectId:actor.projectId!,status:'ready' as const,sources:[result.source],issues:[],topics:['price' as const],factContext:context};
  const lines=collectConditionalEvidence(bundle);
  assert.equal(lines.length,2);assert(lines.every(line=>line.status==='applicable'));
  assert.deepEqual(lines.map(line=>line.term.value),['4.2','2.1']);assert.deepEqual(lines.map(line=>line.term.scope?.quantity?.min),[10,3]);
  for(const patch of [{quotationId:new Types.ObjectId().toHexString()},{quotationVersion:2},{customerId:new Types.ObjectId().toHexString()}]){
    assert(collectConditionalEvidence(bundle,{...context,...patch}).every(line=>line.status!=='applicable'));
  }
  await assert.rejects(()=>readApprovedAgentQuotation(f.quotation.id,foreignSales));
}));

test('new quotation tasks bind their server-owned quote and retain idempotency without accepting another customer or outreach sequence',async()=>own(async()=>{
 const f=await approvedFixture(),other=await approvedFixture();
 const s=await service.createAgentSession({context:{type:'quotation',resourceId:f.quotation.id}},actor);
 const tasks=await import('../src/services/agent/task.service');
 const input={sessionId:s.id,goal:'请给当前报价准备说明邮件，不要发送',requestKey:'quote-mail-create'};
 const first=await tasks.createAgentTask(input,actor),repeat=await tasks.createAgentTask(input,actor);
 assert.equal(first.id,repeat.id);assert.equal(first.customerId,f.customer.id);assert.equal(first.sourceQuotationId,f.quotation.id);assert.equal(first.kind,'quotation_explanation');
 await assert.rejects(()=>tasks.createAgentTask({...input,requestKey:'quote-mail-wrong',customerId:other.customer.id},actor));
 await assert.rejects(()=>tasks.createAgentTask({...input,requestKey:'quote-mail-sequence',outreachStep:1},actor));
 await assert.rejects(()=>tasks.createAgentTask({...input,requestKey:'quote-mail-first',goal:'请给这个客户写第一封开发信'},actor));
 await assert.rejects(()=>tasks.createAgentTask({...input,requestKey:'quote-mail-sample',goal:'请给这个客户写样品回复邮件'},actor));
 const {AgentTask}=await import('../src/models/AgentTask');assert.equal(await AgentTask.countDocuments({sessionId:s.id}),1);
 assert.equal(await models.DevelopmentLetter.countDocuments({customerId:f.customer._id}),0);
}));

test('price edits and revoked approvals invalidate the original bound evidence and locked PDF',async()=>own(async()=>{
 const f=await approvedFixture();const {readApprovedAgentQuotation}=await import('../src/services/agent/quotation-context');
 const {auditGroundedEmail,knowledgeFreshness}=await import('../src/services/agent/knowledge-grounding');
 const {renderLockedQuotationPdf}=await import('../src/services/quotation-pdf.service');
 const initial=await readApprovedAgentQuotation(f.quotation.id,actor);
 const bundle={projectId:actor.projectId!,status:'ready' as const,sources:[initial.source],issues:[],topics:['price' as const],factContext:{customerId:f.customer.id,quotationId:f.quotation.id,quotationVersion:1,products:initial.source.products}};
 const review=auditGroundedEmail('',bundle,{taskType:'quotation_explanation',customerId:f.customer.id}).review;
 assert.equal((await knowledgeFreshness(review,actor)).changed.length,0);
 await models.Quotation.updateOne({_id:f.quotation._id},{$set:{'items.0.unitPrice':7.81},$inc:{version:1}});
 assert.equal((await knowledgeFreshness(review,actor)).changed.length,1);
 await assert.rejects(()=>renderLockedQuotationPdf({projectId:actor.projectId!,organizationId:actor.organizationId!,customerId:f.customer.id,attachment:initial.attachment}));
 const changed=await readApprovedAgentQuotation(f.quotation.id,actor);assert.equal(changed.quotation.items[0]!.unitPrice,7.81);
 await models.Quotation.updateOne({_id:f.quotation._id},{$set:{approvalStatus:'rejected'}});
 await assert.rejects(()=>readApprovedAgentQuotation(f.quotation.id,actor));
 assert.equal(await models.DevelopmentLetter.countDocuments({customerId:f.customer._id}),0);
}));

test('quotation task prepares one locked draft and never sends; a later edit blocks old draft review',async()=>own(async()=>{
 const f=await approvedFixture();const s=await service.createAgentSession({context:{type:'quotation',resourceId:f.quotation.id}},actor);
 await models.Quotation.create({projectId:actor.projectId,customerId:f.customer._id,quotationNo:'QCTX-MAIL-OTHER',title:'Unrelated accepted quotation',currency:'EUR',status:'accepted',approvalStatus:'approved',validityDate:new Date(Date.now()+86400000),items:[{productName:'Different item',quantity:700,unitPrice:119.37}]});
 const tasks=await import('../src/services/agent/task.service'),{MockAgentProvider}=await import('../src/services/agent/mock-provider');
 const task=await tasks.createAgentTask({sessionId:s.id,goal:'请给当前报价准备说明邮件，不要发送',requestKey:'quote-mail-full'},actor);
 await tasks.processAgentTask(task.id,new MockAgentProvider());
 const done=await tasks.getAgentTask(task.id,actor);assert.equal(done.status,'awaiting_review');assert(done.draftId);
 const draft=await models.DevelopmentLetter.findById(done.draftId);assert(draft);assert.equal(draft.status,'draft');
 assert.equal(String(draft.quotationAttachment?.quotationId),f.quotation.id);assert.equal(draft.quotationAttachment?.version,1);
 assert.equal(draft.agentOutreachId,undefined);assert.equal(draft.knowledgeReview?.sources.filter(source=>source.kind==='quotation').length,1);
 assert.equal(draft.knowledgeReview?.sources.find(source=>source.kind==='quotation')?.quotationId,f.quotation.id);
 assert.match(draft.contentText,/4\.2/);assert.match(draft.contentText,/2\.1/);assert.doesNotMatch(draft.contentText,/EUR|119\.37/);
 const originalBody=draft.contentText;
 await models.Quotation.updateOne({_id:f.quotation._id},{$set:{'items.0.unitPrice':8.97},$inc:{version:1}});
 const changed=await tasks.getAgentTask(task.id,actor);assert.equal(changed.needsRefresh,true);assert.equal(changed.draftId,undefined);assert.equal(changed.staleDraftId,draft.id);
 const {previewLetterQuotation}=await import('../src/services/letter.service');await assert.rejects(()=>previewLetterQuotation(draft.id,actor));
 assert.equal((await models.DevelopmentLetter.findById(draft.id))?.contentText,originalBody);
 assert.equal(await models.DevelopmentLetter.countDocuments({customerId:f.customer._id,status:{$ne:'draft'}}),0);
}));

test('model-wait quote edits fail the task without saving an obsolete draft',async()=>own(async()=>{
 const f=await approvedFixture();const s=await service.createAgentSession({context:{type:'quotation',resourceId:f.quotation.id}},actor);
 const tasks=await import('../src/services/agent/task.service'),{MockAgentProvider}=await import('../src/services/agent/mock-provider');
 const provider=new MockAgentProvider(),analyze=provider.analyzeCustomer.bind(provider);
 provider.analyzeCustomer=async request=>{const result=await analyze(request);await models.Quotation.updateOne({_id:f.quotation._id},{$set:{'items.0.unitPrice':19.21},$inc:{version:1}});return result;};
 const task=await tasks.createAgentTask({sessionId:s.id,goal:'请给当前报价准备说明邮件，不要发送',requestKey:'quote-mail-race'},actor);
 await tasks.processAgentTask(task.id,provider);assert.equal((await tasks.getAgentTask(task.id,actor)).status,'failed');
 assert.equal(await models.DevelopmentLetter.countDocuments({customerId:f.customer._id}),0);
}));

async function providerFor(quotationId: string, mutate?: () => Promise<void>) {
  const { MockAgentProvider } = await import('../src/services/agent/mock-provider');
  const provider = new MockAgentProvider(); Object.defineProperty(provider, 'name', { value: 'openai' }); let generations = 0, checks = 0;
  provider.createTurn = async request => {
    if (request.outputFormat?.type === 'json_schema' && request.outputFormat.name === 'business_answer_entailment') {
      checks++;
      const payload = JSON.parse((request.input[0]!.content as { text: string }[])[0]!.text) as { segments: { id: string }[]; evidence: { sourceId: string }[] };
      assert(payload.evidence.some(row => row.sourceId === 'crm-record:1'));
      return { text: JSON.stringify({ checks: payload.segments.map(part => ({ id: part.id, status: 'supported', sourceIds: ['crm-record:1'], reason: 'Synthetic exact quotation fields' })) }), output: [], toolCalls: [], usage: { inputTokens: 3, outputTokens: 2, totalTokens: 5 } };
    }
    generations++;
    assert.equal(request.context.type, 'quotation'); assert.equal(request.context.resourceId, quotationId);
    assert.equal(request.outputFormat?.type, 'json_schema');
    assert.equal(request.outputFormat.name, 'business_answer_plan');
    const refreshed = request.input.find(item => item.role === 'user' && typeof item.content === 'string' && item.content.startsWith('SERVER_REFRESHED_READ_DATA'));
    assert(refreshed && String(refreshed.content).includes(quotationId));
    if (mutate) await mutate();
    return { text: JSON.stringify({ blocks: [
      { kind: 'facts', entries: [{ label: '报价编号', sourceId: 'crm-record:1', path: '/record/quotationNo' }, { label: '币种', sourceId: 'crm-record:1', path: '/record/currency' }, { label: '报价状态', sourceId: 'crm-record:1', path: '/record/status' }] },
      { kind: 'table', columns: [{ label: '产品', path: '/record/productName' }, { label: '数量', path: '/record/quantity' }, { label: '币种', path: '/record/currency' }, { label: '单价', path: '/record/unitPrice' }], sourceIds: ['crm-record:1:line:1', 'crm-record:1:line:2'] },
    ] }), output: [], toolCalls: [], usage: { inputTokens: 11, outputTokens: 7, totalTokens: 18 } };
  };
  return { provider, calls: () => ({ generations, checks }) };
}

test('quotation context accepts only a saved record identifier, never client-owned commercial values or anchors', async () => {
  const { createAgentSessionSchema } = await import('../src/validators/agent.validator');
  const id = new Types.ObjectId().toHexString();
  assert.equal(createAgentSessionSchema.safeParse({ context: { type: 'quotation', resourceId: id } }).success, true);
  for (const field of ['customerId', 'version', 'currency', 'quotationCustomerId', 'organizationId', 'items']) {
    assert.equal(createAgentSessionSchema.safeParse({ context: { type: 'quotation', resourceId: id, [field]: 'fabricated' } }).success, false);
  }
  assert.equal(createAgentSessionSchema.safeParse({ context: { type: 'quotation', resourceId: id }, quotationCustomerId: id }).success, false);
});

test('one exact quotation and its line items preserve customer, currency and version without becoming several quotations', async () => own(async () => {
  const f = await fixture();
  const newer = await models.Quotation.create({ projectId: actor.projectId, customerId: f.customer._id, quotationNo: 'QCTX-OTHER', title: 'Different quote', currency: 'EUR', items: [{ productName: 'Different item', quantity: 700, unitPrice: 19.7 }] });
  const data = await tools.executeAgentTool('get_current_quotation', { actor }, { quotationId: f.quotation.id }) as { id: string; customerId: string; currency: string; items: unknown[]; version: number };
  assert.equal(data.id, f.quotation.id); assert.equal(data.customerId, f.customer.id); assert.equal(data.currency, 'USD'); assert.equal(data.version, 1); assert.equal(data.items.length, 2);
  assert.notEqual(data.id, newer.id);
  const { businessQueryEvidence } = await import('../src/services/agent/business-answer-verdict');
  const evidence = businessQueryEvidence([{ name: 'get_current_quotation', arguments: { quotationId: data.id }, sourceId: 'crm-record:1', snapshot: JSON.stringify(data) }]);
  assert.equal(JSON.parse(evidence.find(row => row.sourceId === 'crm-record:1')!.text).record.id, f.quotation.id);
  const line = JSON.parse(evidence.find(row => row.sourceId === 'crm-record:1:line:2')!.text).record;
  assert.equal(line.recordKind, 'quotation_line'); assert.equal(line.quotationId, f.quotation.id); assert.equal(line.customerId, f.customer.id); assert.equal(line.currency, 'USD'); assert.equal(line.lineNumber, 2);
}));

test('sessions retain a server-owned customer anchor and resolve quotation names without exposing that private field', async () => own(async () => {
  const f = await fixture(); const s = await service.createAgentSession({ context: { type: 'quotation', resourceId: f.quotation.id } }, actor);
  assert.equal(s.contextName, f.quotation.quotationNo); assert.equal(s.title, '报价分析');
  assert.doesNotMatch(JSON.stringify(s), /quotationCustomerId/);
  assert.equal(String((await models.AgentSession.findById(s.id))?.quotationCustomerId), f.customer.id);
  const listed = (await service.listAgentSessions(actor)).find(row => row.id === s.id);
  assert.equal(listed?.contextName, f.quotation.quotationNo);
  await assert.rejects(() => service.listAgentMessages(s.id, foreignSales));
}));

test('a quotation answer is preloaded, uses only that saved quote and re-reads changed prices on the next question', async () => own(async () => {
  const f = await fixture(); const s = await service.createAgentSession({ context: { type: 'quotation', resourceId: f.quotation.id } }, actor);
  const first = await providerFor(f.quotation.id);
  const reply = await service.sendAgentMessage(s.id, '核对这份报价的明细和状态，只读。', actor, 'quote-context-first', first.provider);
  assert.equal(reply.degraded, false); assert.match(reply.assistantMessage.content, /已保存记录|USD|Fictional carrier|4\.2/);
  assert.ok(reply.assistantMessage.content.includes(f.quotation.quotationNo)); assert.deepEqual(first.calls(), { generations: 1, checks: 1 });
  await models.Quotation.updateOne({ _id: f.quotation._id }, { $set: { 'items.0.unitPrice': 9.41, totalAmount: 100.4, grandTotal: 100.4 }, $inc: { version: 1 } });
  const second = await providerFor(f.quotation.id);
  const changed = await service.sendAgentMessage(s.id, '再核对一下这份已保存的报价。', actor, 'quote-context-second', second.provider);
  assert.equal(changed.degraded, false); assert.match(changed.assistantMessage.content, /9\.41/); assert.doesNotMatch(changed.assistantMessage.content, /\| 4\.2 \|/);
  const runs = await models.AgentRun.find({ sessionId: s.id }); assert.equal(runs.length, 2); assert.ok(runs.every(run => run.toolCallCount === 1));
  assert.equal(await models.DevelopmentLetter.countDocuments({ customerId: f.customer._id }), 0);
}));

for (const mutation of ['price', 'currency', 'status', 'terms', 'quantity', 'customer_move', 'owner_transfer', 'recycle', 'delete'] as const) test(`model-wait changes invalidate quotation answers: ${mutation}`, async () => own(async () => {
  const f = await fixture(); const s = await service.createAgentSession({ context: { type: 'quotation', resourceId: f.quotation.id } }, actor);
  const fake = await providerFor(f.quotation.id, async () => {
    if (mutation === 'price') await models.Quotation.updateOne({ _id: f.quotation._id }, { $set: { 'items.0.unitPrice': 99 }, $inc: { version: 1 } });
    if (mutation === 'currency') await models.Quotation.updateOne({ _id: f.quotation._id }, { $set: { currency: 'EUR' }, $inc: { version: 1 } });
    if (mutation === 'status') await models.Quotation.updateOne({ _id: f.quotation._id }, { $set: { approvalStatus: 'approved' }, $inc: { version: 1 } });
    if (mutation === 'terms') await models.Quotation.updateOne({ _id: f.quotation._id }, { $set: { leadTime: 'Changed saved terms' }, $inc: { version: 1 } });
    if (mutation === 'quantity') await models.Quotation.updateOne({ _id: f.quotation._id }, { $set: { 'items.0.quantity': 700 }, $inc: { version: 1 } });
    if (mutation === 'customer_move') { const moved = await fixture(); await models.Quotation.updateOne({ _id: f.quotation._id }, { $set: { customerId: moved.customer._id }, $inc: { version: 1 } }); }
    if (mutation === 'owner_transfer') await models.Customer.updateOne({ _id: f.customer._id }, { $set: { ownerId: foreignSales.id } });
    if (mutation === 'recycle') await models.Customer.updateOne({ _id: f.customer._id }, { $set: { archivedAt: new Date() } });
    if (mutation === 'delete') await models.Quotation.deleteOne({ _id: f.quotation._id });
  });
  const reply = await service.sendAgentMessage(s.id, '只核对当前报价，不修改记录。', actor, 'quote-context-race-' + mutation, fake.provider);
  assert.equal(reply.degraded, true); assert.doesNotMatch(reply.assistantMessage.content, /Fictional carrier|已核对 CRM|\| 4\.2 \|/);
  assert.equal(fake.calls().checks, 0);
  assert.equal(await models.DevelopmentLetter.countDocuments({ customerId: f.customer._id }), 0);
}));

test('moving a quote to another accessible customer still revokes its old conversation and permits a new one', async () => own(async () => {
  const f = await fixture(), moved = await fixture();
  const old = await service.createAgentSession({ context: { type: 'quotation', resourceId: f.quotation.id } }, actor);
  await models.Quotation.updateOne({ _id: f.quotation._id }, { $set: { customerId: moved.customer._id }, $inc: { version: 1 } });
  await assert.rejects(() => service.listAgentMessages(old.id, actor));
  assert.equal((await service.listAgentSessions(actor)).some(row => row.id === old.id), false);
  const current = await service.createAgentSession({ context: { type: 'quotation', resourceId: f.quotation.id } }, actor);
  assert.notEqual(current.id, old.id); assert.equal(String((await models.AgentSession.findById(current.id))?.quotationCustomerId), moved.customer.id);
}));

test('quote tools and context creation deny another salesperson, project and organization', async () => own(async () => {
  const f = await fixture(), crossProject = await fixture(otherProject);
  await assert.rejects(() => tools.executeAgentTool('get_current_quotation', { actor: foreignSales }, { quotationId: f.quotation.id }));
  await assert.rejects(() => service.createAgentSession({ context: { type: 'quotation', resourceId: f.quotation.id } }, foreignSales));
  await assert.rejects(() => service.createAgentSession({ context: { type: 'quotation', resourceId: crossProject.quotation.id } }, actor));
  await tenant.runWithTenant({ organizationId: otherOrganization }, async () => {
    await assert.rejects(() => service.createAgentSession({ context: { type: 'quotation', resourceId: f.quotation.id } }, { ...actor, organizationId: otherOrganization, role: 'admin' }));
  });
}));

test('quotation draft requests cannot silently degrade into an unrelated customer outreach task', async () => own(async () => {
  const f = await fixture(), s = await service.createAgentSession({ context: { type: 'quotation', resourceId: f.quotation.id } }, actor);
  const tasks = await import('../src/services/agent/task.service');
  const { AgentTask } = await import('../src/models/AgentTask');
  await assert.rejects(() => tasks.createAgentTask({ sessionId: s.id, goal: '请给这份报价准备说明邮件，不要发送', requestKey: 'quote-guarded-draft' }, actor), error => {
    assert.equal((error as { code?: string }).code, 'CONFLICT'); return true;
  });
  const { agentFailure } = await import('../src/services/agent/agent-errors');
  const { ApiError } = await import('../src/utils/ApiError');
  const failure = agentFailure(new ApiError(409,'SYNTHETIC_PRIVATE_EXCEPTION','QUOTATION_CONTEXT_READ_ONLY'));
  assert.equal(failure.retryable, false); assert.match(failure.message, /邮件准备尚未接通/); assert.doesNotMatch(failure.message, /PRIVATE_EXCEPTION|状态已变化/);
  assert.equal(await AgentTask.countDocuments({ sessionId: s.id }), 0);
  assert.equal(await models.DevelopmentLetter.countDocuments({ customerId: f.customer._id }), 0);
}));

test('real Cookie/CSRF HTTP freezes the new context separately and retains the three old request shapes', async () => {
  const f = await own(async () => {
    const value = await fixture();
    await models.Quotation.updateOne({ _id: value.quotation._id }, { $set: { quotationNo: 'QCTX-HTTP' } });
    const { MailMessage } = await import('../src/models/MailMessage');
    const mail = await MailMessage.create({ projectId: actor.projectId, customerId: value.customer._id, mailboxUserId: actor.id, visibility: 'project_shared', dedupKey: 'quote-context-http', threadId: 'quote-context-http', from: 'quote-fixture@example.test', subject: 'Synthetic context only', text: 'Synthetic HTTP fixture.', sentAt: new Date() });
    return { ...value, mail };
  });
  const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: actor.username, password }) });
  assert.equal(login.status, 200); const cookies = login.headers.getSetCookie().map(cookie => cookie.split(';')[0]);
  const headers = { 'content-type': 'application/json', origin: frontend, cookie: cookies.join('; '), 'x-project-id': actor.projectId!, 'x-csrf-token': cookies.find(cookie => cookie.startsWith('cdlm_csrf='))!.slice('cdlm_csrf='.length) };
  const observed: unknown[] = [];
  for (const context of [{ type: 'global' }, { type: 'customer', resourceId: f.customer.id }, { type: 'mail', resourceId: f.mail.id, direction: 'inbound' }, { type: 'quotation', resourceId: f.quotation.id }]) {
    const response = await fetch(base + '/api/agent/sessions', { method: 'POST', headers, body: JSON.stringify({ context }) });
    assert.equal(response.status, 201); const data = (await response.json()).data;
    assert.equal(data.context.organizationId, actor.organizationId);
    observed.push({ status: response.status, context: { ...data.context, organizationId: '<organization>', ...('resourceId' in data.context ? { resourceId: '<' + context.type + '>' } : {}) }, title: data.title, ...(data.contextName ? { contextName: data.contextName } : {}), keys: Object.keys(data).sort() });
    assert.doesNotMatch(JSON.stringify(data), /quotationCustomerId|password|token/);
  }
  const forged = await fetch(base + '/api/agent/sessions', { method: 'POST', headers, body: JSON.stringify({ context: { type: 'quotation', resourceId: f.quotation.id, customerId: f.customer.id } }) });
  assert.equal(forged.status, 422);
  const sessions = await fetch(base + '/api/agent/sessions', { headers });
  assert.equal(sessions.status, 200);
  const saved = (await sessions.json()).data.find((row: { context: { type: string; resourceId?: string } }) => row.context.type === 'quotation' && row.context.resourceId === f.quotation.id);
  assert(saved);
  const guard = await fetch(base + '/api/agent/sessions/' + saved.id + '/messages', { method: 'POST', headers, body: JSON.stringify({ content: '请给这个客户写报价说明邮件，不要发送', idempotencyKey: 'quotation-http-write-guard' }) });
  assert.equal(guard.status, 201);const blocked=(await guard.json()).data;assert.equal(blocked.degraded,true);assert.match(blocked.assistantMessage.content,/先在报价页完成核准/);
  const expected = JSON.parse(await readFile(resolve('tests/snapshots/quotation-agent-context.json'), 'utf8'));
  assert.deepEqual({ sessions: observed, forgedStatus: forged.status }, expected);
});
