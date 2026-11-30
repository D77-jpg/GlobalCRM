import assert from 'node:assert/strict';
import { before,after,test } from 'node:test';
import { createServer,type Server } from 'node:http';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
const contract=JSON.parse(readFileSync(resolve(process.cwd(),'tests/fixtures/quotation-preconditions-v1.json'),'utf8'));

process.env.NODE_ENV='test';process.env.AI_PROVIDER='mock';process.env.MAIL_TRANSPORT='mock';process.env.API_RATE_LIMIT_MAX='100000';
let mongo:MongoMemoryReplSet,server:Server,base='',projectId='',customerId='',otherProject='',salesId='';
const jars:Record<string,Record<string,string>>={};
async function req(actor:string,method:string,path:string,body?:unknown,tag?:string,project=projectId){
 const jar=jars[actor]??{};
 const headers:Record<string,string>={cookie:Object.entries(jar).map(([k,v])=>`${k}=${v}`).join('; '),'x-project-id':project};
 if(body!==undefined)headers['content-type']='application/json';if(method!=='GET'&&jar.cdlm_csrf)headers['x-csrf-token']=jar.cdlm_csrf;if(tag!==undefined)headers['if-match']=tag;
 return fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
}
async function quote(){
 const r=await req('sales','POST','/quotations',{customerId,title:'Synthetic concurrent quote',items:[{productName:'Fixture bag',quantity:500,unitPrice:2}],currency:'USD',status:'draft'});assert.equal(r.status,201);return (await r.json()).data;
}
const tag=(q:{id:string;version:number})=>`"quotation:${q.id}:${q.version}"`;
const editPath=(q:{id:string})=>`/customers/${customerId}/quotations/${q.id}`;
before(async()=>{
 mongo=await MongoMemoryReplSet.create({replSet:{count:1}});await mongoose.connect(mongo.getUri('quotation_concurrency'));
 const models=await import('../src/models');const org=await models.Organization.create({name:'Synthetic Quote Org',slug:'quote-lock-test',plan:'starter',subscriptionStatus:'active',limits:{users:10,projects:5,monthlyEmails:10000,monthlyAiTokens:2_000_000,storageBytes:1e9}});
 const project=await models.Project.create({organizationId:org._id,name:'Synthetic Lock Project',slug:'quote-lock',code:'LOCK',companyName:'Synthetic Co',mailProfileKey:'default'});projectId=project.id;
 otherProject=(await models.Project.create({organizationId:org._id,name:'Other Isolated Project',slug:'quote-other',code:'OTHER',companyName:'Synthetic Co',mailProfileKey:'default'})).id;
 const users=[];for(const actor of ['admin','sales','outsider']){const u=await models.User.create({username:'quote-lock-'+actor,passwordHash:await models.hashPassword('Synthetic-Quote-Only-Str0ng!'),displayName:'Synthetic '+actor,role:actor==='admin'?'admin':'user',organizationId:org._id,projectIds:[project._id,otherProject],defaultProjectId:project._id});users.push(u);if(actor==='sales')salesId=u.id;}
 customerId=(await models.Customer.create({organizationId:org._id,projectId:project._id,ownerId:salesId,name:'Synthetic Buyer',email:'quote@example.test',status:'pending'})).id;
 await models.Quotation.init();
 const {createApp}=await import('../src/app');server=createServer(createApp());await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address();assert(address&&typeof address==='object');base=`http://127.0.0.1:${address.port}/api`;
 for(const actor of ['admin','sales','outsider']){const response=await fetch(base+'/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'quote-lock-'+actor,password:'Synthetic-Quote-Only-Str0ng!'})});assert.equal(response.status,200);const jar:Record<string,string>={};for(const cookie of response.headers.getSetCookie()){const pair=cookie.split(';')[0],i=pair.indexOf('=');jar[pair.slice(0,i)]=pair.slice(i+1);}jars[actor]=jar;}
});
after(async()=>{server?.closeAllConnections();if(server)await new Promise<void>(resolve=>server.close(()=>resolve()));await mongoose.disconnect();await mongo?.stop();});

test('both quote detail endpoints expose the same version ETag',async()=>{
 const q=await quote();for(const path of ['/quotations/'+q.id,editPath(q)]){const r=await req('sales','GET',path);assert.equal(r.status,200);assert.equal(r.headers.get('etag'),tag(q));assert.equal((await r.json()).data.version,q.version);}
});
test('a later stale browser cannot overwrite an earlier saved quote',async()=>{
 const q=await quote(),path=editPath(q);const alice=await req('admin','GET','/quotations/'+q.id),bob=await req('sales','GET','/quotations/'+q.id);const etag=alice.headers.get('etag')!;assert.equal(etag,bob.headers.get('etag'));
 const saved=await req('admin','PUT',path,{title:'First saved price',items:[{productName:'Updated bag',quantity:500,unitPrice:3}]},etag);assert.equal(saved.status,200);
 const stale=await req('sales','PUT',path,{title:'Old browser overwrite',items:[{productName:'Old bag',quantity:100,unitPrice:1}]},etag);assert.equal(stale.status,contract.staleStatus);assert.equal((await stale.json()).error.code,contract.staleCode);
 const latest=(await (await req('sales','GET','/quotations/'+q.id)).json()).data;assert.equal(latest.title,'First saved price');assert.equal(latest.totalAmount,1500);assert.equal(latest.version,q.version+1);
});
test('two actual concurrent saves have one winner, one version conflict and one increment',async()=>{
 const q=await quote();const results=await Promise.all(['A','B'].map(title=>req('sales','PUT',editPath(q),{title},tag(q))));assert.deepEqual(results.map(r=>r.status).sort(),[200,412]);
 const data=(await (await req('sales','GET','/quotations/'+q.id)).json()).data;assert(['A','B'].includes(data.title));assert.equal(data.version,q.version+1);
});
test('stale status, approval and delete requests do not alter the newer quote',async()=>{
 const q=await quote();assert.equal((await req('sales','PUT',editPath(q),{title:'Newer text'},tag(q))).status,200);
 for(const [method,path,body] of [
  ['PUT',editPath(q)+'/status',{status:'draft'}],['POST','/quotations/'+q.id+'/submit-approval',{}],['POST','/quotations/'+q.id+'/review-approval',{decision:'approved'}],['DELETE',editPath(q),undefined],
 ] as const)assert.equal((await req('admin',method,path,body,tag(q))).status,412,path);
 const data=(await (await req('sales','GET','/quotations/'+q.id)).json()).data;assert.equal(data.title,'Newer text');assert.equal(data.status,'draft');assert.notEqual(data.approvalStatus,'approved');assert.equal(data.version,q.version+1);
});
test('stale bulk entry rolls back the whole batch and leaves customer stage unchanged',async()=>{
 const a=await quote(),b=await quote();await req('sales','PUT',editPath(b),{title:'Newer B'},tag(b));
 const r=await req('sales','POST','/quotations/bulk/status',{status:'draft',entries:[{customerId,quotationId:a.id,expectedVersion:a.version},{customerId,quotationId:b.id,expectedVersion:b.version}]});assert.equal(r.status,412);
 const freshA=(await (await req('sales','GET','/quotations/'+a.id)).json()).data;assert.equal(freshA.version,a.version);assert.equal((await (await req('sales','GET','/customers/'+customerId)).json()).data.status,'pending');
});
test('weak, wildcard, foreign and multiple If-Match tags fail closed',async()=>{
 const q=await quote();for(const value of ['*','W/'+tag(q),tag(q)+', '+tag(q),'"quotation:bad:1"','"quotation:'+q.id+':0"'])assert.equal((await req('sales','PUT',editPath(q),{title:'Must not save'},value)).status,400);
 const other=await quote();assert.equal((await req('sales','PUT',editPath(q),{title:'Must not save'},tag(other))).status,412);
});
test('a valid version cannot bypass customer or project permissions',async()=>{
 const q=await quote();assert.equal((await req('outsider','PUT',editPath(q),{title:'No access'},tag(q))).status,404);assert.equal((await req('sales','PUT',editPath(q),{title:'Wrong brand'},tag(q),otherProject)).status,404);
});
test('current version permits a save and legacy callers retain explicit compatibility',async()=>{
 const q=await quote();const r=await req('sales','PUT',editPath(q),{title:'Correct current version'},tag(q));assert.equal(r.status,200);const saved=(await r.json()).data;assert.equal(saved.version,q.version+1);
 assert.equal((await req('sales','PUT',editPath(q),{notes:'Legacy compatibility caller'})).status,200);
});
test('fresh status, approval and delete conditions all succeed and advance versions',async()=>{
 let q=await quote();const state=await req('sales','PUT',editPath(q)+'/status',{status:'draft'},tag(q));assert.equal(state.status,200);q=(await state.json()).data;
 const submitted=await req('sales','POST','/quotations/'+q.id+'/submit-approval',{},tag(q));assert.equal(submitted.status,200);q=(await submitted.json()).data;assert.equal(q.approvalStatus,'pending_approval');
 const reviewed=await req('admin','POST','/quotations/'+q.id+'/review-approval',{decision:'approved'},tag(q));assert.equal(reviewed.status,200);q=(await reviewed.json()).data;assert.equal(q.approvalStatus,'approved');
 assert.equal((await req('admin','DELETE',editPath(q),undefined,tag(q))).status,200);assert.equal((await req('sales','GET','/quotations/'+q.id)).status,404);
});
test('fresh bulk conditions commit both rows with no hidden retries',async()=>{
 const a=await quote(),b=await quote();const r=await req('sales','POST','/quotations/bulk/status',{status:'draft',entries:[{customerId,quotationId:a.id,expectedVersion:a.version},{customerId,quotationId:b.id,expectedVersion:b.version}]});assert.equal(r.status,200);
 for(const q of [a,b]){const actual=(await (await req('sales','GET','/quotations/'+q.id)).json()).data;assert.equal(actual.version,q.version+1);}
});
