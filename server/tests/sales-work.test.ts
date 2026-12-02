import assert from 'node:assert/strict';
import { after, before, mock, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { inquiryFixture } from './fixtures/integration-inquiry';
let f:Awaited<ReturnType<typeof inquiryFixture>>;
let alice:any,bob:any,config:any,customers:any[];
let Work:typeof import('../src/models/SalesWorkTask')['SalesWorkTask'];
let day:string;
const tomorrow=()=>new Date(Date.parse(day)+86400000).toISOString().slice(0,10);
async function request(method:string,path:string,body?:unknown,user=alice,pid?:string) {
  const response=await fetch(f.base+'/api/sales-work'+path,{method,headers:f.headers(f.tokenFor(user),pid??f.project.id),body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,...await response.json()};
}
async function ok(method:string,path:string,body?:unknown,user=alice) {const r=await request(method,path,body,user);assert.equal(r.status,200);return r.data;}
const list=()=>ok('GET','?view=today');
before(async()=>{
  f=await inquiryFixture();
  Work=(await import('../src/models/SalesWorkTask')).SalesWorkTask;
  await Work.init();
  [alice,bob]=await f.asA(()=>f.m.User.create(['alice','bob'].map(name=>({organizationId:f.org._id,username:'fictional-daily-'+name,displayName:name,role:'user',passwordHash:'Fictional only',projectIds:[f.project._id,f.another._id]}))));
  const {OutreachAutomationConfig:Config,OutreachAutomationEnrollment:Enrollment}=await import('../src/models/OutreachAutomation');
  const {AgentTask}=await import('../src/models/AgentTask');
  await Promise.all([Config.init(),Enrollment.init(),AgentTask.init()]);
  config=await f.asA(()=>Config.create({projectId:f.project._id,userId:alice._id,actorRole:'user',enabled:false,dailyLimit:15,timezone:'Asia/Shanghai'}));
  day=(await import('../src/services/outreach-timezone')).dayIn(config.timezone);
  customers=await f.asA(()=>f.m.Customer.create(Array.from({length:16},(_,i)=>({projectId:f.project._id,ownerId:alice._id,name:'Fictional daily customer '+i,company:'Fictional company '+i,source:'manual',status:'pending'}))));
  await f.asA(async()=>{
    for(const customer of customers.slice(0,15)) {
      const task=await AgentTask.create({projectId:f.project._id,userId:alice._id,sessionId:new f.db.Types.ObjectId(),actorRole:'user',requestKey:randomUUID(),goal:'Fictional automatic research',customerId:customer._id,status:'queued'});
      await Enrollment.create({projectId:f.project._id,campaignId:config._id,userId:alice._id,customerId:customer._id,status:'active',nextRunAt:new Date(),taskIds:[task._id]});
    }
  });
});
after(async()=>{await f?.cleanup();});

test('same fifteen automatic customers, additive frozen HTTP shape, no extra selections or campaign changes',async()=>{
  const outcomes=await Promise.all(Array.from({length:4},()=>ok('POST','/prepare',{})));
  assert.equal(outcomes.reduce((n,r)=>n+r.prepared,0),15);
  const data=await list();assert.equal(data.total,15);assert.equal(data.target,15);
  assert.deepEqual(new Set(data.items.map((r:any)=>r.customerId)),new Set(customers.slice(0,15).map(c=>c.id)));
  const snapshot=JSON.parse(readFileSync(new URL('./snapshots/sales-work-v1.json',import.meta.url),'utf8'));
  assert.deepEqual(Object.keys(data).sort(),snapshot.list);assert.deepEqual(Object.keys(data.stats).sort(),snapshot.stats);
  const detail=await ok('GET','/'+data.items[0].id);assert.deepEqual(Object.keys(detail).sort(),snapshot.detail);
  const oldUpdated=detail.task.updatedAt;
  assert.equal((await ok('POST','/prepare',{})).prepared,0);
  assert.equal((await ok('GET','/'+detail.task.id)).task.updatedAt,oldUpdated);
  const actual=await f.asA(()=>(f.m as any).OutreachAutomationConfig.findById(config._id).lean());
  assert.equal(actual.enabled,false);assert.equal(actual.dailyLimit,15);assert.equal(actual.version,0);
  assert.equal(await f.asA(()=>f.m.DevelopmentLetter.countDocuments({projectId:f.project._id})),0);
});

test('failed automatic customer stays in both lists; manual research remains available and no replacement is added',async()=>{
  const {OutreachAutomationEnrollment:Enrollment,OutreachAutomationDay:Day}=await import('../src/models/OutreachAutomation');
  const target=(await list()).items[14];
  await f.asA(()=>Enrollment.updateOne({campaignId:config._id,customerId:target.customerId},{$set:{status:'failed',lastError:'Fictional terminal draft failure'}}));
  assert.equal((await ok('POST','/prepare',{})).prepared,0);
  const items=(await list()).items;assert.equal(items.length,15);assert.equal(items.find((i:any)=>i.id===target.id).reviewRequired,true);
  assert.equal((await ok('GET','/'+target.id)).task.reviewRequired,true);
  assert.equal((await ok('PATCH','/'+target.id,{expectedVersion:0,requestKey:randomUUID(),action:'save',note:'Fictional manual research continues despite the automatic failure.'})).task.status,'in_progress');
  const bucket=await f.asA(()=>Day.findOne({campaignId:config._id}).lean());assert.equal(bucket!.enrollmentIds.length,15);assert.equal(bucket!.reviewEnrollmentIds.length,1);
});

test('save real research without simulating a contact; concurrent edits and repeat keys are protected',async()=>{
  const task=(await list()).items[0];
  const attempts=await Promise.all([request('PATCH','/'+task.id,{expectedVersion:0,requestKey:randomUUID(),action:'save',note:'Fictional research: checked the public product range.',checks:['profile']}),
    request('PATCH','/'+task.id,{expectedVersion:0,requestKey:randomUUID(),action:'save',note:'A competing edit.',checks:['fit']})]);
  assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);
  const detail=await ok('GET','/'+task.id);assert.equal(detail.task.version,1);assert.equal(detail.task.status,'in_progress');
  const c=await f.asA(()=>f.m.Customer.findById(task.customerId));assert.equal(c!.status,'pending');assert.equal(c!.lastContactAt,undefined);
  assert.equal(await f.asA(()=>f.m.FollowUp.countDocuments({customerId:task.customerId})),0);
  const invalid=await request('PATCH','/'+task.id,{expectedVersion:1,requestKey:randomUUID(),action:'complete',note:'  '});assert.equal(invalid.status,400);
  const payload={expectedVersion:1,requestKey:randomUUID(),action:'complete',note:'Fictional actual research outcome with a documented next step.',nextAction:'Verify the public buyer contact',nextDay:tomorrow(),checks:['profile','fit']};
  const completed=await ok('PATCH','/'+task.id,payload);assert.equal(completed.task.status,'completed');
  assert.deepEqual(Object.keys(completed).sort(),['idempotent','task']);
  const repeat=await ok('PATCH','/'+task.id,payload);assert.equal(repeat.idempotent,true);
  assert.equal((await request('PATCH','/'+task.id,{...payload,note:'Different content under the old key'})).status,409);
  assert.equal(await f.asA(()=>Work.countDocuments({sourceTaskId:task.id})),1);
  assert.equal((await list()).stats.total,15);
});

test('next-step creation failure rolls back task completion and preserves all notes',async()=>{
  const task=(await list()).items[1];
  const original=await ok('GET','/'+task.id);
  const stub=mock.method(Work,'create',async()=>{throw Error('Fictional forced next-step failure');});
  try {assert.equal((await request('PATCH','/'+task.id,{expectedVersion:0,requestKey:randomUUID(),action:'complete',note:'Fictional checked outcome',nextAction:'Continue research',nextDay:tomorrow()})).status,500);}
  finally{stub.mock.restore();}
  const actual=await ok('GET','/'+task.id);
  assert.equal(actual.task.version,original.task.version);assert.equal(actual.task.status,original.task.status);assert.equal(actual.task.history.length,original.task.history.length);
  assert.equal(await f.asA(()=>Work.countDocuments({sourceTaskId:task.id})),0);
});

test('deferral retains history and repeated synchronization cannot recreate today’s task',async()=>{
  const task=(await list()).items[2];
  assert.equal((await request('PATCH','/'+task.id,{expectedVersion:0,requestKey:randomUUID(),action:'defer',note:'',nextDay:tomorrow()})).status,400);
  await ok('PATCH','/'+task.id,{expectedVersion:0,requestKey:randomUUID(),action:'defer',note:'Fictional: product information needs checking first.',nextDay:tomorrow()});
  await ok('POST','/prepare',{});
  const actual=await ok('GET','/'+task.id);assert.equal(actual.task.plannedDay,tomorrow());assert.equal(actual.task.history.at(-1).action,'defer');
  assert.equal(actual.task.originDay,day);
  assert.equal((await list()).total,15,'deferring does not remove a customer from the original fifteen');
  assert((await ok('GET','?day='+tomorrow())).items.some((r:any)=>r.id===task.id));
  assert.equal(await f.asA(()=>Work.countDocuments({customerId:task.customerId,sourceKind:'automation'})),1);
  const stats=(await list()).stats;assert.equal(stats.total,stats.pending+stats.inProgress+stats.completed);
});

test('user/project/tenant/service/read-only boundaries and owner handoff are enforced on every read/write',async()=>{
  const task=(await list()).items[3];
  assert.equal((await request('GET','/'+task.id,undefined,bob)).status,404);
  assert.equal((await request('GET','/'+task.id,undefined,alice,f.another.id)).status,404);
  assert.equal((await request('GET','/'+task.id,undefined,f.outsider,f.other.id)).status,404);
  assert.equal((await request('POST','/prepare',{},f.viewer)).status,403);
  const credential=await fetch(f.base+'/api/sales-work',{headers:f.headers()});assert.equal(credential.status,401);
  assert.equal((await ok('GET','?view=today',undefined,bob)).total,0);
  await f.asA(()=>f.m.Customer.updateOne({_id:task.customerId},{$set:{ownerId:bob._id}}));
  assert.equal((await request('GET','/'+task.id)).status,404);
  assert.equal((await request('PATCH','/'+task.id,{expectedVersion:0,requestKey:randomUUID(),action:'save',note:'Stale owner attempt'})).status,404);
  assert(!(await list()).items.some((r:any)=>r.id===task.id));
  assert.equal(await f.asA(()=>Work.countDocuments({_id:task.id})),1);
});

test('strict dates, result bounds and source identifiers cannot be bypassed',async()=>{
  const task=(await list()).items.find((t:any)=>t.status==='pending');
  assert.equal((await request('GET','?day=2026-02-30')).status,422);
  assert.equal((await request('POST','/prepare',{day:tomorrow()})).status,400);
  assert.equal((await request('POST','/prepare',{dailyLimit:99})).status,422);
  assert.equal((await request('PATCH','/'+task.id,{expectedVersion:0,requestKey:randomUUID(),action:'save',note:'x'.repeat(5001)})).status,422);
  assert.equal((await request('PATCH','/'+task.id,{expectedVersion:0,requestKey:randomUUID(),action:'save',checks:['fit','fit']})).status,422);
  assert.equal((await request('PATCH','/'+task.id,{expectedVersion:0,requestKey:randomUUID(),action:'complete',note:'Fictional outcome',nextAction:'Future check',nextDay:day})).status,400);
});

test('simultaneous retries of one completion create exactly one next task and report the replay accurately',async()=>{
  const task=(await list()).items.find((t:any)=>t.status==='pending'&&t.version===0);
  const payload={expectedVersion:0,requestKey:randomUUID(),action:'complete',note:'Fictional verified research outcome.',nextAction:'Verify product fit',nextDay:tomorrow()};
  const rows=await Promise.all(Array.from({length:3},()=>ok('PATCH','/'+task.id,payload)));
  assert.equal(rows.filter(r=>!r.idempotent).length,1);
  assert.equal(await f.asA(()=>Work.countDocuments({sourceTaskId:task.id})),1);
  assert.equal((await ok('GET','/'+task.id)).task.history.filter((h:any)=>h.action==='complete').length,1);
});

test('rule 1 precision backfill tops up daily roster to 15 owned high-potential cards and returns rich buyer dossier',async()=>{
  await f.asA(()=>f.m.Customer.create(Array.from({length:18},(_,i)=>({
    projectId:f.project._id,
    ownerId:bob._id,
    name:`Fictional bob buyer ${i}`,
    company:`Fictional Bob Co ${i}`,
    email:i<10?`buyer${i}@fictional-bob.example`:undefined,
    grade:i<4?'A':i<10?'B':'C',
    country:i%2===0?'Sweden':'Germany',
    timezone:i%2===0?'Europe/Stockholm':'Europe/Berlin',
    industry:'Eco Packaging',
    interestedProducts:'Organic cotton tote bags',
    expectedQuantity:'3,000 pcs',
    moq:'1,000 pcs',
    targetPrice:'USD 1.80 FOB',
    source:'manual',
    status:i===17?'lost':'pending',
  }))));
  const prepRuns=await Promise.all(Array.from({length:3},()=>ok('POST','/prepare',{},bob)));
  assert.equal(prepRuns.reduce((n,r)=>n+r.prepared,0),15);
  const bobList=await ok('GET','?view=today',undefined,bob);
  assert.equal(bobList.total,15);
  assert.equal(bobList.target,15);
  assert.equal(bobList.items.filter((t:any)=>t.sourceKind==='precision').length,15);
  assert.equal(bobList.items.every((t:any)=>t.customer.status!=='lost'),true);
  // First 4 should be high-priority A-grade customers with emails
  assert.equal(bobList.items[0].customer.grade,'A');
  assert.equal(bobList.items[0].customer.hasEmail,true);
  // Rich buyer dossier preserves frozen top-level keys while exposing real commercial intel
  const detail=await ok('GET','/'+bobList.items[0].id,undefined,bob);
  const snapshot=JSON.parse(readFileSync(new URL('./snapshots/sales-work-v1.json',import.meta.url),'utf8'));
  assert.deepEqual(Object.keys(detail).sort(),snapshot.detail);
  assert.equal(detail.customer.grade,'A');
  assert.equal(detail.customer.expectedQuantity,'3,000 pcs');
  assert.equal(detail.customer.moq,'1,000 pcs');
  assert.equal(detail.customer.timezone,'Europe/Stockholm');
  assert.ok(Array.isArray(detail.customer.quotations));
  assert.ok(Array.isArray(detail.customer.recentLetters));
  assert.ok(Array.isArray(detail.customer.recentFollowUps));
  assert.ok(['cross_channel','gatekeeper','closing','bespoke'].includes(detail.customer.mission));
  assert.ok(detail.customer.coop && typeof detail.customer.coop.autoSummary==='string' && typeof detail.customer.coop.humanGuidance==='string');

  // Verify generic mailbox (info@) classifies as gatekeeper mission
  const { classifyCoopMission, isGenericMailbox, classifyVisualTheme, resolveVisualBackdrop } = await import('../src/services/sales-work.service');
  assert.equal(isGenericMailbox('info@buyer.example'), true);
  assert.equal(isGenericMailbox('emma@buyer.example'), false);
  assert.equal(classifyCoopMission({ status: 'pending', email: 'info@buyer.example', hasLetters: false, quotationsCount: 0 }), 'gatekeeper');
  assert.equal(classifyCoopMission({ status: 'contacted', email: 'emma@buyer.example', hasLetters: true, quotationsCount: 0 }), 'cross_channel');
  assert.equal(classifyCoopMission({ status: 'quoting', email: 'emma@buyer.example', hasLetters: true, quotationsCount: 1 }), 'closing');
  assert.equal(classifyCoopMission({ status: 'pending', email: 'emma@buyer.example', hasLetters: false, quotationsCount: 0 }), 'bespoke');

  // Verify 4-tier dynamic visual backdrop resolution across projects and industries
  assert.equal(classifyVisualTheme({ projectIndustry: 'CNC Precision Hardware' }), 'industrial');
  assert.equal(classifyVisualTheme({ interestedProducts: 'Luxury gift boxes' }), 'packaging');
  assert.equal(classifyVisualTheme({ projectIndustry: 'Home Textiles' }), 'lifestyle');
  assert.equal(classifyVisualTheme({ projectIndustry: 'Logistics Consulting' }), 'general');
  const tier1 = resolveVisualBackdrop({
    project: { name: 'Demo', coverImage: 'https://cdn.example/cover.jpg' },
    customer: { interestedProducts: 'Cotton tote bag' },
    productsWithImages: [{ name: 'Organic Cotton Tote Bag', imageUrl: 'https://cdn.example/tote.jpg' }],
  });
  assert.equal(tier1.kind, 'product');
  assert.equal(tier1.imageUrl, 'https://cdn.example/tote.jpg');
  const tier2 = resolveVisualBackdrop({
    project: { name: 'Hardware Co', industry: 'Metal', coverImage: 'https://cdn.example/cover.jpg' },
    customer: { interestedProducts: 'Unmatched item' },
    productsWithImages: [],
  });
  assert.equal(tier2.kind, 'project');
  assert.equal(tier2.theme, 'industrial');
  assert.equal(detail.customer.visualBackdrop?.theme, 'packaging');
  assert.ok(detail.customer.autoProgress && detail.customer.autoProgress.totalSteps === 3);
  assert.ok(Array.isArray(detail.customer.trustAssets));
  assert.ok(Array.isArray(detail.customer.focusTags));
});

test('synergy actions (save_focus, add_contact secondary, disqualify) and weekly synergy-summary work with strict RBAC', async () => {
  const { OutreachAutomationEnrollment: Enrollment } = await import('../src/models/OutreachAutomation');
  const bobList = await ok('GET', '?view=today', undefined, bob);
  const target = bobList.items[0];
  assert.ok(target);

  // RBAC: Alice cannot call synergy action on Bob's task
  assert.equal((await request('POST', `/${target.id}/synergy`, { action: 'save_focus', tags: ['支持小单试销'] }, alice)).status, 404);

  // 1. save_focus persists buying focus tags + requirementNotes
  const focusRes = await ok('POST', `/${target.id}/synergy`, {
    action: 'save_focus',
    tags: ['支持小单试销', '环保与品质认证'],
    note: '客户强调 500 个起订与 FSC 证书',
  }, bob);
  assert.equal(focusRes.action, 'save_focus');
  assert.ok(focusRes.focusTags.includes('支持小单试销'));
  assert.ok(focusRes.requirementNotes.includes('【重点卖点】支持小单试销、环保与品质认证'));

  // 2. add_contact (secondary) appends 2nd decision-maker without overwriting primary email
  const beforeDetail = await ok('GET', `/${target.id}`, undefined, bob);
  const origEmail = beforeDetail.customer.email;
  const contactRes = await ok('POST', `/${target.id}/synergy`, {
    action: 'add_contact',
    mode: 'secondary',
    name: 'Henrik Brand',
    email: 'henrik.brand@fictional-bob.example',
    title: 'Brand Director',
    roleCategory: 'brand',
  }, bob);
  assert.equal(contactRes.action, 'add_contact');
  assert.equal(contactRes.mode, 'secondary');
  assert.ok(contactRes.alternateContacts.some((c: any) => c.email === 'henrik.brand@fictional-bob.example'));
  const afterContactDetail = await ok('GET', `/${target.id}`, undefined, bob);
  assert.equal(afterContactDetail.customer.email, origEmail);
  assert.ok(afterContactDetail.customer.alternateContacts.some((c: any) => c.email === 'henrik.brand@fictional-bob.example'));

  // 3. disqualify pauses active enrollment and completes the task
  await f.asA(() =>
    Enrollment.create({
      projectId: f.project._id,
      campaignId: config._id,
      userId: bob._id,
      customerId: target.customerId,
      status: 'active',
      nextRunAt: new Date(),
    }),
  );
  const disqRes = await ok('POST', `/${target.id}/synergy`, {
    action: 'disqualify',
    reason: '仅做本土服务，无包装采购需求',
  }, bob);
  assert.equal(disqRes.action, 'disqualify');
  assert.equal(disqRes.pausedEnrollments, 1);
  assert.equal(disqRes.task.status, 'completed');
  const enrollmentAfter = await f.asA(() =>
    Enrollment.findOne({ projectId: f.project._id, customerId: target.customerId }).lean(),
  );
  assert.equal(enrollmentAfter!.status, 'paused');
  assert.equal(enrollmentAfter!.pauseOrigin, 'manual');

  // 4. weekly synergy-summary returns real rolling counts
  const summary = await ok('GET', '/synergy-summary', undefined, bob);
  assert.equal(summary.windowDays, 7);
  assert.ok(summary.completedThisWeek >= 1);
  assert.ok(summary.disqualifiedSaved >= 1);
  assert.ok(summary.focusTagged >= 1);
});
