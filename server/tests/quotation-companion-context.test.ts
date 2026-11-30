import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentContextKey, routeAgentContext, selectPageAgentSession } from '../../web/src/lib/agent-context';
import { tabKey } from '../../web/src/lib/workspace-model';
import type { AgentContext, AgentSession } from '../../web/src/types/models';

const quoteA='111111111111111111111111',quoteB='abcdefabcdefabcdefabcdef';
const row=(id:string,context:AgentContext):AgentSession=>({id,context,title:id,messageCount:1,status:'active',createdAt:'2026-12-01T00:00:00Z',updatedAt:'2026-12-01T00:00:00Z'});

test('a same-customer blank draft has a separate tab identity and cannot claim the saved quotation context',()=>{
 const saved='/quotations?quotationId='+quoteA,blank='/quotations?customerId='+quoteB;
 assert.notEqual(tabKey(saved),tabKey(blank));
 assert.deepEqual(routeAgentContext('/quotations','?customerId='+quoteB),{type:'global'});
 assert.deepEqual(routeAgentContext('/quotations','?quotationId='+quoteA),{type:'quotation',resourceId:quoteA});
});

test('saved quote links resolve exactly; new, malformed and unrelated pages never claim a saved quotation',()=>{
 assert.deepEqual(routeAgentContext('/quotations','?quotationId='+quoteA),{type:'quotation',resourceId:quoteA});
 for(const query of ['', '?customerId='+quoteA,'?rfqId='+quoteA,'?quotationId=undefined','?quotationId='+quoteA+'extra'])assert.deepEqual(routeAgentContext('/quotations',query),{type:'global'});
 assert.deepEqual(routeAgentContext('/products','?quotationId='+quoteA),{type:'global'});
 assert.deepEqual(routeAgentContext('/customers/'+quoteA,'?quotationId='+quoteB),{type:'customer',resourceId:quoteA});
});

test('changing between quotes restores only the matching quote conversation; no match starts a new context',()=>{
 const a=row('a',{type:'quotation',resourceId:quoteA}),b=row('b',{type:'quotation',resourceId:quoteB}),customer=row('customer',{type:'customer',resourceId:quoteB});
 assert.equal(selectPageAgentSession([a,customer,b],a.id,b.context,true)?.id,b.id);
 assert.equal(selectPageAgentSession([a,customer],a.id,b.context,true),undefined);
 assert.equal(selectPageAgentSession([a,b],b.id,a.context,true)?.id,a.id);
});

test('manual history remains selected when reopening the same page and is not mistaken for the current page on navigation',()=>{
 const a=row('a',{type:'quotation',resourceId:quoteA}),b=row('b',{type:'quotation',resourceId:quoteB});
 assert.equal(selectPageAgentSession([a,b],a.id,b.context,false)?.id,a.id);
 assert.equal(selectPageAgentSession([a,b],a.id,b.context,true)?.id,b.id);
 assert.equal(agentContextKey({type:'quotation',resourceId:quoteB.toUpperCase()}),agentContextKey(b.context));
 assert.notEqual(agentContextKey({type:'customer',resourceId:quoteA}),agentContextKey(a.context));
});

test('existing customer and mail contexts retain their identities and inbound/outbound separation',()=>{
 assert.deepEqual(routeAgentContext('/customers/'+quoteA,''),{type:'customer',resourceId:quoteA});
 assert.deepEqual(routeAgentContext('/mail','?id='+quoteA+'&direction=outbound'),{type:'mail',resourceId:quoteA,direction:'outbound'});
 assert.deepEqual(routeAgentContext('/mail','?id='+quoteA+'&folder=inbox'),{type:'mail',resourceId:quoteA,direction:'inbound'});
 assert.notEqual(agentContextKey({type:'mail',resourceId:quoteA,direction:'inbound'}),agentContextKey({type:'mail',resourceId:quoteA,direction:'outbound'}));
});
