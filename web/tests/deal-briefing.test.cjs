const{test,after}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{buildSync}=require('esbuild');
const dir=fs.mkdtempSync(path.resolve(__dirname,'../node_modules/.cache/briefing-'));buildSync({entryPoints:[path.resolve(__dirname,'../src/lib/deal-briefing.ts')],bundle:true,platform:'node',format:'cjs',outfile:path.join(dir,'model.cjs'),tsconfig:path.resolve(__dirname,'../tsconfig.json')});const{briefingDay,unreadBriefing,briefingCardCount,briefingDestination}=require(path.join(dir,'model.cjs'));after(()=>{assert(dir.startsWith(path.resolve(__dirname,'../node_modules/.cache')+path.sep));fs.rmSync(dir,{recursive:true,force:true});});
const now=new Date('2026-12-01T20:00:00Z'),card={accountId:'111111111111111111111111'},row=(patch={})=>({id:'one',localDay:'2026-12-02',timeZone:'Asia/Shanghai',readAt:null,intent:[card],silence:[card],...patch}),feed=items=>({available:true,items});
test('only an enabled available current-local-day unread briefing with visible evidence gets a badge',()=>{
 const valid=row();assert.equal(unreadBriefing(feed([valid]),true,now),valid);
 for(const [data,on]of[[feed([valid]),false],[{available:false,items:[valid]},true],[feed([row({readAt:now.toISOString()})]),true],[feed([row({localDay:'2026-12-01'})]),true],[feed([row({intent:[],silence:[]})]),true],[feed([row({timeZone:'Imaginary/Zone'})]),true]])assert.equal(unreadBriefing(data,on,now),undefined);
});
test('local day follows the recorded zone including DST transitions, without browser-zone fallback',()=>{
 assert.equal(briefingDay('Asia/Shanghai',now),'2026-12-02');assert.equal(briefingDay('America/New_York',now),'2026-12-01');
 assert.equal(briefingDay('America/New_York',new Date('2026-11-01T05:45:00Z')),'2026-11-01');assert.equal(briefingDay('America/New_York',new Date('2026-11-01T06:45:00Z')),'2026-11-01');assert.equal(briefingDay('Invalid/Zone',now),null);
});
test('badge counts visible suggestions rather than historical records or newly assigned daily clients',()=>{assert.equal(briefingCardCount(row()),2);assert.equal(briefingCardCount(row({intent:[],silence:[]})),0);});
test('navigation uses existing customer and quotation routes and rejects external or credential-shaped targets',()=>{
 assert.equal(briefingDestination(card),'/customers/'+card.accountId);assert.equal(briefingDestination({...card,quote:{id:'222222222222222222222222'}}),'/quotations?quotationId=222222222222222222222222');
 assert.equal(briefingDestination({...card,quote:{id:''}}),null);assert.equal(briefingDestination({...card,quote:{}}),null);
 for(const id of['https://outside.test/','../settings','?token=hidden',''])assert.equal(briefingDestination({accountId:id}),null);
});
