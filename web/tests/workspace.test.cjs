const {test,after}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {buildSync}=require('esbuild');
const directory=fs.mkdtempSync(path.resolve(__dirname,'../node_modules/.cache/workspace-'));
for(const [name,entry] of [['model','lib/workspace-model.ts'],['store','lib/page-store.tsx']])buildSync({entryPoints:[path.resolve(__dirname,'../src',entry)],bundle:true,platform:'node',format:'cjs',external:['react','zustand'],outfile:path.join(directory,name+'.cjs'),tsconfig:path.resolve(__dirname,'../tsconfig.json')});
const {businessPath,tabKey,tabKind,isObjectTab,compactModuleTabs,restoreSession,serializeSession}=require(path.join(directory,'model.cjs'));
after(()=>{assert(directory.startsWith(path.resolve(__dirname,'../node_modules/.cache')+path.sep));fs.rmSync(directory,{recursive:true,force:true});});
test('business pages reject external, credential, authentication and management routes',()=>{
 for(const input of ['https://outside.test/customers','//outside.test/mail','/oauth/authorize?code=secret','/projects/integrations','/ai-settings','/login','/customers/../../platform','/customers/%2Fadmin','/mail\\outside','/mail\n'])assert.equal(businessPath(input),null,input);
 assert.equal(businessPath('/mail?id=abc&direction=inbound'),'/mail?id=abc&direction=inbound');
});
test('customers and messages have separate identities; repeat visits reuse the same object',()=>{
 assert.equal(tabKey('/customers/a#letters'),tabKey('/customers/a?view=detail'));
 assert.notEqual(tabKey('/customers/a'),tabKey('/customers/b'));
 assert.notEqual(tabKey('/mail?id=a'),tabKey('/mail?id=b'));
 assert.notEqual(tabKey('/mail?id=a'),tabKey('/mail?id=a&direction=outbound'));
 assert.notEqual(tabKey('/quotations?quotationId=a'),tabKey('/quotations?quotationId=b'));
});
test('restoring a position deduplicates tabs and excludes form data and transient actions',()=>{
 const state=restoreSession(JSON.stringify({tabs:[{id:'a',path:'/customers/a?knowledgeDraft=one&subject=private',scroll:129},{id:'b',path:'/customers/a',scroll:3},{id:'secret',path:'/ai-settings?apiKey=hidden'}],leftId:'a',rightId:'a'}),'/customers/b');
 assert.equal(state.tabs.length,2);assert.equal(state.tabs[0].scroll,129);
 const serialized=serializeSession(state);
 for(const value of ['private','knowledgeDraft','hidden','apiKey'])assert.equal(serialized.includes(value),false);
 assert.equal(state.rightId,null);
});
test('invalid storage never blocks startup and scroll stays bounded',()=>{
 for(const raw of ['null','false','[]','{broken'])assert.equal(restoreSession(raw,'/').tabs.length,1);
 const state=restoreSession(JSON.stringify({tabs:[{path:'/customers/a',scroll:-3},{path:'/customers/b',scroll:1e99}]}),'/');
 assert.equal(state.tabs[0].scroll,0);assert.equal(state.tabs[1].scroll,1000000);
});
test('mail aliases share a tab while inquiry and draft folders retain their saved position',()=>{
 assert.equal(businessPath('/inbox'),'/mail');
 assert.equal(businessPath('/inbox?filter=channels'),'/channels');
 const state=restoreSession(JSON.stringify({tabs:[{id:'same',path:'/inbox?filter=inquiries'},{id:'same',path:'/mail?folder=sent'}]}),'/inbox?filter=inquiries');
 assert.notEqual(state.tabs[0].id,state.tabs[1].id);
 assert.match(serializeSession(state),/filter=inquiries/);
});
test('two detail scopes isolate data, actions and reset; legacy callers keep a default store',()=>{
 const React=require('react'),{renderToString}=require('react-dom/server');
 const {createPageStore,PageStoresContext}=require(path.join(directory,'store.cjs'));
 const useDetail=createPageStore()((set)=>({customer:'',setCustomer:customer=>set({customer})}));
 const scope=()=>({stores:new Map(),dispose:new Set()});const a=scope(),b=scope();
 let state;
 function Detail(){state=useDetail(s=>s);return React.createElement('span',null,state.customer);}
 const render=container=>renderToString(React.createElement(PageStoresContext.Provider,{value:container},React.createElement(Detail)));
 render(a);state.setCustomer('customer A');
 render(b);assert.equal(state.customer,'');state.setCustomer('customer B');
 render(a);render(b);
 const storeA=[...a.stores.values()][0],storeB=[...b.stores.values()][0];
 assert.equal(storeA.getState().customer,'customer A');assert.equal(storeB.getState().customer,'customer B');assert.notEqual(storeA,storeB);
 assert.equal(useDetail.getState().customer,'');useDetail.getState().setCustomer('legacy');
 assert.equal(storeA.getState().customer,'customer A');
 useDetail.resetScopes();assert.equal(render(a),'<span></span>');assert.equal(render(b),'<span></span>');assert.equal(useDetail.getState().customer,'');
 for(const dispose of a.dispose)dispose();
});
test('tabKind and compactModuleTabs separate sidebar modules from object detail tabs',()=>{
 assert.equal(tabKind('/'),'module');
 assert.equal(tabKind('/?view=overview'),'module');
 assert.equal(tabKind('/customers'),'module');
 assert.equal(tabKind('/quotations'),'module');
 assert.equal(tabKind('/customers/65a000000000000000000001'),'customer');
 assert.equal(tabKind('/quotations?quotationId=q1'),'quotation');
 assert.equal(tabKind('/quotations?rfqId=r1'),'quotation');
 assert.equal(tabKind('/mail?id=m1'),'mail');
 assert.equal(tabKind('/inbox?inquiry=i1'),'mail');
 assert.equal(tabKind('/channels?conversation=c1'),'mail');
 assert.equal(isObjectTab('/customers'),false);
 assert.equal(isObjectTab('/customers/65a000000000000000000001'),true);
 const restored=restoreSession(JSON.stringify({
  tabs:[
   {id:'m1',path:'/'},
   {id:'m2',path:'/prospecting'},
   {id:'m3',path:'/customers'},
   {id:'o1',path:'/customers/65a000000000000000000001'},
   {id:'m4',path:'/knowledge'},
   {id:'o2',path:'/quotations?quotationId=q1'},
  ],
  activeId:'m3',
  leftId:'m3',
  rightId:null,
 }),'/customers');
 const compacted=compactModuleTabs(restored);
 assert.deepEqual(compacted.tabs.map(t=>t.id),['m3','o1','o2']);
 assert.equal(compacted.activeId,'m3');
});
