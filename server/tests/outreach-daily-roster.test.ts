import assert from 'node:assert/strict';
import {after,before,test} from 'node:test';
import {inquiryFixture} from './fixtures/integration-inquiry';
import {OutreachAutomationConfig as Config,OutreachAutomationDay as Day,OutreachAutomationEnrollment as Enrollment} from '../src/models/OutreachAutomation';
import {lockOutreachDay,allowedOutreachDayIds,refreshOutreachDayReview,outreachDayLimit} from '../src/services/outreach-daily-roster';
import {tickOutreachAutomation} from '../src/services/outreach-automation.service';
import {dayIn} from '../src/services/outreach-timezone';
let f:Awaited<ReturnType<typeof inquiryFixture>>;
before(async()=>{f=await inquiryFixture();await Promise.all([Config.init(),Day.init(),Enrollment.init()]);});
after(async()=>{await f?.cleanup();});
async function campaign(count:number,options:{dailyLimit?:number;rolloutMode?:'shadow'|'pilot';projectId?:any;userId?:any}={}) {
  return f.asA(async()=>{
    const projectId=options.projectId??f.project._id;
    const user=options.userId?null:await f.m.User.create({organizationId:f.org._id,username:'fx-roster-'+new f.db.Types.ObjectId(),role:'user',passwordHash:'Fictional only',projectIds:[projectId]});
    const userId=options.userId??user!._id;
    const config=await Config.create({projectId,userId,actorRole:'user',enabled:false,dailyLimit:options.dailyLimit??15,timezone:'Asia/Shanghai',rolloutMode:options.rolloutMode??'shadow'});
    const customers=await f.m.Customer.create(Array.from({length:count},(_,i)=>({projectId,ownerId:userId,name:`Fictional roster ${config._id} ${i}`,email:`roster-${config._id}-${i}@example.test`,status:'pending',source:'manual'})));
    const entries=await Enrollment.create(customers.map((c,i)=>({projectId,campaignId:config._id,userId,customerId:c._id,status:'active',nextRunAt:new Date(Date.now()-100000+i)})));
    return {config,customers,entries};
  });
}

test('concurrent planners freeze one same fifteen, even when more customers exist or settings change',async()=>{
  const {config,entries}=await campaign(23);
  await f.asA(async()=>{
    const plans=await Promise.all(Array.from({length:6},()=>lockOutreachDay(config)));
    const ids=plans[0]!.enrollmentIds.map(String);
    assert.equal(ids.length,15);assert.deepEqual(new Set(ids),new Set(entries.slice(0,15).map(e=>e.id)));
    plans.forEach(p=>assert.deepEqual(p!.enrollmentIds.map(String),ids));
    await Enrollment.updateOne({_id:entries[0]._id},{$set:{status:'failed',pausedAt:new Date(Date.now()-86400000),lastError:'Fictional definitive failure'}});
    await Config.updateOne({_id:config._id},{$set:{dailyLimit:20}});
    config.dailyLimit=20;
    const again=await lockOutreachDay(config);assert.equal(again!.rosterLimit,15);assert.deepEqual(again!.enrollmentIds.map(String),ids);
    const allowed=await allowedOutreachDayIds(config);assert.equal(allowed!.length,14);assert(!allowed!.some(id=>String(id)===entries[0].id));
    await Enrollment.updateOne({_id:entries[0]._id},{$set:{status:'active',lastError:null}});
    assert.equal((await allowedOutreachDayIds(config))!.length,14,'repair cannot silently restore a held customer on the same day');
    const before=await Day.findOne({campaignId:config._id}).lean();await refreshOutreachDayReview(config);
    assert.equal((await Day.findOne({campaignId:config._id}).lean())!.updatedAt.getTime(),before!.updatedAt.getTime(),'reads do not rewrite a frozen roster');
  });
});

test('a real model task failure waits until tomorrow; local capacity refusal does not count as a customer failure',async()=>{
  const {config,entries}=await campaign(17);
  await f.asA(async()=>{
    const {AgentTask}=await import('../src/models/AgentTask');
    await lockOutreachDay(config);
    const failed=await AgentTask.create({projectId:config.projectId,userId:config.userId,sessionId:new f.db.Types.ObjectId(),actorRole:'user',requestKey:'roster-upstream',goal:'Fictional draft generation',customerId:entries[0].customerId,outreachStep:1,status:'failed',error:{code:'OPENAI_TIMEOUT',message:'Fictional upstream timeout'}});
    const capacity=await AgentTask.create({projectId:config.projectId,userId:config.userId,sessionId:new f.db.Types.ObjectId(),actorRole:'user',requestKey:'roster-capacity',goal:'Fictional queued generation',customerId:entries[1].customerId,outreachStep:1,status:'failed',error:{code:'OPENAI_CAPACITY',message:'Fictional local capacity refusal'}});
    await Enrollment.updateOne({_id:entries[0]._id},{$push:{taskIds:failed._id}});
    await Enrollment.updateOne({_id:entries[1]._id},{$push:{taskIds:capacity._id}});
    const allowed=(await allowedOutreachDayIds(config))!.map(String);
    assert.equal(allowed.length,14);assert(!allowed.includes(entries[0].id));assert(allowed.includes(entries[1].id));assert(!allowed.includes(entries[15].id));
    const tomorrow=new Date(Date.now()+86400000);
    await lockOutreachDay(config,tomorrow);
    assert((await allowedOutreachDayIds(config,tomorrow))!.map(String).includes(entries[0].id));
  });
});

test('actual worker processes only the frozen roster; blocked entries do not recruit number sixteen',async()=>{
  const {config,entries,customers}=await campaign(21);
  await f.asA(async()=>{
    await lockOutreachDay(config);
    // A customer replying after selection is a real business safety gate, not a simulated worker result.
    await f.m.Customer.updateMany({_id:{$in:customers.slice(0,15).map(c=>c._id)}},{$set:{status:'replied',outreachRepliedAt:new Date()}});
    await Config.updateOne({_id:config._id},{$set:{enabled:true}});
    await tickOutreachAutomation();await tickOutreachAutomation();
    const roster=await Day.findOne({campaignId:config._id}).lean();assert.equal(roster!.enrollmentIds.length,15);assert.equal(roster!.reviewEnrollmentIds.length,15);
    const actual=await Enrollment.find({campaignId:config._id}).lean();
    assert.equal(actual.filter(e=>e.status==='blocked').length,15);
    for(const remaining of entries.slice(15)) {
      const row=actual.find(e=>String(e._id)===remaining.id)!;
      assert.equal(row.status,'active');assert.equal(row.currentStep,0);assert.equal(row.taskIds.length,0);assert.equal(row.nextRunAt.getTime(),remaining.nextRunAt.getTime());
    }
    assert.equal(await f.m.DevelopmentLetter.countDocuments({automationCampaignId:config._id}),0);
    await Config.updateOne({_id:config._id},{$set:{enabled:false}});
  });
});

test('next business day reconsiders failed entries but never bypasses reply, ownership or manual pause',async()=>{
  const {config,entries,customers}=await campaign(19);
  await f.asA(async()=>{
    const today=await lockOutreachDay(config);
    await Enrollment.updateOne({_id:entries[0]._id},{$set:{status:'failed'}});
    await Enrollment.updateOne({_id:entries[1]._id},{$set:{status:'paused',pauseOrigin:'manual',pausedAt:new Date()}});
    await f.m.Customer.updateOne({_id:customers[2]._id},{$set:{status:'replied',outreachRepliedAt:new Date()}});
    await f.m.Customer.updateOne({_id:customers[3]._id},{$set:{ownerId:f.viewer._id}});
    await refreshOutreachDayReview(config);
    const tomorrow=new Date(Date.now()+86400000);
    const next=await lockOutreachDay(config,tomorrow);
    assert.notEqual(next!.day,today!.day);assert.equal(next!.day,dayIn(config.timezone,tomorrow));assert.equal(next!.enrollmentIds.length,15);
    const ids=next!.enrollmentIds.map(String);assert(ids.includes(entries[0].id));
    for(const row of entries.slice(1,4))assert(!ids.includes(row.id));
    assert((await allowedOutreachDayIds(config,tomorrow))!.some(id=>String(id)===entries[0].id));
    assert.equal(await Day.countDocuments({campaignId:config._id}),2);
  });
});

test('pilot cap, small pools, empty pools and project/user separation retain their real limits',async()=>{
  const a=await campaign(18,{rolloutMode:'pilot'});
  const b=await campaign(3,{projectId:f.another._id});
  const empty=await campaign(0);
  // Campaign identity is per project and user, as in the production uniqueness constraint.
  await f.asA(async()=>{
    assert.equal(outreachDayLimit(a.config),5);
    assert.equal((await lockOutreachDay(a.config))!.enrollmentIds.length,5);
    assert.equal(await lockOutreachDay(empty.config),null);assert.equal(await Day.countDocuments({campaignId:empty.config._id}),0);
    const small=await lockOutreachDay(b.config);assert.equal(small!.enrollmentIds.length,3);
    assert(!small!.enrollmentIds.some(id=>a.entries.some(e=>e.id===String(id))));
    assert.equal(await f.tenant.runWithTenant({organizationId:String(f.foreign._id)},()=>lockOutreachDay(a.config)),null);
  });
});
