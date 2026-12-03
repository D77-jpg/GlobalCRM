const {test,after}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {buildSync}=require('esbuild');
const directory=fs.mkdtempSync(path.resolve(__dirname,'../node_modules/.cache/reply-strategies-'));
buildSync({entryPoints:[path.resolve(__dirname,'../src/lib/reply-strategy-drafts.ts')],bundle:true,platform:'node',format:'cjs',outfile:path.join(directory,'drafts.cjs'),tsconfig:path.resolve(__dirname,'../tsconfig.json')});
const {initialReplyDrafts,editReplyDraft,finishReplyTransform,replyWasEdited,replyRequestSlot,assertReplySource,prepareReplyStrategies}=require(path.join(directory,'drafts.cjs'));
after(()=>{assert(directory.startsWith(path.resolve(__dirname,'../node_modules/.cache')+path.sep));fs.rmSync(directory,{recursive:true,force:true});});
const result=()=>({id:'set-1',status:'ready',version:2,source:{kind:'mail',id:'mail-1',customerId:'customer-1',fingerprint:'fp'},strategies:['A','B','C'].map(key=>({key,subject:'Subject '+key,bodyText:'Original '+key})),selectedKey:null});

test('switching among options preserves independent human edits and clears obsolete translations',()=>{
 let drafts=initialReplyDrafts(result());
 drafts=finishReplyTransform(drafts,'A',0,{zh:'Translation A'});
 drafts=editReplyDraft(drafts,'A',{body:'Human A'});
 drafts=editReplyDraft(drafts,'B',{subject:'Human subject B'});
 assert.equal(drafts.A.body,'Human A');assert.equal(drafts.A.zh,'');
 assert.equal(drafts.B.subject,'Human subject B');assert.equal(drafts.B.body,'Original B');
 assert.equal(drafts.C.body,'Original C');assert(replyWasEdited(result().strategies[0],drafts.A));
 assert.equal(replyWasEdited(result().strategies[2],drafts.C),false);
});
test('late translation or rewrite cannot replace more recent typing',()=>{
 let drafts=initialReplyDrafts(result());const revision=drafts.A.revision;
 drafts=editReplyDraft(drafts,'A',{body:'New typed text'});
 assert.strictEqual(finishReplyTransform(drafts,'A',revision,{body:'Old rewrite',zh:'Old translation'}),drafts);
 const updated=finishReplyTransform(drafts,'B',0,{body:'Rewritten B',zh:'Translation B'});
 assert.equal(updated.A.body,'New typed text');assert.equal(updated.B.body,'Rewritten B');
});
test('recovery identifiers are scoped by user, brand, message and customer',()=>{
 const base=['user','project','mail','customer'],key=replyRequestSlot(...base);
 for(let i=0;i<4;i++){const changed=[...base];changed[i]+='2';assert.notEqual(replyRequestSlot(...changed),key);}
});
test('another message or relinked customer is rejected before display/apply',()=>{
 assertReplySource(result(),'mail-1','customer-1');
 for(const [mail,customer] of [['mail-2','customer-1'],['mail-1','customer-2']])assert.throws(()=>assertReplySource(result(),mail,customer),/SOURCE_CHANGED/);
});
function run(transport,beforeGenerate=()=>{},signal=new AbortController().signal){return prepareReplyStrategies({mailId:'mail-1',customerId:'customer-1',requestKey:'same-request',transport,beforeGenerate,signal});}
test('incomplete attachment/source analysis queues only that analysis, not model strategies',async()=>{
 const calls=[];
 assert.equal(await run({get:async()=>({status:'new'}),post:async(path)=>{calls.push(path);return {status:'pending'};}}),null);
 assert.deepEqual(calls,['/inbox/specifications/mail/mail-1']);
});
test('request key is saved before the one model POST and source fingerprint is retained',async()=>{
 const calls=[];
 const actual=await run({get:async()=>({status:'ready',preview:{fingerprint:'verified-fp',source:{customerId:'customer-1'}}}),post:async(path,data)=>{calls.push({path,data});return result();}},()=>calls.push('saved'));
 assert.equal(actual.id,'set-1');assert.equal(calls[0],'saved');
 assert.deepEqual(calls[1],{path:'/inbox/reply-strategies/mail/mail-1',data:{fingerprint:'verified-fp',requestKey:'same-request'}});
});
test('unknown model outcome is not automatically posted a second time',async()=>{
 let posts=0;
 await assert.rejects(run({get:async()=>({status:'ready',preview:{fingerprint:'fp',source:{customerId:'customer-1'}}}),post:async()=>{posts++;throw Error('NETWORK_LOST');}}),/NETWORK_LOST/);
 assert.equal(posts,1);
});
test('customer relink or cancellation during source read cannot start a model request',async()=>{
 let posts=0;
 await assert.rejects(run({get:async()=>({status:'ready',preview:{fingerprint:'fp',source:{customerId:'other'}}}),post:async()=>{posts++;}}),/SOURCE_CHANGED/);
 const controller=new AbortController();
 await assert.rejects(run({get:async()=>{controller.abort();return {status:'ready'};},post:async()=>{posts++;}},()=>{},controller.signal));
 assert.equal(posts,0);
});
