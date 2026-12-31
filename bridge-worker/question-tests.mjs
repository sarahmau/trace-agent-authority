import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Script} from 'node:vm';
import worker from './worker/index.js';

// Real SQLite file and actual Worker /mcp dispatch, D1 shim only.
// No actual owner data, production writes or network access.
const dir=mkdtempSync(join(tmpdir(),'trace-question-'));
const file=join(dir,'question-test.sqlite');
let db=new DatabaseSync(file);
const migrate=n=>db.exec(readFileSync('drizzle/'+n,'utf8').replaceAll('--> statement-breakpoint',''));
for(const n of ['0000_trace_memory.sql','0001_memex.sql','0003_text_artifacts.sql','0004_receipt_attribution.sql'])migrate(n);
class Stmt{
 constructor(sql,args=[]){this.sql=sql;this.args=args}
 bind(...args){return new Stmt(this.sql,args)}
 async all(){return {results:db.prepare(this.sql).all(...this.args)}}
 async run(){return {meta:{changes:Number(db.prepare(this.sql).run(...this.args).changes)}}}
}
const DB={prepare:sql=>new Stmt(sql),async batch(list){db.exec('BEGIN IMMEDIATE');try{const r=list.map(s=>({meta:{changes:Number(db.prepare(s.sql).run(...s.args).changes)}}));db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}};
async function rpc(method,params={},owner='fixture-a',extra={}){
 const headers={'content-type':'application/json',...extra};if(owner)headers['oai-authenticated-user-id']=owner;
 const response=await worker.fetch(new Request('https://example.test/mcp',{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})}),{DB});const j=await response.json();return j.error?j.error:method==='tools/call'?JSON.parse(j.result.content[0].text):j.result;
}
const call=(name,args={},owner='fixture-a',headers={})=>rpc('tools/call',{name,arguments:args},owner,headers);
const checks={};const ck=(k,x)=>{assert.ok(x,k);checks[k]=true};
const note=(id,body,owner='fixture-a',expected_revision=0,kind='prospective')=>call('trace_save_memory',{id,body,expected_revision,kind,author:'Synthetic note author',source:'Synthetic local test'},owner);
const qid='fixture-colour-question',wording='What evidence tells us which color is current?';
const rr=(id,rev=1)=>({id,rev});
await note(qid,wording+'\nOrigin: synthetic case.');
await note('fixture-evidence','The old color was red.','fixture-a',0,'knowledge');
await note('fixture-legacy','An unrelated ancient astronomy inquiry.');
await note('fixture-unlinked','An unrelated event.','fixture-a',0,'knowledge');
await note('fixture-confidential','Confidential other-owner note.','fixture-b');
await note('fixture-classified','A classified but not prospective inquiry.','fixture-a',0,'knowledge');
await call('trace_classify_node',{id:'fixture-classification',expected_revision:0,note:rr('fixture-classified'),classes:['question'],author:'Synthetic',source:'Synthetic',explanation:'Explicit question'});
const oldNotes=db.prepare('SELECT * FROM notes ORDER BY owner_id,id,rev').all();
const oldReceipts=db.prepare('SELECT * FROM receipts ORDER BY request_id,stage').all();
const oldGraph=db.prepare('SELECT * FROM graph_records ORDER BY owner_id,id,rev').all();
migrate('0005_question_states.sql');
migrate('0005_question_states.sql'); // retry is idempotent
ck('additive migration preserves every existing note byte',JSON.stringify(oldNotes)===JSON.stringify(db.prepare('SELECT * FROM notes ORDER BY owner_id,id,rev').all()));
ck('additive migration preserves every prior receipt byte',JSON.stringify(oldReceipts)===JSON.stringify(db.prepare('SELECT * FROM receipts ORDER BY request_id,stage').all()));
ck('additive migration preserves graph rows',JSON.stringify(oldGraph)===JSON.stringify(db.prepare('SELECT * FROM graph_records ORDER BY owner_id,id,rev').all()));
const catalog=await rpc('tools/list');
ck('four question tools advertised', ['trace_append_question_state','trace_get_question_state','trace_list_questions','trace_find_question_cues'].every(n=>catalog.tools.some(t=>t.name===n)));
ck('version reported 0.8.0',(await rpc('server/discover')).serverInfo.version==='0.8.0');
const base={id:qid,expected_revision:0,author:'Synthetic inquirer',source:'Explicit authored fixture',formulation:wording,question_status:'open',question_type:'empirical',reason:'Ask about evidence, not a guessed answer.',known:[],unknown:['How to track changed evidence.'],obstacles:[],candidate_answers:[],reconsider_when:['A new measurement.'],evidence:[rr('fixture-evidence')],related:[]};
const original={note:rr(qid),wording,wording_basis:'verbatim_from_note'};
const append=(extra={},owner='fixture-a')=>call('trace_append_question_state',{...base,...extra},owner);
const get=(rev,owner='fixture-a')=>call('trace_get_question_state',rev?{id:qid,rev}:{id:qid},owner);
const list=a=>call('trace_explore_network',{mode:'questions',...a});
ck('legacy list includes prospective and classified candidates',(await list({question_status:'unstructured'})).data.nodes.some(n=>n.id==='fixture-classified'));
ck('nonmatching question query fixed',(await list({query:'zz-no-match-fictional-99999'})).data.nodes.length===0);
ck('query matches full note body',(await list({query:'ancient astronomy'})).data.nodes.length===1);
ck('query punctuation-only denied',(await list({query:'??!'})).receipt.status==='denied');
ck('question status outside mode denied',(await call('trace_explore_network',{mode:'network',question_status:'open'})).receipt.status==='denied');
ck('non-question legacy filter empty',(await list({id:'fixture-evidence'})).data.nodes.length===0);
ck('no implicit lifecycle for legacy note',(await get()).data.status==='unknown');
ck('anonymous writer rejected',(await append({original},null)).code===-32001);
ck('cross-origin rejected',(await call('trace_list_questions',{},'fixture-a',{origin:'https://example.invalid'})).code===-32001);
ck('missing original denied',(await append()).receipt.status==='denied');
ck('unknown pinned origin denied',(await append({original:{...original,note:rr(qid,99)}})).receipt.status==='denied');
ck('verbatim wording not in note denied',(await append({original:{...original,wording:'Fabricated wording'},formulation:'Fabricated wording'})).receipt.status==='denied');
ck('cross-owner evidence denied',(await append({original,evidence:[rr('fixture-confidential')]})).receipt.status==='denied');
ck('invalid blocker category denied',(await append({original,obstacles:[{code:'invented',explanation:'Synthetic'}]})).receipt.status==='denied');
ck('waiting without blocker denied',(await append({original,question_status:'waiting'})).receipt.status==='denied');
ck('partial without known statements denied',(await append({original,question_status:'partial'})).receipt.status==='denied');
ck('new question cannot be reopened',(await append({original,question_status:'reopened'})).receipt.status==='denied');
const first=await append({original});
ck('initial question state saved',first.data.status==='saved'&&first.data.rev===1);
ck('duplicate create conflicts',(await append({original})).data.status==='conflict');
ck('two exact receipt stages for question write',(await call('trace_get_record_v2',{kind:'receipt',id:first.receipt.request_id})).data.record.length===2);
ck('original wording, note author and timestamp pinned',(await get(1)).data.record.original.wording===wording&&(await get(1)).data.record.original.note_author_declared==='Synthetic note author'&&!!(await get(1)).data.record.original.note_created_utc);
ck('other owner cannot read question history',(await get(1,'fixture-b')).data.status==='unknown');
ck('other owner cannot list this question',(await call('trace_list_questions',{id:qid},'fixture-b')).data.nodes.length===0);
const isolatedWrite=await append({expected_revision:1},'fixture-b');ck('other owner cannot revise question',['conflict','denied'].includes(isolatedWrite.receipt.status)&&(await get(1,'fixture-b')).data.status==='unknown');
ck('question subtype and state filters compose',(await call('trace_list_questions',{question_status:'open',question_type:'empirical',id:qid})).data.nodes.length===1);
ck('unstructured not asserted open',(await call('trace_list_questions',{question_status:'open',id:'fixture-legacy'})).data.nodes.length===0);
let cursor=null,seen=[];
do{const page=(await list({query:'fixture',limit:1,...(cursor?{after:cursor}:{})})).data;seen.push(...page.nodes.map(n=>n.id));cursor=page.page.next_after}while(cursor);
ck('paginated query covers local legacy and structured notes exactly',seen.length===3&&new Set(seen).size===3&&seen.includes(qid)&&seen.includes('fixture-legacy')&&seen.includes('fixture-classified'));
ck('old wording cannot edit in place',(await append({expected_revision:1,original})).receipt.status==='denied');
ck('changed formulation requires reframe',(await append({expected_revision:1,formulation:'Different question'})).receipt.status==='denied');
const blockers=[
 {code:'insufficient_evidence',explanation:'Need another observation'},
 {code:'insufficient_technology',explanation:'Need measurement tool'},
 {code:'inadequate_conceptual_framing',explanation:'Question presumes fixed color'},
 {code:'missing_person_or_perspective',explanation:'Need observer'},
 {code:'time',explanation:'Not observable until tomorrow'},
 {code:'multiple_valid_answers',explanation:'Two scoped interpretations'}
];
const wait=await append({expected_revision:1,question_status:'waiting',obstacles:blockers,reason:'Waiting for observations and perspectives.'});
ck('waiting revision recorded',wait.data.rev===2);
const waited=(await get()).data.record;
ck('six blockers map to six distinct reminders',waited.obstacles.map(x=>x.proposed_cue_type).join(',')==='new_evidence,new_capability,alternative_framing,new_perspective,time_review,competing_answer');
ck('blocker filter applies',(await list({blocker_code:'missing_person_or_perspective',question_status:'waiting'})).data.nodes.some(n=>n.id===qid));
ck('cue filter applies',(await list({cue_type:'new_capability',question_type:'empirical'})).data.nodes.some(n=>n.id===qid));
ck('wrong blocker has no result',(await list({blocker_code:'other',id:qid})).data.nodes.length===0);
ck('state-field lexical filter applies',(await list({query:'measurement tool'})).data.nodes.some(n=>n.id===qid));
await note('fixture-evidence','The observed color is now blue.','fixture-a',1,'knowledge');
const stale=(await get()).data.review;
ck('new evidence revision marks stale without closing',stale.stale_evidence.length===1&&stale.stale_evidence[0].current_rev===2&&(await get()).data.record.question_status==='waiting');
const rowCount=db.prepare('SELECT COUNT(*) n FROM question_states').get().n;
const cues=await call('trace_find_question_cues',{incoming:rr('fixture-evidence',2)});
ck('newer pinned evidence returns advisory exact-state cue',cues.data.cues.length===1&&cues.data.cues[0].question.id===qid&&cues.data.cues[0].question.state_rev===2&&cues.data.cues[0].reason_codes.includes('newer_pinned_evidence')&&cues.data.cues[0].incoming.rev===2&&cues.data.cues[0].advisory===true);
ck('cue retains proposed blocker reminders',cues.data.cues[0].proposed_reminders.length===6);
ck('unrelated incoming note has no cue',(await call('trace_find_question_cues',{incoming:rr('fixture-unlinked')})).data.cues.length===0);
await call('trace_create_link',{id:'fixture-question-link',expected_revision:0,from:rr(qid),to:rr('fixture-unlinked'),relation:'analogous_to',status:'proposed',explanation:'Synthetic relation only, not evidence of truth',evidence:[],author:'Synthetic',source:'Synthetic local test'});
const linkedCue=(await call('trace_find_question_cues',{incoming:rr('fixture-unlinked')})).data.cues[0];
ck('declared graph association makes advisory cue after explicit link',linkedCue?.reason_codes.includes('declared_graph_connection')&&linkedCue.links[0].exact_incoming_revision===true&&linkedCue.links[0].status==='proposed');
await call('trace_create_link',{id:'fixture-question-link',expected_revision:1,from:rr(qid),to:rr('fixture-unlinked'),relation:'analogous_to',status:'withdrawn',explanation:'Withdrawn synthetic association',evidence:[],author:'Synthetic',source:'Synthetic local test'});
ck('withdrawn links no longer produce cues',(await call('trace_find_question_cues',{incoming:rr('fixture-unlinked')})).data.cues.length===0);

ck('lookup never reopens automatically',db.prepare('SELECT COUNT(*) n FROM question_states').get().n===rowCount);
const reopen=await append({expected_revision:2,question_status:'reopened',reason:'New evidence warrants review',evidence:[rr('fixture-evidence',2)]});
ck('explicit reopen succeeds',reopen.data.rev===3);
ck('partial revision records known and unknown',(await append({expected_revision:3,question_status:'partial',known:['Blue observed in the newer report'],unknown:['Whether it remains current'],evidence:[rr('fixture-evidence',2)]})).data.rev===4);
ck('unsupported provisional resolution denied',(await append({expected_revision:4,question_status:'provisionally_resolved',candidate_answers:['Blue'],evidence:[]})).receipt.status==='denied');
ck('provisional resolution requires candidate and evidence',(await append({expected_revision:4,question_status:'provisionally_resolved',candidate_answers:['Blue in this observation'],evidence:[rr('fixture-evidence',2)]})).data.rev===5);
ck('provisional resolution and abandoned differ',(await list({question_status:'abandoned',id:qid})).data.nodes.length===0);
ck('resolved question cannot silently move to open',(await append({expected_revision:5,question_status:'open'})).receipt.status==='denied');
const framed='Can a color observation be treated as valid after a change?';
const reform=await append({expected_revision:5,question_status:'reframed',formulation:framed,reason:'The premise assumed colors never changed.'});
ck('reframe creates a new revision not a replacement',reform.data.rev===6&&(await get(6)).data.record.formulation===framed&&(await get(1)).data.record.formulation===wording&&(await get(6)).data.record.original.wording===wording);
const continuing={formulation:framed};
ck('deferred preserved',(await append({...continuing,expected_revision:6,question_status:'deferred',reason:'No time today',decision_by_declared:'Synthetic reviewer'})).data.rev===7);
ck('deferred attribution and reason exact',(await get(7)).data.record.decision_by_declared==='Synthetic reviewer'&&(await get(7)).data.record.reason==='No time today');
ck('abandoned explicitly preserved',(await append({...continuing,expected_revision:7,question_status:'abandoned',reason:'Synthetic author chooses to stop'})).data.rev===8);
ck('abandoned query retains original and is not resolved',(await list({question_status:'abandoned',id:qid})).data.nodes.some(n=>n.original.wording===wording)&&(await list({question_status:'provisionally_resolved',id:qid})).data.nodes.length===0);
ck('abandoned cannot silently become open',(await append({...continuing,expected_revision:8,question_status:'open'})).receipt.status==='denied');
ck('abandoned can explicitly reopen',(await append({...continuing,expected_revision:8,question_status:'reopened',reason:'An alternative perspective appeared'})).data.rev===9);
ck('dismissed distinct from resolved and archived',(await append({...continuing,expected_revision:9,question_status:'dismissed',reason:'A different synthetic reviewer dismissed the inquiry',decision_by_declared:'Reviewer B'})).data.rev===10);
ck('dismissed can explicitly reopen',(await append({...continuing,expected_revision:10,question_status:'reopened',reason:'Later reviewer reconsidered'})).data.rev===11);
const competing=[append({...continuing,expected_revision:11,question_status:'open',reason:'A'}),append({...continuing,expected_revision:11,question_status:'open',reason:'B'})];
const outcomes=await Promise.all(competing);
ck('atomic optimistic conflict exactly one winner',outcomes.filter(x=>x.data.status==='saved').length===1&&outcomes.filter(x=>x.data.status==='conflict').length===1);
const conflict=outcomes.find(x=>x.data.status==='conflict');
ck('conflict terminal preserved',(await call('trace_get_record_v2',{kind:'receipt',id:conflict.receipt.request_id})).data.record.some(x=>x.stage==='finished'&&x.detail.status==='conflict'));
ck('latest revision after conflict equals 12',(await get()).data.rev===12);
await note(qid,'Revised existing note without question classification.','fixture-a',1,'prospective');
const listing=(await list({id:qid})).data.nodes[0];
ck('question remains discoverable despite newer note revision',listing.question_state_revision===12&&listing.rev===2&&listing.origin_note_has_later_revision&&listing.original.note.rev===1);
ck('original note remains exact',(await call('trace_get_record_v2',{kind:'note',id:qid,rev:1})).data.record.body===wording+'\nOrigin: synthetic case.');
ck('DB direct update denied',assert.throws(()=>db.exec("UPDATE question_states SET payload='tamper'"))===undefined);
ck('DB direct delete denied',assert.throws(()=>db.exec("DELETE FROM question_states"))===undefined);
ck('DB replace denied',assert.throws(()=>db.exec("INSERT OR REPLACE INTO question_states SELECT * FROM question_states LIMIT 1"))===undefined);
const beforeRestart=await get(6),latestBefore=await get();
db.close();db=new DatabaseSync(file);
ck('exact historical snapshot survives database close/reopen',JSON.stringify((await get(6)).data.record)===JSON.stringify(beforeRestart.data.record));
ck('latest checkpoint survives database close/reopen',JSON.stringify((await get()).data.record)===JSON.stringify(latestBefore.data.record));
ck('missing state revision not invented',(await get(999)).data.status==='unknown');
const init=await call('trace_initialize');
ck('initialization exposes lifecycle and cue boundaries',init.data.question_lifecycle.structured_questions===1&&init.data.question_lifecycle.automatic_cues===false);
const page=await worker.fetch(new Request('https://example.test/'),{DB});const html=await page.text();
ck('website entrypoint exposes filter controls and state history',html.includes('Question status')&&html.includes('What prevents an answer?')&&html.includes("trace_get_question_state")&&html.includes('Next questions'));
ck('embedded browser scripts compile',Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g),m=>new Script(m[1])).length>=2);
db.close();rmSync(dir,{recursive:true,force:true});
console.log(JSON.stringify({passed:Object.keys(checks).length,checks,scope:'real local SQLite file, actual Worker MCP dispatch using a D1 facade, synthetic owners and inputs; no live owner writes'},null,2));
