import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createServer, type Server } from 'node:http';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

process.env.NODE_ENV='test'; process.env.AI_PROVIDER='mock'; process.env.MAIL_TRANSPORT='mock'; process.env.API_RATE_LIMIT_MAX='100000';
let mongo:MongoMemoryReplSet,server:Server,base='',projectId='',customerId='',otherProject='';
const jars:Record<string,Record<string,string>>={};
const tag=(r:{id:string;updatedAt:string})=>`"rfq:${r.id}:${Date.parse(r.updatedAt)}"`;
async function req(method:string,path:string,body?:unknown,condition?:string,actor='sales',project=projectId){
 const jar=jars[actor];const headers:Record<string,string>={cookie:Object.entries(jar).map(([k,v])=>`${k}=${v}`).join('; '),'x-csrf-token':jar.cdlm_csrf,'x-project-id':project};
 if(body!==undefined)headers['content-type']='application/json';if(condition!==undefined)headers['if-match']=condition;
 return fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
}
async function rfq(){const r=await req('POST','/workbench/rfqs',{customerId,title:'Synthetic RFQ',lines:[{product:'Fixture pouch',qty:'500',material:'cotton',size:'20 x 25 cm',logo:'one colour',pricingStatus:'pending'}]});assert.equal(r.status,201);return(await r.json()).data;}
async function fresh(id:string){const r=await req('GET','/workbench/rfqs');assert.equal(r.status,200);return(await r.json()).data.find((r:{id:string})=>r.id===id);}
before(async()=>{
 mongo=await MongoMemoryReplSet.create({replSet:{count:1}});await mongoose.connect(mongo.getUri('rfq_concurrency'));
 const models=await import('../src/models');const org=await models.Organization.create({name:'Synthetic RFQ Org',slug:'rfq-lock',plan:'growth'});
 const project=await models.Project.create({organizationId:org._id,name:'Fictional project',slug:'rfq-lock',code:'RL',companyName:'Fictional',mailProfileKey:'default'});projectId=project.id;
 otherProject=(await models.Project.create({organizationId:org._id,name:'Other fictional project',slug:'rfq-other',code:'RO',companyName:'Fictional',mailProfileKey:'default'})).id;
 const password='Isolated-Synthetic-Rfq-Only!';const sales=await models.User.create({organizationId:org._id,username:'rfq-sales',passwordHash:await models.hashPassword(password),role:'user',projectIds:[projectId,otherProject]});
 await models.User.create({organizationId:org._id,username:'rfq-outsider',passwordHash:await models.hashPassword(password),role:'user',projectIds:[projectId]});
 customerId=(await models.Customer.create({organizationId:org._id,projectId,ownerId:sales._id,name:'Fictional buyer',email:'rfq@example.test',status:'pending'})).id;
 await Promise.all([models.CustomerRfq.init(),models.Quotation.init()]);
 server=createServer((await import('../src/app')).createApp());await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const address=server.address();assert(address&&typeof address==='object');base=`http://127.0.0.1:${address.port}/api`;
 for(const actor of ['sales','outsider']){const r=await fetch(base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'rfq-'+actor,password})});assert.equal(r.status,200);const jar:Record<string,string>={};for(const c of r.headers.getSetCookie()){const p=c.split(';')[0],i=p.indexOf('=');jar[p.slice(0,i)]=p.slice(i+1);}jars[actor]=jar;}
});
after(async()=>{server?.closeAllConnections();if(server)await new Promise<void>(r=>server.close(()=>r()));await mongoose.disconnect();await mongo?.stop();});

test('an old RFQ page cannot overwrite a saved material or quantity',async()=>{
 const r=await rfq(),path='/workbench/rfqs/'+r.id;assert.equal((await req('PUT',path,{title:'First save',lines:[{product:'Fixture pouch',qty:'680',material:'70% linen / 30% cotton'}]},tag(r))).status,200);
 const stale=await req('PUT',path,{title:'Old overwrite'},tag(r));assert.equal(stale.status,412);assert.equal((await stale.json()).error.code,'CONFLICT');
 const saved=await fresh(r.id);assert.equal(saved.title,'First save');assert.equal(saved.lines[0].qty,'680');assert.equal(saved.lines[0].material,'70% linen / 30% cotton');
});
test('simultaneous RFQ writes have one winner and preserve one complete record',async()=>{
 const r=await rfq();const results=await Promise.all(['A','B'].map(title=>req('PUT','/workbench/rfqs/'+r.id,{title},tag(r))));assert.deepEqual(results.map(r=>r.status).sort(),[200,412]);assert(['A','B'].includes((await fresh(r.id)).title));
});
test('old delete and conversion cannot remove or quote newer specifications',async()=>{
 const r=await rfq(),path='/workbench/rfqs/'+r.id;await req('PUT',path,{title:'New specifications'},tag(r));
 for(const[method,url,body]of [['DELETE',path,undefined],['POST',path+'/convert-quotation',{}]]as const)assert.equal((await req(method,url,body,tag(r))).status,412);
 const current=await fresh(r.id);assert.equal(current.title,'New specifications');assert.equal(current.quotationId,undefined);
 const {Quotation}=await import('../src/models');assert.equal(await Quotation.countDocuments({rfqSourceId:r.id}),0);
});
test('current condition converts once, repeats read the linked quotation, and changes invalidate the old condition',async()=>{
 const r=await rfq(),path='/workbench/rfqs/'+r.id;const response=await req('POST',path+'/convert-quotation',{},tag(r));assert.equal(response.status,201);const converted=(await response.json()).data;
 assert.equal(converted.quotation.items[0].quantity,500);assert.equal(converted.quotation.items[0].pricingStatus,'pending');assert.equal(converted.rfq.quotationId,converted.quotation.id);
 assert.equal((await req('POST',path+'/convert-quotation',{},tag(r))).status,412);
 const replay=await req('POST',path+'/convert-quotation',{},tag(converted.rfq));assert.equal(replay.status,201);assert.equal((await replay.json()).data.quotation.id,converted.quotation.id);
 const {Quotation}=await import('../src/models');assert.equal(await Quotation.countDocuments({rfqSourceId:r.id}),1);
});
test('concurrent conversion creates exactly one linked quotation',async()=>{
 const r=await rfq();const results=await Promise.all([0,1].map(()=>req('POST','/workbench/rfqs/'+r.id+'/convert-quotation',{},tag(r))));assert.deepEqual(results.map(r=>r.status).sort(),[201,412]);
 const {Quotation}=await import('../src/models');const quotes=await Quotation.find({rfqSourceId:r.id});assert.equal(quotes.length,1);assert.equal((await fresh(r.id)).quotationId,quotes[0].id);
});
test('an edit racing a conversion never creates a quotation from overwritten specifications',async()=>{
 const r=await rfq(),path='/workbench/rfqs/'+r.id;
 const [edit,convert]=await Promise.all([req('PUT',path,{lines:[{product:'Changed pouch',qty:'750',material:'linen'}]},tag(r)),req('POST',path+'/convert-quotation',{},tag(r))]);
 assert.deepEqual([edit.status,convert.status].sort(),edit.status===200?[200,412]:[201,412]);
 const current=await fresh(r.id),{Quotation}=await import('../src/models');const quotes=await Quotation.find({rfqSourceId:r.id});
 if(edit.status===200){assert.equal(current.lines[0].qty,'750');assert.equal(quotes.length,0);}else{assert.equal(quotes.length,1);assert.equal(current.quotationId,quotes[0].id);assert.equal(current.lines[0].qty,'500');assert.equal(quotes[0].items[0].quantity,500);}
});
test('a rejected conversion rolls back quotation creation and RFQ timestamp',async()=>{
 const r=await rfq();const {CustomerRfq}=await import('../src/models');const original=CustomerRfq.prototype.save;let injected=false;
 CustomerRfq.prototype.save=async function(...args:Parameters<typeof original>){if(this.id===r.id&&this.quotationId&&!injected){injected=true;throw new Error('synthetic rollback point');}return original.apply(this,args);};
 try{assert.equal((await req('POST','/workbench/rfqs/'+r.id+'/convert-quotation',{},tag(r))).status,500);}finally{CustomerRfq.prototype.save=original;}
 assert(injected);const {Quotation}=await import('../src/models');assert.equal(await Quotation.countDocuments({rfqSourceId:r.id}),0);const after=await fresh(r.id);assert.equal(after.updatedAt,r.updatedAt);assert.equal(after.quotationId,undefined);
 assert.equal((await req('POST','/workbench/rfqs/'+r.id+'/convert-quotation',{},tag(r))).status,201);
});
test('permissions apply before preconditions; invalid and foreign conditions fail closed',async()=>{
 const r=await rfq(),path='/workbench/rfqs/'+r.id;assert.equal((await req('PUT',path,{title:'Forbidden'},tag(r),'outsider')).status,404);assert.equal((await req('PUT',path,{title:'Wrong project'},tag(r),'sales',otherProject)).status,404);
 for(const value of ['*','W/'+tag(r),tag(r)+', '+tag(r),'"rfq:bad:1"','"rfq:'+r.id+':0"'])assert.equal((await req('PUT',path,{title:'Invalid'},value)).status,400);
 const other=await rfq();assert.equal((await req('PUT',path,{title:'Wrong object'},tag(other))).status,412);
});
test('legacy requests stay compatible and same-millisecond saves still advance timestamps',async()=>{
 let r=await rfq();const original=Date.now,fixed=Date.parse(r.updatedAt);Date.now=()=>fixed;
 try{for(let i=0;i<3;i++){const response=await req('PUT','/workbench/rfqs/'+r.id,{notes:'saved '+i},tag(r));assert.equal(response.status,200);const next=(await response.json()).data;assert(Date.parse(next.updatedAt)>Date.parse(r.updatedAt));r=next;}}finally{Date.now=original;}
 assert.equal((await req('PUT','/workbench/rfqs/'+r.id,{notes:'Legacy caller'})).status,200);r=await fresh(r.id);assert.equal((await req('DELETE','/workbench/rfqs/'+r.id,undefined,tag(r))).status,200);assert.equal(await fresh(r.id),undefined);
});
test('the separate RFQ precondition contract is frozen',()=>{
 const contract=JSON.parse(readFileSync(resolve(process.cwd(),'tests/fixtures/rfq-preconditions-v1.json'),'utf8'));assert.deepEqual(contract,{version:1,header:'If-Match',format:'"rfq:<id>:<updatedAtMilliseconds>"',staleStatus:412,staleCode:'CONFLICT',legacyWithoutHeader:'compatible',bodyAndCollectionChanges:false});
});
