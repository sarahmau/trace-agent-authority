import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {associativeTurn,selectTerms,structuralMatch,explicitNoRecall} from './recall.mjs';
import {selectTerms as initialTerms} from './recall-initial.mjs';
import {ObservationLog} from './self-observation.mjs';

const checks=[];
const ck=(description,test)=>{assert.ok(test,description);checks.push(description)};
const host={allowRecall:true,recipientAuthorized:true,conversationId:'fixture-conversation',topicId:'recall-topic',sameTopic:true,previous:{eligible:true,conversationId:'fixture-conversation',topicId:'recall-topic',input:'Contextual analogical prospective recall memory'}};
ck('Testing inflection inherits explicitly same-topic context',selectTerms('Can we try testing it?',host).terms.includes('contextual'));
ck('Compare inflection inherits',selectTerms('Could we compare that?',host).terms.includes('contextual'));
ck('Revisit inflection inherits',selectTerms('Could we revisit that?',host).terms.includes('contextual'));
ck('Independent initial failure reproduced',initialTerms('Could we revisit that?',host).terms.join(',')==='revisit');
ck('Explicit charger new topic does not inherit',selectTerms('Can we fix my charger?',host).terms.join(',')==='charger');
ck('Cross-conversation reference does not inherit',selectTerms('Can we fix it?',{...host,previous:{...host.previous,conversationId:'other'}}).terms.length===0);
ck('Cross-topic reference does not inherit',selectTerms('Can we test that?',{...host,previous:{...host.previous,topicId:'other'}}).terms.length===0);
ck('No explicit host continuity no inheritance',selectTerms('Can we test that?',{...host,sameTopic:false}).terms.length===0);
ck('Ineligible prior turn withheld',selectTerms('Can we test that?',{...host,previous:{...host.previous,eligible:false}}).terms.length===0);
ck('Explicit prior no-retrieval request not carried forward',selectTerms('Can we test that?',{...host,previous:{...host.previous,input:'Do not fetch additional records. Secret subject.'}}).terms.length===0);
ck('Courtesy-only silence',selectTerms('Thank you immensely!!',host).terms.length===0);
ck('Mixed intents preserve current and confirmed prior',(()=>{const r=selectTerms('Could you implement that idea? And another round of training?',host);return r.terms[0]==='training'&&r.terms.includes('contextual')&&r.groups.length===2})());
ck('No retrieval wording recognized',explicitNoRecall('Do not fetch additional records during this test.'));
const rr=(id,rev=1)=>({id,rev});
const notes={
 workflow:{id:'workflow',rev:1,body:'A workflow adapter uses a provisional path before an unavailable direct connection. The host selects an intermediate mechanism.',author_declared:'Fixture developer',classification:'authored note',provenance:'Synthetic local fixture'},
 garden:{id:'garden',rev:1,body:'A horticulturist discovers a protective route to growth in a harsh climate.',author_declared:'Fixture horticulturist',classification:'authored note',provenance:'Synthetic local fixture'},
 foil:{id:'foil',rev:1,body:'Workflow adapters and provisional connections can be compared without selecting an alternate route.',author_declared:'Fixture foil',classification:'authored note',provenance:'Synthetic local fixture'},
 training:{id:'training',rev:1,body:'Training schedules and lessons. Practice can be varied.',author_declared:'Fixture teacher',classification:'authored note',provenance:'Synthetic local fixture'},
 contextual:{id:'contextual',rev:1,body:'Contextual analogical prospective recall memory.',author_declared:'Fixture',classification:'authored note',provenance:'Synthetic local fixture'},
 event:{id:'event',rev:2,body:'New adapter capability permits a controlled demonstration.',author_declared:'Fixture developer',classification:'authored note',provenance:'Synthetic local fixture'},
 support:{id:'support',rev:1,body:'A declared source for testing the proposed blocker match.',author_declared:'Fixture developer',classification:'authored note',provenance:'Synthetic local fixture'},
};
const edges=[['actor','pursues','objective'],['direct_route','blocked_by','constraint'],['intermediate','supports','objective'],['actor','selects','intermediate']];
const mk=(id,domain,source,roles,edges0=edges)=>({id,domain,source,author:'Fixture annotation',date:'2027-01-01',interpretation:'Authored relational structure',caveat:'Proposal; not truth.',roles,edges:edges0});
const p1=mk('software-path','engineering',rr('workflow'),{actor:'host',objective:'connect',direct_route:'direct API',constraint:'unavailable hook',intermediate:'wrapper'});
const p2=mk('garden-path','horticulture',rr('garden'),{actor:'gardener',objective:'growth',direct_route:'exposed planting',constraint:'harsh climate',intermediate:'protective planting'});
const p3=mk('foil-path','comparison',rr('foil'),{actor:'reviewer',objective:'measure results',direct_route:'input options',constraint:'unknown',intermediate:'comparison'},[['actor','compares','direct_route'],['direct_route','affects','objective'],['actor','records','constraint']]);
const p4={...p2,id:'reversed',source:rr('foil'),edges:p2.edges.map(([a,b,c])=>[c,b,a])};
ck('Cross-domain exact directed relational overlap',structuralMatch(p1,p2).shared_edges.length===4);
ck('Identical labels with different relation structure do not match',structuralMatch(p1,p3)===null);
ck('Reverse edges do not match',structuralMatch(p1,p4)===null);
ck('Same domain cannot qualify as analogy',structuralMatch(p1,{...p2,domain:'engineering'})===null);
const q={id:'q-curiosity',rev:3,question_status:'partial',formulation:'Can a forgotten question surface before inference?',original:{note:rr('q-curiosity'),note_author_declared:'Fixture questioner'},author_declared:'Fixture state author',source:'Synthetic state',obstacles:[{code:'insufficient_technology',proposed_cue_type:'new_capability',explanation:'Need controlled host callback.'}],reconsider_when:['Host callback becomes available.']};
const catalog={patterns:[p1,p2,p3],questionTriggers:[{question_id:q.id,question_state_rev:3,cue_type:'new_capability',required_tags:['host_callback'],author:'Fixture annotation',date:'2027-01-01',reason:'A controlled callback enables testing.',source:rr('support')}]};
const fixture=({question=q,linkCues=[],denySearch=false,mismatchId=null}={})=>{
 let count=0,requests=[];
 return Object.assign(async(name,args)=>{
  count++;requests.push({name,args});
  let data;
  if(name==='trace_search_v2'){
   if(denySearch)return {isError:true,content:[{type:'text',text:JSON.stringify({receipt:{status:'denied',request_id:'fixture-receipt-'+count},data:{error:'Denied fixture'}})}]};
   data={hits:Object.values(notes).filter(r=>(r.id+' '+r.body).toLowerCase().includes(args.query.toLowerCase())).map(r=>({kind:'note',id:r.id,rev:r.rev}))};
  }else if(name==='trace_get_record_v2'){
   const note=notes[args.id];
   data=note&&note.rev===args.rev?{status:'found',record:{...note,...(args.id===mismatchId?{rev:999}:{})}}:{status:'unknown'};
  } else if(name==='trace_find_question_cues')data={cues:linkCues};
  else if(name==='trace_list_questions')data={nodes:question.obstacles.some(o=>o.code===args.blocker_code&&o.proposed_cue_type===args.cue_type)?[{id:question.id,structured:true,question_status:question.question_status,question_state_revision:question.rev}]:[]};
  else if(name==='trace_get_question_state')data=args.id===question.id?{status:'found',record:question}:{status:'unknown'};
  else throw Error('unexpected write or tool: '+name);
  return {content:[{type:'text',text:JSON.stringify({receipt:{status:'returned',request_id:'fixture-receipt-'+count},data})}]};
 },{requests});
};
async function run(input,{h=host,api=fixture(),incoming=null,cat=catalog,throws=false}={}){
 let prompts=[];
 const result=await associativeTurn({input,host:h,incoming,catalog:cat},async p=>{
  prompts.push(p);if(throws)throw Error('synthetic recipient failure');const x=JSON.parse(p);return {exact_input:x.input,counts:[x.contextual.length,x.analogical.length,x.prospective.length]};
 },api);
 return {result,prompts,api};
}
const actual=await run('How can a workflow adapter help?');
ck('Contextual source and revision pinned',actual.result.supplied.contextual.some(x=>x.id==='workflow'&&x.rev===1&&x.author_declared==='Fixture developer'));
ck('Analogy surfaces horticulture record not sharing query words',actual.result.supplied.analogical.length===1&&actual.result.supplied.analogical[0].id==='garden');
ck('Analogical cue includes shared directed edges and concrete roles',actual.result.supplied.analogical[0].reason.shared_edges.length===4&&actual.result.supplied.analogical[0].reason.role_correspondence.some(x=>x.current==='host'&&x.other==='gardener'));
ck('Unrelated lexical foil not considered structural analogy',!actual.result.supplied.analogical.some(x=>x.id==='foil'));
ck('Actual callback receives exact assembled prompt once and original input',actual.prompts.length===1&&actual.prompts[0]===actual.result.prompt&&actual.result.recipient_result.exact_input==='How can a workflow adapter help?');
ck('Callback receives nonempty cues rather than only metadata',actual.result.recipient_result.counts[0]>0&&actual.result.recipient_result.counts[1]===1);
ck('Cues advisory and authored, not semantic inference',actual.result.supplied.analogical[0].advisory&&actual.result.supplied.analogical[0].reason.semantic_inference===false);
const mixed=await run('Could you implement that idea? And another round of training?');
ck('Mixed intent prioritizes at least one source for each group',mixed.result.supplied.contextual.some(x=>x.id==='training')&&mixed.result.supplied.contextual.some(x=>x.id==='contextual'));
const incoming={ref:rr('event',2),cue_type:'new_capability',tags:['host_callback']};
const p=await run('New capability.',{incoming});
ck('Actual typed event exact note linked to exact open blocker',p.result.supplied.prospective.length===1&&p.result.supplied.prospective[0].question_id===q.id&&p.result.supplied.prospective[0].state_rev===3&&p.result.supplied.prospective[0].reason.matched_blocker==='insufficient_technology');
ck('Prospective original and authors preserved',p.result.supplied.prospective[0].original_note.id===q.id&&p.result.supplied.prospective[0].original_author_declared==='Fixture questioner'&&p.result.supplied.prospective[0].incoming.note.rev===2);
ck('Prospective cue actually reaches callback',p.result.recipient_result.counts[2]===1&&p.prompts[0].includes('Need controlled host callback'));
const wrong=await run('New capability.',{incoming:{...incoming,tags:['unrelated']}});
ck('Wrong typed event tags do not trigger blocker',wrong.result.supplied.prospective.length===0);
const stale=await run('New capability.',{incoming,api:fixture({question:{...q,rev:4}})});
ck('Stale authored question-state descriptor cannot silently match latest',stale.result.supplied.prospective.length===0);
const dormant=await run('New capability.',{incoming,api:fixture({question:{...q,question_status:'dismissed'}})});
ck('Dismissed question is not automatically reopened/selected',dormant.result.supplied.prospective.length===0);
const graph=await run('New capability.',{incoming:{...incoming,tags:[]},api:fixture({linkCues:[{question:{id:q.id,state_rev:3},reason_codes:['newer_pinned_evidence'],prior_evidence:[rr('event',1)],prior_related:[],links:[]}]})});
ck('Explicit linked question cue distinct from typed blocker proposal',graph.result.supplied.prospective[0].reason.type==='existing_explicit_connection');
const missing=await run('New capability.',{incoming:{...incoming,ref:rr('event',3)}});
ck('Nonexistent incoming revision cannot trigger',missing.result.supplied.prospective.length===0&&missing.result.failures.some(f=>f.error.includes('exact note absent')));
const disabled=await run('Do not fetch additional records during this test.',{incoming});
ck('No-retrieval request blocks all three modes and no calls',disabled.api.requests.length===0&&disabled.result.recipient_result.counts.join(',')==='0,0,0');
const unauth=await run('workflow adapter',{h:{...host,recipientAuthorized:false},incoming});
ck('Unauthorized callback scope means zero Bridge calls',unauth.api.requests.length===0&&unauth.result.recipient_result.counts.join(',')==='0,0,0');
const cross=await run('Can we test that?',{h:{...host,previous:{...host.previous,conversationId:'other'}}});
ck('Ambiguous cross-conversation cue absence verified at dispatcher',cross.api.requests.length===0&&cross.result.recipient_result.counts.join(',')==='0,0,0');
const irrelevant=await run('Zebra xylophone.');
ck('Unrelated topic abstains',irrelevant.result.recipient_result.counts.join(',')==='0,0,0');
const mismatch=await run('workflow adapter',{api:fixture({mismatchId:'workflow'})});
ck('Wrong exact revision rejected',!mismatch.result.supplied.contextual.some(x=>x.id==='workflow')&&mismatch.result.failures.some(f=>f.error.includes('reference mismatch')));
const denied=await run('workflow adapter',{api:fixture({denySearch:true})});
ck('Denied lookup explicit and original prompt still reaches callback',denied.result.failures.length>0&&denied.result.callback_status==='returned'&&denied.result.supplied.contextual.length===0);
const failed=await run('workflow adapter',{throws:true});
ck('Callback failure not reported as delivered',failed.result.callback_status==='failed'&&failed.result.recipient_result===null&&failed.prompts.length===1);
ck('Only read operations in every recall trial',[actual,mixed,p,wrong,stale,dormant,graph,missing,disabled,unauth,cross,irrelevant,mismatch,denied,failed].every(x=>x.api.requests.every(t=>['trace_search_v2','trace_get_record_v2','trace_find_question_cues','trace_list_questions','trace_get_question_state'].includes(t.name))));
ck('Bounded tool and cue counts',[actual,mixed,p,wrong,stale,dormant,graph,missing,disabled,unauth,cross,irrelevant,mismatch,denied,failed].every(x=>x.result.events.length<=24&&x.result.supplied.contextual.length<=2&&x.result.supplied.analogical.length<=2&&x.result.supplied.prospective.length<=2));

const temp=mkdtempSync(join(tmpdir(),'trace-observation-')),dbPath=join(temp,'test.sqlite');
const log=new ObservationLog(dbPath);
const digest=createHash('sha256').update(readFileSync(new URL('./recall-initial.mjs',import.meta.url))).digest('hex');
const base={scope:'fixture-prototype',limitation_key:'generic-followup-anchor',incident_id:'fixture-initial-observation',observer_declared:'Fixture tester',discovery_origin:'test_detected',observed_utc:new Date().toISOString(),source_refs:[{type:'runtime_test',id:'fixture-before',artifact_sha256:digest}],expected:'A contextless action word should not anchor a new subject.',observed:'The initial selector anchored on revisit.'};
const one=log.append({...base,record_id:'fixture-inc-1',kind:'incident'});
ck('One observed incident never establishes recurrence',log.summary(base.scope,base.limitation_key).distinct_observed_incidents===1&&log.summary(base.scope,base.limitation_key).recurrence_established===false);
assert.throws(()=>log.append({...base,record_id:'fixture-duplicated-inc',kind:'incident'}));ck('Duplicate incident cannot inflate recurrence',log.summary(base.scope,base.limitation_key).distinct_observed_incidents===1);
log.append({...base,record_id:'fixture-follow-1',kind:'outcome',attempted_change:'Add action inflection handling',outcome:'Retest inherited context.'});
ck('Follow-up belongs to same incident not recurrence',log.summary(base.scope,base.limitation_key).distinct_observed_incidents===1&&log.summary(base.scope,base.limitation_key).followups===1);
assert.throws(()=>log.append({...base,record_id:'fixture-no-origin',kind:'attempt',incident_id:'missing'}));ck('No fabricated followup without incident',log.history(base.scope,base.limitation_key).length===2);
log.append({...base,record_id:'fixture-counter-1',kind:'counterexample',observed:'Explicit topic remains charger.'});
ck('Counterexample preserved separately',log.summary(base.scope,base.limitation_key).counterexamples===1);
assert.throws(()=>log.db.exec("UPDATE observations SET detail='tamper'"));assert.throws(()=>log.db.exec("DELETE FROM observations"));assert.throws(()=>log.db.exec("INSERT OR REPLACE INTO observations SELECT * FROM observations LIMIT 1"));assert.throws(()=>log.db.exec("INSERT OR REPLACE INTO observations SELECT 'alternate-id',scope,limitation_key,incident_id,record_kind,recorded_utc,detail,prev_sha256,sha256 FROM observations WHERE record_kind='incident' LIMIT 1"));ck('Direct SQL mutation and alternate-ID replacement denied',log.verify().ok);
const pre=JSON.stringify(log.history(base.scope,base.limitation_key)),verified=log.verify();log.close();
const reopened=new ObservationLog(dbPath);
ck('Exact observation history survives close and reopen',JSON.stringify(reopened.history(base.scope,base.limitation_key))===pre&&reopened.verify().head_sha256===verified.head_sha256);
reopened.close();rmSync(temp,{recursive:true,force:true});
console.log(JSON.stringify({checks:checks.length,passed:checks,scope:'Synthetic fixture adapter and actual owned-runtime callback; local real SQLite authored observation log. Live read-only Bridge integration trials are separate.'},null,2));
