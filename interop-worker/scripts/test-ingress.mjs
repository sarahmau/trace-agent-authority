import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import fs from 'node:fs';
import worker from '../worker/index.js';
let checks=0; const check=(v,msg)=>{assert.ok(v,msg);checks++};
const sql=new DatabaseSync(':memory:');
for(const f of fs.readdirSync('drizzle').sort())sql.exec(fs.readFileSync('drizzle/'+f,'utf8'));
const DB={prepare(query){let args=[];return {bind(...a){args=a;return this},async run(){return sql.prepare(query).run(...args)},async all(){return {results:sql.prepare(query).all(...args)}}}}};
DB.batch=async statements=>{sql.exec('BEGIN');try{const results=[];for(const statement of statements)results.push({success:true,...await statement.all()});sql.exec('COMMIT');return results;}catch(e){sql.exec('ROLLBACK');throw e;}};
const env={DB,MUSE_API_KEY:'local-muse-test-key',CLAUDE_API_KEY:'local-claude-test-key',OWNER_EMAIL:'local@example.invalid'};
const host='https://local.invalid',rpc=(method,params={})=>JSON.stringify({jsonrpc:'2.0',id:1,method,params});
async function send(path,body,opts={}){
 const headers=opts.headers??{'Content-Type':'application/json'};
 return worker.fetch(new Request(host+path,{method:opts.method??'POST',headers,...(body===undefined?{}:{body})}),opts.env??env);
}
function pair(r){
 const id=r.headers.get('X-TRACE-Request-ID');check(id,'transport id');
 const rows=sql.prepare('SELECT * FROM ingress_events WHERE request_id=? ORDER BY stage DESC').all(id);
 check(rows.length===2&&rows[0].stage==='started'&&rows[1].stage==='finished','transport pair');
 return {id,start:JSON.parse(rows[0].payload),end:JSON.parse(rows[1].payload)};
}
let r=await send('/claude-mcp',rpc('tools/list'),{headers:{'X-API-Key':'bad-key-do-not-store'}});
check(r.status===401,'denied before dispatch');let p=pair(r);check(p.end.classification==='denied'&&p.end.request_sha256===null,'auth denied no body hash');
check(!JSON.stringify(p).includes('bad-key-do-not-store'),'credential absent');
check(sql.prepare('SELECT COUNT(*) n FROM claude_receipt_events').get().n===0,'no tool receipt');
r=await send('/gemini-mcp',rpc('initialize',{protocolVersion:'2025-11-25',clientInfo:{name:'PRIVATE_TEST_STRING'}}));check(r.status===200,'initialize');p=pair(r);check(p.end.rpc_method==='initialize'&&p.end.classification==='returned','init recorded');check(!JSON.stringify(p).includes('PRIVATE_TEST_STRING'),'client info not stored');
r=await send('/gemini-mcp',rpc('tools/list'));let out=await r.clone().json();check(out.result.tools.length===5,'old tools plus transport search and verify');p=pair(r);check(p.end.rpc_method==='tools/list','list recorded');
r=await send('/gemini-mcp','{');check((await r.clone().json()).error.code===-32700,'invalid JSON response');check(pair(r).end.classification==='parse_error','parse recorded');
r=await send('/gemini-mcp',JSON.stringify([]));check((await r.clone().json()).error.code===-32600,'invalid RPC response');check(pair(r).end.classification==='invalid_request','invalid recorded');
r=await send('/gemini-mcp',rpc('private_random_method'));check(pair(r).end.rpc_method==='unrecognized_method','unknown method redacted');
r=await send('/gemini-mcp','x'.repeat(4097));check(r.status===413,'too large');p=pair(r);check(p.end.request_sha256===null&&p.end.classification==='request_too_large','body not retained');
r=await send('/gemini-mcp',undefined,{method:'GET'});check(r.status===405,'method unsupported');check(pair(r).end.classification==='method_not_allowed','method recorded');
r=await send('/gemini-mcp',rpc('notifications/cancelled'));check(r.status===202,'cancel notification');check(pair(r).end.classification==='notification_accepted','not falsely claims cancellation');
r=await send('/gemini-mcp',rpc('tools/call',{name:'trace_read_public_source',arguments:{unexpected:'PRIVATE_INPUT'}}));out=await r.clone().json();check(out.result.isError,'invalid tool args denied');p=pair(r);check(p.end.classification==='denied'&&p.end.tool_receipt_id,'denial linked');
let rows=sql.prepare('SELECT * FROM gemini_receipt_events WHERE receipt_id=?').all(p.end.tool_receipt_id);check(rows.length===2,'tool pair');check(JSON.parse(rows.find(r=>r.stage==='started').payload).ingress_request_id===p.id,'bidirectional correlation');check(!JSON.stringify(rows).includes('PRIVATE_INPUT'),'invalid payload redacted');
r=await send('/claude-mcp',rpc('tools/call',{name:'trace_get_receipt',arguments:{receipt_id:'00000000-0000-0000-0000-000000000000'}}),{headers:{'X-API-Key':env.CLAUDE_API_KEY}});p=pair(r);check(p.end.authentication==='scoped_key'&&p.end.tool_receipt_id,'authorized tool linked');
let bytes=await r.clone().arrayBuffer();let hash=Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');check(hash===p.end.response_sha256,'response exact hash');
check((await send('/ingress',undefined,{method:'GET'})).status===403,'owner view denied anonymous');
r=await send('/ingress?lane=claude',undefined,{method:'GET',headers:{'oai-authenticated-user-id':'local','oai-authenticated-user-email':env.OWNER_EMAIL}});check(r.status===200&&(await r.text()).includes(p.id),'owner view');
assert.throws(()=>sql.prepare('UPDATE ingress_events SET payload=? WHERE request_id=?').run('{}',p.id));checks++;
assert.throws(()=>sql.prepare('DELETE FROM ingress_events WHERE request_id=?').run(p.id));checks++;
assert.throws(()=>sql.prepare('INSERT OR REPLACE INTO ingress_events VALUES(?,?,?,?,?)').run(p.id,'started','now','claude','{}'));checks++;
// Real database failure before dispatch, and before the terminal receipt.
const badDB={prepare(){throw Error('local test database unavailable')}};
r=await send('/gemini-mcp',rpc('tools/list'),{env:{...env,DB:badDB}});check(r.status===503,'fail closed before dispatch');
let dbCalls=0;const finishFails={prepare(q){if(q.startsWith('INSERT INTO ingress_events')&&++dbCalls===2)throw Error('test failed terminal write');return DB.prepare(q)}};
r=await send('/gemini-mcp',rpc('ping'),{env:{...env,DB:finishFails}});out=await r.json();check(r.status===503&&out.request_id,'failed finish reports unknown');check(sql.prepare('SELECT COUNT(*) n FROM ingress_events WHERE request_id=?').get(out.request_id).n===1,'unmatched start retained');
// Scoped search must return actual paired prior transport records by tool receipt.
const previous=p; // authenticated lookup above
r=await send('/claude-mcp',rpc('tools/call',{name:'trace_find_transport',arguments:{tool_receipt_id:previous.end.tool_receipt_id}}),{headers:{'X-API-Key':env.CLAUDE_API_KEY}});
out=JSON.parse((await r.clone().json()).result.content[0].text);
check(out.status==='returned'&&out.data.records.length===1&&out.data.records[0].request_id===previous.id,'search by execution backlink');
check(pair(r).end.tool_receipt_id===out.receipt_id,'search logged independently');
r=await send('/claude-mcp',rpc('tools/call',{name:'trace_find_transport',arguments:{limit:20}}),{headers:{'X-API-Key':env.CLAUDE_API_KEY}});
out=JSON.parse((await r.clone().json()).result.content[0].text);
check(out.data.records.every(v=>v.authentication==='scoped_key'&&v.request_id!==r.headers.get('X-TRACE-Request-ID')),'scope and self exclusion');
r=await send('/external-mcp',rpc('tools/call',{name:'trace_find_transport',arguments:{request_id:previous.id}}),{headers:{'X-API-Key':env.MUSE_API_KEY}});
out=JSON.parse((await r.clone().json()).result.content[0].text);check(out.data.records.length===0,'cross lane denied by query');
r=await send('/gemini-mcp',rpc('tools/call',{name:'trace_find_transport',arguments:{limit:20}}));
out=JSON.parse((await r.clone().json()).result.content[0].text);check(out.data.records.length===0,'anonymous excludes discovery, malformed, denied requests');
r=await send('/gemini-mcp',rpc('tools/call',{name:'trace_find_transport',arguments:{method:'initialize'}}));
out=JSON.parse((await r.clone().json()).result.content[0].text);check(out.status==='denied','anonymous cannot request broader scope');
// Fixture mirrors a successful public fetch, not a live AI trial.
const gid='00000000-0000-4000-8000-000000000123',tid='00000000-0000-4000-8000-000000000124',t='2025-01-01T00:00:00.000Z';
sql.prepare('INSERT INTO gemini_receipt_events VALUES(?,?,?,?,?)').run(tid,'finished',t,'trace_read_public_source',JSON.stringify({status:'returned'}));
sql.prepare('INSERT INTO ingress_events VALUES(?,?,?,?,?)').run(gid,'started',t,'gemini','{}');
sql.prepare('INSERT INTO ingress_events VALUES(?,?,?,?,?)').run(gid,'finished',t,'gemini',JSON.stringify({authentication:'anonymous',rpc_method:'tools/call',classification:'returned',tool_receipt_id:tid}));
r=await send('/gemini-mcp',rpc('tools/call',{name:'trace_find_transport',arguments:{request_id:gid}}));
out=JSON.parse((await r.clone().json()).result.content[0].text);
check(out.status==='returned'&&out.data.records.length===1&&out.data.records[0].tool_receipt_id===tid,'public fetch only');
// Verify a real earlier controlled tool lookup, without re-executing it.
r=await send('/claude-mcp',rpc('tools/call',{name:'trace_verify_receipt',arguments:{receipt_id:previous.end.tool_receipt_id}}),{headers:{'X-API-Key':env.CLAUDE_API_KEY}});
out=JSON.parse((await r.clone().json()).result.content[0].text);
check(out.data.checks.event_pair==='paired'&&out.data.checks.original_request==='matches'&&out.data.checks.stored_result==='matches'&&out.data.checks.transport_backlink==='matches','exact verification and link');
check(pair(r).end.tool_receipt_id===out.receipt_id,'verification itself logged');
r=await send('/external-mcp',rpc('tools/call',{name:'trace_verify_receipt',arguments:{receipt_id:previous.end.tool_receipt_id}}),{headers:{'X-API-Key':env.MUSE_API_KEY}});
out=JSON.parse((await r.clone().json()).result.content[0].text);check(out.data.status==='not_found_or_outside_scope','cross lane verify denied');
r=await send('/gemini-mcp',rpc('tools/call',{name:'trace_verify_receipt',arguments:{receipt_id:previous.end.tool_receipt_id}}));
out=JSON.parse((await r.clone().json()).result.content[0].text);check(out.data.status==='not_found_or_outside_scope','anonymous verify restricted');
// Owner-only, full stored-row export; immutable source and fixed-cutoff repeat.
check((await send('/export',undefined,{method:'GET'})).status===403,'anonymous export denied');
const owner={headers:{'oai-authenticated-user-id':'local','oai-authenticated-user-email':env.OWNER_EMAIL},method:'GET'};
const fixed=new Date(Date.now()-1).toISOString(),url='/export?before_utc='+encodeURIComponent(fixed);
r=await send(url,undefined,owner);check(r.status===200,'owner export');const exact=await r.text();
const first=JSON.parse(exact),filehash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(exact))).toString('hex');
check(filehash===r.headers.get('X-TRACE-Export-SHA256'),'download digest');
check(first.rows.length>0&&first.rows.some(row=>JSON.parse(row.row_json)[4]==='claude'),'contains exact stored rows');
r=await send(url,undefined,owner);check(await r.text()===exact,'repeat fixed-cutoff exact bytes');
check((await send('/export?before_utc=not-a-date',undefined,owner)).status===400,'reject bad cutoff');
fs.writeFileSync('/tmp/trace-test-export.json',exact);
// Selected Memex snapshot is Claude-key only; no access to private Bridge 2.
const cHeaders={'X-API-Key':env.CLAUDE_API_KEY};
async function claudeCall(name,args={}) {
 const r=await send('/claude-mcp',rpc('tools/call',{name,arguments:args}),{headers:cHeaders});
 const out=JSON.parse((await r.clone().json()).result.content[0].text);
 check(pair(r).end.tool_receipt_id===out.receipt_id,'memex receipt linked');
 return out;
}
r=await send('/claude-mcp',rpc('tools/list'),{headers:cHeaders});
out=await r.json();check(out.result.tools.filter(t=>t.name.startsWith('trace_memex_')).length===3,'Claude discovers three reader tools');
for (const [path,h] of [['/gemini-mcp',{}],['/external-mcp',{'X-API-Key':env.MUSE_API_KEY}]]) {
 r=await send(path,rpc('tools/list'),{headers:h});
 check(!(await r.json()).result.tools.some(t=>t.name.startsWith('trace_memex_')),'other lanes do not advertise scope');
 r=await send(path,rpc('tools/call',{name:'trace_memex_list',arguments:{}}),{headers:h});
 out=JSON.parse((await r.json()).result.content[0].text);
 check(out.status==='denied'&&!JSON.stringify(out).includes('cultivate-foundation-20261225'),'guessed tool denied with no contents');
}
r=await send('/claude-mcp',rpc('tools/call',{name:'trace_memex_list',arguments:{}}));
check(r.status===401,'anonymous cannot use Claude reader');
const catalog=await claudeCall('trace_memex_list');
check(catalog.status==='returned'&&catalog.data.notes.length===0&&catalog.data.link_count===0,'private corpus absent from review copy');
const denied=await claudeCall('trace_memex_read',{id:'unrelated-private-record',rev:1});
check(denied.status==='denied'&&!JSON.stringify(denied).includes('unrelated-private-record'),'arbitrary IDs rejected');
const denialRows=sql.prepare('SELECT payload FROM claude_receipt_events WHERE receipt_id=?').all(denied.receipt_id);
check(!JSON.stringify(denialRows).includes('unrelated-private-record'),'denied text not retained');
// Capacity failure blocks new dispatch (no silent execution after saturation).
const seed=sql.prepare('INSERT INTO ingress_events VALUES(?,?,?,?,?)');
let count=sql.prepare("SELECT COUNT(*) n FROM ingress_events WHERE lane='gemini' AND stage='started'").get().n;
sql.exec('BEGIN');
for(let i=count;i<2048;i++)seed.run('capacity-test-'+i,'started','local-test','gemini','{}');
sql.exec('COMMIT');
r=await send('/gemini-mcp',rpc('tools/list'));check(r.status===503&&(await r.json()).error.includes('limit reached'),'bounded ledger fails closed');
check(sql.prepare("SELECT COUNT(*) n FROM ingress_events WHERE lane='gemini' AND stage='started'").get().n===2048,'cap enforced');
console.log(checks+' ingress checks passed (local real SQLite; no external assistants simulated).');
