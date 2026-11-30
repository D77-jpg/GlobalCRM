import { createHash } from 'node:crypto';
import { Types, type ClientSession } from 'mongoose';
import { Customer, DevelopmentLetter, AgentCustomerAnalysis } from '../models';
import { SalesWorkTask, type ISalesWorkTask, type SalesWorkTaskDocument, type SalesWorkEvent } from '../models/SalesWorkTask';
import { OutreachAutomationConfig, OutreachAutomationDay, OutreachAutomationEnrollment } from '../models/OutreachAutomation';
import { lockOutreachDay, outreachDayLimit, refreshOutreachDayReview } from './outreach-daily-roster';
import { dayIn } from './outreach-timezone';
import { customerScope, requireProjectId } from '../utils/access';
import { ApiError } from '../utils/ApiError';
import { escapeRegExp } from '../utils/text';
import type { AuthUser } from '../types/express';
import type { SalesWorkList, UpdateSalesWork } from '../validators/sales-work.validator';

const LIMIT = 20;
const active = { $in: ['pending', 'in_progress'] };
const taskScope = (actor: AuthUser) => ({ projectId:requireProjectId(actor), assignedTo:new Types.ObjectId(actor.id) });
const ownedCustomerScope = (actor: AuthUser) => ({ ...customerScope(actor), ownerId:new Types.ObjectId(actor.id), archivedAt:{$exists:false} });
const hash = (value:unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function calendar(actor: AuthUser, day?:string) {
  const config=await OutreachAutomationConfig.findOne({projectId:requireProjectId(actor),userId:new Types.ObjectId(actor.id)}).lean();
  const timezone=config?.timezone??'Asia/Shanghai';
  const selectedDay=day??dayIn(timezone);
  const roster=config?await OutreachAutomationDay.findOne({projectId:config.projectId,campaignId:config._id,day:selectedDay,rosterLockedAt:{$exists:true}}).select('rosterLimit').lean():null;
  return {config,timezone,day:selectedDay,today:dayIn(timezone),target:roster?.rosterLimit??(config?outreachDayLimit(config):null)};
}
function taskDto(doc: ISalesWorkTask & {_id:Types.ObjectId}, history=false) {
  return { id:String(doc._id),customerId:String(doc.customerId),assignedTo:String(doc.assignedTo),sourceKind:doc.sourceKind,
    title:doc.title,reason:doc.reason,originDay:doc.originDay,plannedDay:doc.plannedDay,timezone:doc.timezone,status:doc.status,version:doc.version,
    checks:doc.checks,note:doc.note,nextAction:doc.nextAction,nextDay:doc.nextDay??null,analysisId:doc.analysisId?String(doc.analysisId):null,
    completedAt:doc.completedAt??null,createdAt:doc.createdAt,updatedAt:doc.updatedAt,
    ...(history?{history:doc.history.map(({at,by,action,day,note,checks,nextAction,nextDay})=>({at,by:String(by),action,day,note,checks,nextAction:nextAction??'',nextDay:nextDay??null}))}:{}),
  };
}
async function taskOrThrow(id:string,actor:AuthUser,session?:ClientSession) {
  const query=SalesWorkTask.findOne({_id:id,...taskScope(actor)});
  if(session)query.session(session);
  const task=await query;
  if(!task)throw ApiError.notFound('工作安排不存在或无权访问');
  const customer=await Customer.findOne({_id:task.customerId,...ownedCustomerScope(actor)}).session(session??null);
  if(!customer)throw ApiError.notFound('客户已转交、归档或无权访问');
  return {task,customer};
}
function event(actor:AuthUser,action:SalesWorkEvent['action'],day:string,note=''):SalesWorkEvent {
  return {at:new Date(),by:new Types.ObjectId(actor.id),action,day,note,checks:[]};
}

/** The worker and salesperson share one frozen daily roster; preparation never sends. */
export async function prepareSalesWork(actor:AuthUser,requestedDay?:string) {
  const context=await calendar(actor,requestedDay);
  if(context.day!==context.today)throw ApiError.badRequest('只能同步今天的自动开发安排');
  const config=context.config;
  if(!config)return {prepared:0,day:context.day,timezone:context.timezone};
  const roster=await lockOutreachDay(config);
  if(!roster)return {prepared:0,day:context.day,timezone:context.timezone};
  const scope={projectId:config.projectId,campaignId:config._id,userId:new Types.ObjectId(actor.id),_id:{$in:roster.enrollmentIds}};
  const enrolled=await OutreachAutomationEnrollment.find(scope).select('_id customerId').lean();
  const customers=await Customer.find({...ownedCustomerScope(actor),_id:{$in:enrolled.map(e=>e.customerId)}}).select('_id').lean();
  const allowed=new Set(customers.map(c=>String(c._id)));
  const selected=new Set(enrolled.map(e=>String(e.customerId)));
  let prepared=0;
  for(const customerId of selected) {
    if(!allowed.has(customerId))continue;
    const sourceKey=`automation:${config._id}:${context.day}:${customerId}`;
    const pred={...taskScope(actor),sourceKey};
    try {
      const result=await SalesWorkTask.updateOne(pred,{$setOnInsert:{...pred,customerId:new Types.ObjectId(customerId),campaignId:config._id,
        sourceKind:'automation',title:'研究客户并准备针对性开发',reason:'自动开发今日已安排此客户，人工补充客户研究、切入点与下一步。',
        originDay:context.day,plannedDay:context.day,timezone:context.timezone,status:'pending',version:0,checks:[],note:'',nextAction:'',history:[event(actor,'arranged',context.day)],createdAt:new Date(),updatedAt:new Date()}},
      {upsert:true,runValidators:true,timestamps:false});
      prepared+=result.upsertedCount;
    } catch(error) { if((error as {code?:number}).code!==11000)throw error; }
  }
  return {prepared,day:context.day,timezone:context.timezone};
}

async function reviewCustomers(actor:AuthUser,tasks:Pick<ISalesWorkTask,'campaignId'|'originDay'>[]) {
  const campaigns=[...new Set(tasks.flatMap(t=>t.campaignId?[String(t.campaignId)]:[]))];
  if(!campaigns.length)return new Set<string>();
  const configs=await OutreachAutomationConfig.find({projectId:requireProjectId(actor),userId:actor.id,_id:{$in:campaigns}}).lean();
  for(const config of configs)await refreshOutreachDayReview(config);
  const days=await OutreachAutomationDay.find({projectId:requireProjectId(actor),$or:tasks.filter(t=>t.campaignId).map(t=>({campaignId:t.campaignId,day:t.originDay}))}).lean();
  const rows=await OutreachAutomationEnrollment.find({projectId:requireProjectId(actor),userId:actor.id,campaignId:{$in:campaigns},_id:{$in:days.flatMap(d=>d.reviewEnrollmentIds)}}).select('_id customerId').lean();
  const people=new Map(rows.map(r=>[String(r._id),String(r.customerId)]));
  return new Set(days.flatMap(d=>d.reviewEnrollmentIds.map(id=>`${d.campaignId}:${d.day}:${people.get(String(id))}`)));
}
const needsReview=(held:Set<string>,task:Pick<ISalesWorkTask,'campaignId'|'originDay'|'customerId'>)=>held.has(`${task.campaignId}:${task.originDay}:${task.customerId}`);

export async function listSalesWork(actor:AuthUser,input:SalesWorkList) {
  const context=await calendar(actor,input.day);
  const visible=await Customer.distinct('_id',ownedCustomerScope(actor));
  const base={...taskScope(actor),customerId:{$in:visible}};
  // A deferral changes the due day, not membership in the original daily cohort.
  const today={...base,$or:[{plannedDay:context.day},{originDay:context.day}]};
  const overdue={...base,plannedDay:{$lt:context.day},status:active};
  const [totalToday,pending,inProgress,completed,overdueCount]=await Promise.all([
    SalesWorkTask.countDocuments(today),SalesWorkTask.countDocuments({...today,status:'pending'}),
    SalesWorkTask.countDocuments({...today,status:'in_progress'}),SalesWorkTask.countDocuments({...today,status:'completed'}),SalesWorkTask.countDocuments(overdue),
  ]);
  const query:Record<string,unknown>= input.view==='overdue'?overdue:input.view==='completed'?{...base,completedDay:context.day,status:'completed'}:input.view==='history'?{...base,$or:[{plannedDay:{$lte:context.day}},{originDay:{$lte:context.day}}]}:{...today};
  if(input.search) {
    const pattern=new RegExp(escapeRegExp(input.search),'i');
    const matches=await Customer.distinct('_id',{...ownedCustomerScope(actor),$or:[{name:pattern},{company:pattern}]});
    query.$and=[{ $or:[{title:pattern},{customerId:{$in:matches}}] }];
  }
  const [rows,total]=await Promise.all([SalesWorkTask.find(query).sort({plannedDay:1,createdAt:1,_id:1}).skip((input.page-1)*LIMIT).limit(LIMIT).lean(),SalesWorkTask.countDocuments(query)]);
  const people=await Customer.find({...ownedCustomerScope(actor),_id:{$in:rows.map(r=>r.customerId)}}).select('name company').lean();
  const names=new Map(people.map(c=>[String(c._id),c]));
  const held=rows.length?await reviewCustomers(actor,rows):new Set<string>();
  return {day:context.day,timezone:context.timezone,target:context.target,items:rows.map(r=>({...taskDto(r),reviewRequired:needsReview(held,r),customer:{name:names.get(String(r.customerId))?.name??'',company:names.get(String(r.customerId))?.company??''}})),
    total,page:input.page,limit:LIMIT,stats:{total:totalToday,pending,inProgress,completed,overdue:overdueCount}};
}

export async function getSalesWork(id:string,actor:AuthUser) {
  const {task,customer}=await taskOrThrow(id,actor);
  const held=await reviewCustomers(actor,[task]);
  const automation=task.campaignId?await DevelopmentLetter.find({projectId:task.projectId,customerId:task.customerId,automationCampaignId:task.campaignId})
    .sort({createdAt:-1}).limit(8).select('_id status sentAt scheduledAt createdAt outreachStep channel').lean():[];
  return {task:{...taskDto(task,true),reviewRequired:needsReview(held,task)},customer:{id:customer.id,name:customer.name,company:customer.company??'',website:customer.website??'',
    industry:customer.industry??'',country:customer.country??'',interestedProducts:customer.interestedProducts??'',lastContactAt:customer.lastContactAt??null,status:customer.status},
    automation:automation.map(l=>({id:String(l._id),status:l.status,at:l.sentAt??l.scheduledAt??l.createdAt,step:l.outreachStep??null,channel:l.channel}))};
}

/** Complete and create the next dated task atomically. Research never simulates contact. */
export async function updateSalesWork(id:string,input:UpdateSalesWork,actor:AuthUser) {
  const initial=await taskOrThrow(id,actor);
  const requestHash=hash(input);
  const repeat=initial.task.history.find(h=>h.requestKey===input.requestKey);
  if(repeat){if(repeat.requestHash!==requestHash)throw ApiError.conflict('请求标识已用于其他操作');return {task:taskDto(initial.task,true),idempotent:true};}
  let result:SalesWorkTaskDocument|undefined;
  let idempotent=false;
  await SalesWorkTask.db.transaction(async session=>{
    const {task}=await taskOrThrow(id,actor,session);
    const replay=task.history.find(h=>h.requestKey===input.requestKey);
    if(replay){if(replay.requestHash!==requestHash)throw ApiError.conflict('请求标识已用于其他操作');result=task;idempotent=true;return;}
    if(task.version!==input.expectedVersion)throw ApiError.conflict('这项任务已被更新，请重新加载后再保存');
    if(task.status==='completed')throw ApiError.conflict('任务已经完成，不能覆盖原成果');
    const note=input.note??task.note;
    const nextAction=input.nextAction??task.nextAction;
    const nextDay=input.nextDay===undefined?task.nextDay:input.nextDay??undefined;
    const today=dayIn(task.timezone);
    if(input.action==='complete'&&!note.trim())throw ApiError.badRequest('请先记录这轮人工开发的实际成果');
    if(input.action==='defer'&&(!note.trim()||!nextDay||nextDay<=today))throw ApiError.badRequest('请填写延期原因并选择以后的日期');
    if(input.action==='complete'&&nextDay&&(!nextAction.trim()||nextDay<=today))throw ApiError.badRequest('请填写下一步，并选择以后的日期');
    if(input.analysisId) {
      const analysis=await AgentCustomerAnalysis.findOne({_id:input.analysisId,projectId:task.projectId,userId:new Types.ObjectId(actor.id),customerId:task.customerId}).session(session);
      if(!analysis)throw ApiError.notFound('AI 研究结果不存在或不属于当前客户');
      task.analysisId=analysis._id;
    }
    task.note=note;task.checks=input.checks??task.checks;task.nextAction=nextAction;task.nextDay=nextDay;
    if(input.action==='complete'){task.status='completed';task.completedAt=new Date();task.completedDay=today;}
    else if(input.action==='defer'){task.plannedDay=nextDay!;task.status='pending';task.nextDay=undefined;}
    else task.status='in_progress';
    task.version++;
    task.history.push({...event(actor,input.action,task.plannedDay,note),checks:[...task.checks],nextAction,nextDay,requestKey:input.requestKey,requestHash});
    await task.save({session});
    if(input.action==='complete'&&nextDay) {
      await SalesWorkTask.create([{projectId:task.projectId,customerId:task.customerId,assignedTo:task.assignedTo,
        sourceKey:`next:${task._id}:${input.expectedVersion}`,sourceKind:'next_step',sourceTaskId:task._id,campaignId:task.campaignId,
        title:nextAction,reason:'来自上一轮人工开发记录的下一步安排。',originDay:nextDay,plannedDay:nextDay,timezone:task.timezone,
        history:[event(actor,'arranged',nextDay,note)]}],{session});
    }
    result=task;
  });
  return {task:taskDto(result!,true),idempotent};
}
