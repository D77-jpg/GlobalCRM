export type SalesWorkCheck = 'profile'|'signals'|'fit'|'approach';
export type SalesWorkStatus = 'pending'|'in_progress'|'completed';
export interface SalesWorkTask {
  id:string;customerId:string;assignedTo:string;sourceKind:'automation'|'next_step';title:string;reason:string;
  originDay:string;plannedDay:string;timezone:string;status:SalesWorkStatus;version:number;checks:SalesWorkCheck[];note:string;nextAction:string;
  nextDay:string|null;analysisId:string|null;completedAt:string|null;createdAt:string;updatedAt:string;reviewRequired?:boolean;
  history?:{at:string;by:string;action:'arranged'|'start'|'save'|'complete'|'defer';day:string;note:string;checks:SalesWorkCheck[];nextAction:string;nextDay:string|null}[];
}
export interface SalesWorkList {
  day:string;timezone:string;target:number|null;items:(SalesWorkTask&{customer:{name:string;company:string}})[];
  total:number;page:number;limit:number;stats:{total:number;pending:number;inProgress:number;completed:number;overdue:number};
}
export interface SalesWorkDetail {
  task:SalesWorkTask;customer:{id:string;name:string;company:string;website:string;industry:string;country:string;interestedProducts:string;lastContactAt:string|null;status:string};
  automation:{id:string;status:string;at:string;step:number|null;channel:'mock'|'smtp'}[];
}
