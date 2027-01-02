import {createRotatingTurn,associativeTurn} from './recall.mjs';
import {rotateTies} from './rotation.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';

const host={recipientId:'alice',conversationId:'thread',topicId:'project',allowRecall:true,recipientAuthorized:true};
const session=()=>createRotatingTurn(host);
const run=(fn,overrides={},receive=()=>{},api=fixture,input='garden')=>fn({input,host:{...host,...overrides}},receive,api);
const ids=result=>result.supplied.contextual.map(c=>c.id);
const fixture=(name,{id,rev})=>({data:name==='trace_search_v2'?
  {hits:['a','b','c','d','e'].map(id=>({id,rev:1,kind:'note'}))}:
  {status:'found',record:{id,rev,body:'garden'}}});
test('default repeats, opt-in covers five ties with two slots',async()=>{
  const next=session();
  for(const pair of [['a','b'],['c','d'],['e','a']]){
    const ordinary=await run(associativeTurn);
    assert.deepEqual(ids(ordinary),['a','b']);
    let prompt;
    const result=await run(next,{},p=>{prompt=JSON.parse(p)});
    assert.deepEqual(ids(result),pair);
    assert.deepEqual(prompt.contextual.map(c=>c.id),pair);
    assert.equal(result.events.length,ordinary.events.length);
    assert.equal(result.policy,'trace-rotate-v0.4');
  }
});
test('no change across different evidence or higher scores',()=>{
  const hits=['a','b','c','d','e'].map((id,i)=>({id,rev:1,terms:[i===2?'lake':'garden'],score:i===0?2:1}));
  assert.deepEqual(rotateTies(hits,new Map([['a@1',0],['b@1',1]])).map(h=>h.id),['a','d','c','e','b']);
  assert.deepEqual(rotateTies(hits,new Map([['b@2',1]])),hits);
});
test('a failed callback never advances history',async()=>{
  const next=session();
  assert.equal((await run(next,{},()=>{throw Error('offline')})).callback_status,'failed');
  assert.deepEqual(ids(await run(next)),['a','b']);
});
test('authorization and refusal override previous history',async()=>{
  const next=session(); await run(next);
  for(const [change,input] of [[{allowRecall:false}],[{recipientAuthorized:false}],[{},'Do not use memory about garden']]){
    const result=await run(next,change,undefined,fixture,input);
    assert.equal(result.events.length,0);
    assert.deepEqual(ids(result),[]);
  }
  assert.deepEqual(ids(await run(next)),['c','d']);
});
test('scope cannot be switched and no history crosses instances',async()=>{
  assert.throws(()=>createRotatingTurn({}),/Missing scope/);
  const next=session();await run(next);
  for(const field of ['conversationId','recipientId','topicId'])await assert.rejects(run(next,{[field]:'elsewhere'}),/Scope mismatch/);
  assert.deepEqual(ids(await run(session())),['a','b']);
});
test('overlapping calls rejected before access',async()=>{
  const next=session();
  const pending=run(next);
  await assert.rejects(run(next),/Serialize/);
  await pending;
});
test('unrelated input cannot surface history',async()=>{
  const next=session();await run(next);
  const r=await run(next,{},undefined,()=>({data:{hits:[]}}),'chargers');
  assert.deepEqual(ids(r),[]);
  assert.equal(r.prompt.includes('garden'),false);
});
