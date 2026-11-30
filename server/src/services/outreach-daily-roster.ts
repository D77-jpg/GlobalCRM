import { Types } from 'mongoose';
import { Customer, DevelopmentLetter } from '../models';
import { AgentTask } from '../models/AgentTask';
import { OutreachAutomationDay, OutreachAutomationEnrollment, type IOutreachAutomationConfig } from '../models/OutreachAutomation';
import { dayIn } from './outreach-timezone';
import { ApiError } from '../utils/ApiError';
import { isCircuitRejectError } from './outreach-task-errors';

type Config = Pick<IOutreachAutomationConfig,'projectId'|'userId'|'timezone'|'dailyLimit'|'rolloutMode'> & {_id:Types.ObjectId};
export function outreachDayLimit(config:Pick<IOutreachAutomationConfig,'dailyLimit'|'rolloutMode'>) {
  return config.rolloutMode==='pilot'?Math.min(5,config.dailyLimit):config.dailyLimit;
}
export async function readOutreachDay(config:Config,now=new Date()) {
  const day=await OutreachAutomationDay.findOne({projectId:config.projectId,campaignId:config._id,day:dayIn(config.timezone,now)}).lean();
  return day?.rosterLockedAt?day:null;
}
/** Capture durable failure before a recovery sweep can change its status. */
export async function refreshOutreachDayReview(config:Config,now=new Date()) {
  const bucket=await readOutreachDay(config,now);
  if(!bucket)return null;
  const rows=await OutreachAutomationEnrollment.find({projectId:config.projectId,campaignId:config._id,userId:config.userId,_id:{$in:bucket.enrollmentIds}})
    .select('_id customerId currentStep taskIds status pauseOrigin pausedAt updatedAt').lean();
  const tasks=await AgentTask.find({projectId:config.projectId,userId:config.userId,_id:{$in:rows.flatMap(r=>r.taskIds)},status:'failed'})
    .select('_id outreachStep error updatedAt').lean();
  const failedTasks=new Map(tasks.filter(t=>!isCircuitRejectError(t.error)&&dayIn(config.timezone,t.updatedAt)===bucket.day).map(t=>[String(t._id),t]));
  const known=new Set(bucket.reviewEnrollmentIds.map(String));
  const failed=rows.filter(row=>!known.has(String(row._id))&&(
    ((['failed','blocked'].includes(row.status)||(row.status==='paused'&&row.pauseOrigin==='system'))
      &&dayIn(config.timezone,row.status==='paused'?(row.pausedAt??row.updatedAt):row.updatedAt)===bucket.day)
    ||row.taskIds.some(id=>{const task=failedTasks.get(String(id));return task&&Number(task.outreachStep??1)>row.currentStep;})
  )).map(row=>row._id);
  if(failed.length)await OutreachAutomationDay.updateOne({_id:bucket._id,projectId:config.projectId,campaignId:config._id},{$addToSet:{reviewEnrollmentIds:{$each:failed}}});
  return failed.length?await readOutreachDay(config,now):bucket;
}
export async function allowedOutreachDayIds(config:Config,now=new Date()):Promise<Types.ObjectId[]|undefined> {
  const bucket=await refreshOutreachDayReview(config,now);
  if(!bucket)return undefined;
  const held=new Set(bucket.reviewEnrollmentIds.map(String));
  return bucket.enrollmentIds.filter(id=>!held.has(String(id)));
}

/** One atomic plan, shared by the automatic worker and manual work. No sends or campaign activation. */
export async function lockOutreachDay(config:Config,now=new Date()) {
  const existing=await readOutreachDay(config,now);
  if(existing)return refreshOutreachDayReview(config,now);
  const day=dayIn(config.timezone,now),limit=outreachDayLimit(config);
  const scope={projectId:config.projectId,campaignId:config._id,userId:config.userId};
  const entries=await OutreachAutomationEnrollment.find(scope).sort({nextRunAt:1,_id:1}).lean();
  const people=await Customer.find({projectId:config.projectId,ownerId:config.userId,archivedAt:{$exists:false},_id:{$in:entries.map(e=>e.customerId)}})
    .select('_id email status letterCount outreachStep outreachAbandonedAt outreachRepliedAt').lean();
  const visible=new Map(people.map(c=>[String(c._id),c]));
  const byCustomer=new Map(entries.map(e=>[String(e.customerId),e]));
  const prior=await OutreachAutomationDay.findOne({projectId:config.projectId,campaignId:config._id,day:{$lt:day},rosterLockedAt:{$exists:true}}).sort({day:-1}).lean();
  const previousReview=new Set(prior?.reviewEnrollmentIds.map(String)??[]);
  const tasks=await AgentTask.find({projectId:config.projectId,userId:config.userId,_id:{$in:entries.flatMap(e=>e.taskIds)}}).select('_id customerId createdAt draftId').lean();
  const start=new Date(Date.parse(day+'T00:00:00Z')-14*3600000),end=new Date(Date.parse(day+'T00:00:00Z')+38*3600000);
  const letters=await DevelopmentLetter.find({projectId:config.projectId,automationCampaignId:config._id,
    $or:[{sentAt:{$gte:start,$lt:end}},{scheduledAt:{$gte:start,$lt:end}},{createdAt:{$gte:start,$lt:end}}]})
    .select('customerId sentAt scheduledAt createdAt status agentTaskId').sort({createdAt:1,_id:1}).lean();
  const delivered=letters.filter(l=>['sent','opened'].includes(l.status)&&l.sentAt&&dayIn(config.timezone,l.sentAt)===day);
  const actual=[...new Set(delivered.map(l=>String(l.customerId)))].filter(id=>visible.has(id)&&byCustomer.has(id));
  if(actual.length>limit)throw ApiError.conflict('今天已有超过当前额度的实际发送记录，请主管复核后再固定名单');
  const selected=new Map<string,Types.ObjectId>();
  const add=(customerId:string)=>{const row=byCustomer.get(customerId);if(row&&visible.has(customerId)&&selected.size<limit)selected.set(customerId,row._id);};
  actual.forEach(add);
  for(const letter of letters)if(dayIn(config.timezone,letter.sentAt??letter.scheduledAt??letter.createdAt)===day)add(String(letter.customerId));
  for(const task of tasks)if(task.customerId&&!task.draftId&&dayIn(config.timezone,task.createdAt)===day)add(String(task.customerId));
  const eligible=(row:typeof entries[number])=>{
    const c=visible.get(String(row.customerId));
    return c&&c.email&&!c.outreachAbandonedAt&&!c.outreachRepliedAt&&Number(c.outreachStep??0)<3
      &&(c.status==='pending'||(c.status==='contacted'&&(Number(c.letterCount??0)>0||Number(c.outreachStep??0)>0)))
      &&dayIn(config.timezone,row.nextRunAt)<=day;
  };
  // Yesterday's review entries are reconsidered first; all original send guards still run.
  for(const row of entries)if(previousReview.has(String(row._id))&&row.status!=='completed'&&row.status!=='blocked'&&row.pauseOrigin!=='manual'&&eligible(row))add(String(row.customerId));
  for(const row of entries)if((row.status==='active'||(row.status==='paused'&&row.pauseOrigin==='system')||row.status==='failed')&&eligible(row))add(String(row.customerId));
  if(!selected.size)return null;
  const filter={projectId:config.projectId,campaignId:config._id,day};
  try {
    await OutreachAutomationDay.findOneAndUpdate({...filter,rosterLockedAt:{$exists:false}},
      {$set:{rosterLockedAt:now,rosterLimit:limit,enrollmentIds:[...selected.values()],reviewEnrollmentIds:[]},$setOnInsert:{...filter,sent:0}},
      {upsert:true,new:true,runValidators:true});
  } catch(error){if((error as {code?:number}).code!==11000)throw error;}
  const locked=await refreshOutreachDayReview(config,now);
  if(!locked)throw ApiError.conflict('今日名单正在生成，请重试');
  return locked;
}
