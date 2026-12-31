const snapshot = {"scope":"Empty review snapshot; private historical records omitted.","source_ledger_sha256":null,"source_release":null,"records":[],"unexported_references":[]};
const str=(max)=>({type:'string',minLength:1,maxLength:max});
const schema=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const tools=[
 {name:'trace_snapshot_v2',description:'Describe the private versioned TRACE bridge and count owner-scoped records.',inputSchema:schema({}),annotations:{readOnlyHint:true}},
 {name:'trace_search_v2',description:'Search historical and current memory, with exact identifiers. No match is not proof of absence.',inputSchema:schema({query:str(200),history:{type:'boolean'},kind:{type:'string',enum:['note','receipt']}},['query']),annotations:{readOnlyHint:true}},
 {name:'trace_get_record_v2',description:'Read an exact note revision or a tool receipt, or the latest revision when omitted.',inputSchema:schema({id:str(100),kind:{type:'string',enum:['note','receipt']},rev:{type:'integer',minimum:1}},['id','kind']),annotations:{readOnlyHint:true}},
 {name:'trace_save_memory',description:'Append a newly authored memory or add a revision to an existing note. Use expected_revision=0 for new IDs; existing revisions require exact current revision. Never changes previous records or original evidence. Author is self-declared, not proof of model identity. Only save when authorized; no secrets.',inputSchema:schema({id:str(100),expected_revision:{type:'integer',minimum:0},kind:{type:'string',enum:['experience','knowledge','autobiography','reflection','prospective']},author:str(100),body:str(12000),source:str(1500)},['id','expected_revision','kind','author','body','source']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}}
];
const kinds=['experience','knowledge','autobiography','reflection','prospective'];
const base=(id)=>snapshot.records.filter(x=>x.kind==='note'&&x.id===id).sort((a,b)=>b.rev-a.rev)[0];
const terms=s=>s.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];
const rowRecord=(r)=>({kind:'note',id:r.id,rev:r.rev,record:{id:r.id,rev:r.rev,parent:r.parent,kind:r.kind,author_declared:r.author,body:r.body,provenance:r.provenance,utc:r.utc,request_id:r.request_id,classification:'author-submitted memory; not execution evidence'}});
class Bad extends Error{}
function validText(x,max){return typeof x==='string'&&x.trim().length>0&&x.length<=max}
function check(a,allowed){if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(k=>!allowed.includes(k)))throw new Bad('invalid arguments')}
function identity(req){return req.headers.get('oai-authenticated-user-id')}
function parsed(a){return JSON.stringify(a)}
// A recorder identity comes from server code, never from agent-supplied arguments.
// A run ID identifies one loaded Worker module, not a ChatGPT conversation.
let recorderRunId;
function makeRecorderAttribution(){return Object.freeze({
 recorder_id:'trace-memory-bridge-2',recorder_run_id:recorderRunId??=(crypto.randomUUID()),recorder_release:'0.8.0',
 principal_scope:'authenticated_owner',actor_id:null,session_id:null,model_id:null,
 assurance:'server_generated_recorder; platform_authenticated_owner; actor_session_model_unavailable'
})}
const historicalAttribution=Object.freeze({recorder_id:null,recorder_run_id:null,recorder_release:null,
 principal_scope:'not_established_by_this_attribution_record',actor_id:null,session_id:null,model_id:null,
 assurance:'not_recorded_at_time; do_not_infer'});
const readAttribution=value=>value===null||value===undefined?historicalAttribution:JSON.parse(value);
async function readAll(db,owner){const r=await db.prepare('SELECT * FROM notes WHERE owner_id=? ORDER BY id,rev').bind(owner).all();return snapshot.records.concat(r.results.map(rowRecord))}
const nodeTypes=['experience','observation','evidence','concept','hypothesis','discovery','belief','mistake','correction','question','intellectual_contribution','lesson','future_research','intellectual_operation'];
const relationTypes=['supports','contradicts','depends_upon','inspired_by','analogous_to','generalizes','counterexample','revises','explains','requires_reconsideration','unresolved'];
const enumOf=values=>({type:'string',enum:values});
const graphKinds=['link','trail','classification','review'];
const refSchema=schema({id:str(100),rev:{type:'integer',minimum:1}},['id','rev']);
const common={id:str(100),expected_revision:{type:'integer',minimum:0},author:str(100),source:str(1500)};
const commonKeys=Object.keys(common);
const questionStatuses=['open','partial','waiting','provisionally_resolved','reframed','reopened','deferred','abandoned','dismissed'];
const questionTypes=['empirical','methodological','philosophical','commitment','other'];
const blockerCueTypes={
 insufficient_evidence:'new_evidence',
 insufficient_technology:'new_capability',
 inadequate_conceptual_framing:'alternative_framing',
 missing_person_or_perspective:'new_perspective',
 time:'time_review',
 multiple_valid_answers:'competing_answer',
 other:'manual_review'
};
const blockerCodes=Object.keys(blockerCueTypes),cueTypes=Object.values(blockerCueTypes);
const qFilter={query:str(200),id:str(100),question_status:enumOf([...questionStatuses,'unstructured']),question_type:enumOf([...questionTypes,'unclassified']),blocker_code:enumOf(blockerCodes),cue_type:enumOf(cueTypes),limit:{type:'integer',minimum:1,maximum:100},after:str(100)};
const qTextList={type:'array',items:str(600),maxItems:8};
const qBlockerList={type:'array',items:schema({code:enumOf(blockerCodes),explanation:str(600)},['code','explanation']),maxItems:8};
const qRefs={type:'array',items:refSchema,maxItems:12};
const graphTool=(name,description,properties,required,write=false)=>({name,description,inputSchema:schema(properties,required),annotations:{readOnlyHint:!write,destructiveHint:false,idempotentHint:!write,openWorldHint:false}});
const graphTools=[
 graphTool('trace_initialize','Describe the associative memory capabilities, record counts, and evidence boundaries.',{},[]),
 graphTool('trace_create_link','Append a versioned directed link. expected_revision=0 creates; exact current revision revises. References are pinned to existing note revisions. Author and relationship status are claims, not independent proof.',{...common,from:refSchema,to:refSchema,relation:enumOf(relationTypes),status:enumOf(['demonstrated','proposed','analogy','speculation','withdrawn']),explanation:str(2500),evidence:{type:'array',items:refSchema,maxItems:12}},[...commonKeys,'from','to','relation','status','explanation','evidence'],true),
 graphTool('trace_create_trail','Append a versioned trail with ordered pinned link references. Branch or merge by supplying parent trail revisions. Annotation records rejected alternatives and unknowns. No sharing beyond private owner.',{...common,title:str(150),steps:{type:'array',items:refSchema,minItems:1,maxItems:30},parents:{type:'array',items:refSchema,maxItems:5},annotation:str(4000)},[...commonKeys,'title','steps','parents','annotation'],true),
 graphTool('trace_classify_node','Append multiple classifications of an exact note, including intellectual_operation. Does not edit the note or grant authority.',{...common,note:refSchema,classes:{type:'array',items:enumOf(nodeTypes),minItems:1,maxItems:14},explanation:str(2000)},[...commonKeys,'note','classes','explanation'],true),
 graphTool('trace_get_graph_record','Retrieve an exact link, trail, classification or review revision; omitted rev retrieves latest. A trail includes its pinned link versions.',{kind:enumOf(graphKinds),id:str(100),rev:{type:'integer',minimum:1}},['kind','id']),
 graphTool('trace_explore_network','Explore local bidirectional links, a bounded network, or a shortest path; query filters labels, not semantic inference. Distinguishes withdrawn and stale edges. Use note read for full contents.',{target:str(100),depth:{type:'integer',minimum:0,maximum:5},...qFilter,relation:enumOf(relationTypes),mode:enumOf(['network','connections','path','contradictions','questions','trails'])},['mode']),
 graphTool('trace_get_dependencies','Find claims linked by declared depends_upon relations to a specified note. Returns transitive potential review targets, not automatic falsification. Other edge types do not propagate.',{id:str(100),rev:{type:'integer',minimum:1}},['id']),
 graphTool('trace_flag_for_review','Append a versioned review flag, or mark it resolved, without rewriting a note. A flag is a review request not a verdict.',{...common,note:refSchema,reason:str(2500),status:enumOf(['open','resolved'])},[...commonKeys,'note','reason','status'],true)
];
tools.push(...graphTools);
const graphWrites=new Set(graphTools.filter(t=>!t.annotations.readOnlyHint).map(t=>t.name));
const questionTools=[
 graphTool('trace_append_question_state','Append an owner-scoped question-state snapshot. Initial state pins an exact origin note and wording; later revisions preserve it. Use expected_revision=0 to introduce a question; exact current revision to revise. Status is an authored judgment, not truth. Reframing changes formulation without rewriting the original.',{...common,original:schema({note:refSchema,wording:str(1200),wording_basis:enumOf(['verbatim_from_note','paraphrase'])},['note','wording','wording_basis']),formulation:str(1200),question_status:enumOf(questionStatuses),question_type:enumOf(questionTypes),reason:str(1500),decision_by_declared:str(100),known:qTextList,unknown:qTextList,obstacles:qBlockerList,candidate_answers:qTextList,reconsider_when:qTextList,evidence:qRefs,related:qRefs},[...commonKeys,'formulation','question_status','question_type','reason','known','unknown','obstacles','candidate_answers','reconsider_when','evidence','related'],true),
 graphTool('trace_get_question_state','Retrieve the latest or exact prior question-state revision, including the immutable original and recorded state author/reason. Unknown means no matching structured state in this owner scope.',{id:str(100),rev:{type:'integer',minimum:1}},['id']),
 graphTool('trace_list_questions','List structured questions and legacy question/prospective/future_research notes. Query matches keywords in full current note or state; filters support explicit status/type, blocker code and proposed cue type; use next_after cursor for next page. Unstructured candidates have no recorded lifecycle status.',qFilter,[]),
 graphTool('trace_find_question_cues','Find up to 12 questions with explicit evidence/related references or graph links to a newly available exact note revision. Advisory only, no scheduling, no semantic proof, no writes or automatic reopening.',{incoming:refSchema,limit:{type:'integer',minimum:1,maximum:12}},['incoming'])
];
tools.push(...questionTools);
const questionWrites=new Set(questionTools.filter(t=>!t.annotations.readOnlyHint).map(t=>t.name));
const ident=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9_-]{0,99}$/.test(x);
const validRev=x=>Number.isSafeInteger(x)&&x>=1;
const key=x=>x.id+'@'+x.rev;
const latestOf=rows=>{const m=new Map();for(const r of rows){const k=(r.kind||'')+':'+r.id;if(!m.has(k)||m.get(k).rev<r.rev)m.set(k,r)}return [...m.values()]};
const qRow=r=>({id:r.id,rev:r.rev,parent:r.parent,author_declared:r.author,source:r.source,utc:r.utc,request_id:r.request_id,...JSON.parse(r.payload),classification:'authored question state; not proof of truth or independently authenticated agent identity'});
async function qCurrent(db,owner,id){
 const r=(await db.prepare('SELECT * FROM question_states WHERE owner_id=? AND id=? ORDER BY rev DESC LIMIT 1').bind(owner,id).all()).results[0];return r?qRow(r):null;
}
async function qLatest(db,owner){
 const rows=(await db.prepare('SELECT q.* FROM question_states q JOIN (SELECT id,MAX(rev) latest FROM question_states WHERE owner_id=? GROUP BY id) l ON q.id=l.id AND q.rev=l.latest WHERE q.owner_id=? ORDER BY q.id LIMIT 1001').bind(owner,owner).all()).results;
 if(rows.length>1000)throw new Bad('question pilot capacity reached; no truncated list');
 return rows.map(qRow);
}
function noteRefValid(x){return !!x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===2&&ident(x.id)&&validRev(x.rev)}
function qLookup(notes,x){if(!noteRefValid(x))throw new Bad('invalid pinned note reference');const r=notes.find(n=>key(n)===key(x));if(!r)throw new Bad('unknown pinned note reference in owner scope');return r}
function qListRefs(notes,values){if(!Array.isArray(values)||values.length>12)throw new Bad('invalid question reference list');for(const x of values)qLookup(notes,x);if(new Set(values.map(key)).size!==values.length)throw new Bad('duplicate question reference')}
function qValidateFilter(a){
 if('query'in a&&(!validText(a.query,200)||!terms(a.query).length))throw new Bad('nonempty question search keywords required');
 if('id'in a&&!ident(a.id)||'after'in a&&!ident(a.after))throw new Bad('invalid question ID or pagination cursor');
 if('question_status'in a&&![...questionStatuses,'unstructured'].includes(a.question_status)||'question_type'in a&&![...questionTypes,'unclassified'].includes(a.question_type))throw new Bad('invalid question status or type');
 if('blocker_code'in a&&!blockerCodes.includes(a.blocker_code)||'cue_type'in a&&!cueTypes.includes(a.cue_type))throw new Bad('invalid question blocker code or cue type');
 if('limit'in a&&(!Number.isInteger(a.limit)||a.limit<1||a.limit>100))throw new Bad('invalid question page size');
}
function qSummary(n,c){
 return {id:n.id,rev:n.rev,kind:n.record.kind,author_declared:n.record.author_declared??n.record.actor,utc:n.record.utc,classes:[...new Set([n.record.kind,...c.filter(r=>r.kind==='classification'&&key(r.note)===key(n)).flatMap(r=>r.classes)])],title:typeof n.record.body==='object'?(n.record.body.title??n.id):n.id};
}
function qReview(q,latestNotes){
 if(!q)return {origin_note_has_later_revision:false,stale_evidence:[],stale_related:[]};
 const revisions=new Map(latestNotes.map(n=>[n.id,n.rev]));
 return {origin_note_has_later_revision:revisions.get(q.original.note.id)>q.original.note.rev,stale_evidence:q.evidence.filter(r=>revisions.get(r.id)>r.rev).map(r=>({...r,current_rev:revisions.get(r.id)})),stale_related:q.related.filter(r=>revisions.get(r.id)>r.rev).map(r=>({...r,current_rev:revisions.get(r.id)}))};
}
async function questionList(a,db,owner,latestNotes,current,links){
 qValidateFilter(a);
 const stateById=new Map((await qLatest(db,owner)).map(q=>[q.id,q]));
 const nById=new Map(latestNotes.map(n=>[n.id,n]));
 const nodes=latestNotes.map(n=>{
  const summary=qSummary(n,current),q=stateById.get(n.id);
  if(!q&&!summary.classes.some(c=>['question','prospective','future_research'].includes(c)))return null;
  const info=qReview(q,latestNotes);
  return {...summary,classes:q?[...new Set([...summary.classes,'question'])]:summary.classes,question_status:q?.question_status??'unstructured',question_type:q?.question_type??'unclassified',question_state_revision:q?.rev??null,formulation:q?.formulation??null,original:q?.original??null,last_reviewed_utc:q?.utc??null,structured:!!q,blocker_codes:[...new Set(q?.obstacles.map(o=>o.code)??[])],proposed_cue_types:[...new Set(q?.obstacles.map(o=>o.proposed_cue_type)??[])],needs_review:!!(info.stale_evidence.length||info.stale_related.length),...info};
 }).filter(Boolean).filter(n=>(!a.id||n.id===a.id)&&(!a.question_status||n.question_status===a.question_status)&&(!a.question_type||n.question_type===a.question_type)&&(!a.blocker_code||n.blocker_codes.includes(a.blocker_code))&&(!a.cue_type||n.proposed_cue_types.includes(a.cue_type))&&(!a.query||terms(a.query).every(w=>terms(parsed({note:nById.get(n.id),state:stateById.get(n.id)??null})).includes(w))));
 nodes.sort((x,y)=>x.id<y.id?-1:x.id>y.id?1:0);
 const filtered=nodes.filter(n=>!a.after||n.id>a.after);
 const limit=a.limit??50,page=filtered.slice(0,limit),ids=new Set(page.map(n=>n.id));
 return {nodes:page,review_flags:current.filter(r=>r.kind==='review'&&r.status==='open'&&ids.has(r.note.id)),stale_links:links.filter(r=>r.needs_review&&(ids.has(r.from.id)||ids.has(r.to.id))),page:{limit,matched_total:nodes.length,returned:page.length,next_after:filtered.length>page.length?page.at(-1).id:null,ordering:'stable lexical note ID; current live projection, not a frozen snapshot'},meaning:'Unstructured legacy candidates are not asserted open questions. Structured statuses and explanations are author-submitted judgments, not adjudicated truth. A question can be provisionally resolved and revisited. No automatic recall or state changes.'};
}
async function questionRun(name,a,db,owner,receipt){
 const tool=questionTools.find(t=>t.name===name);
 check(a,Object.keys(tool.inputSchema.properties));if(tool.inputSchema.required.some(k=>!(k in a)))throw new Bad('missing required question fields');
 if(name==='trace_list_questions')return graphRun('trace_explore_network',{...a,mode:'questions'},db,owner,receipt);
 if(name==='trace_get_question_state'){
  if(!ident(a.id)||('rev'in a&&!validRev(a.rev)))throw new Bad('invalid question read');
  const latest=await qCurrent(db,owner,a.id);
  if(!latest)return {status:'unknown',id:a.id};
  const raw=a.rev?(await db.prepare('SELECT * FROM question_states WHERE owner_id=? AND id=? AND rev=?').bind(owner,a.id,a.rev).all()).results[0]:null;
  const selected=a.rev?(raw?qRow(raw):null):latest;
  if(!selected)return {status:'unknown',id:a.id,latest_revision:latest.rev};
  const notes=(await readAll(db,owner)).filter(r=>r.kind==='note');
  const origin=notes.find(n=>key(n)===key(selected.original.note));
  return {status:'found',id:a.id,rev:selected.rev,latest_revision:latest.rev,record:selected,origin_note_available:!!origin,review:qReview(selected,latestOf(notes)),meaning:'Read exact prior state by revision. Original wording is pinned to the author-submitted note, not a claim about the original conversation.'};
 }
 const notes=(await readAll(db,owner)).filter(r=>r.kind==='note');
 if(name==='trace_find_question_cues'){
  const incoming=qLookup(notes,a.incoming);
  if('limit'in a&&(!Number.isInteger(a.limit)||a.limit<1||a.limit>12))throw new Bad('invalid cue limit');
  const rows=await graphRows(db,owner);if(rows.length>1000)throw new Bad('graph pilot capacity reached; no truncated cues');const current=latestOf(rows);
  const links=current.filter(r=>r.kind==='link'&&r.status!=='withdrawn'&&(r.from.id===incoming.id||r.to.id===incoming.id));
  const states=await qLatest(db,owner);const cues=[];
  for(const q of states){
   if(q.id===incoming.id)continue;
   const evidence=q.evidence.filter(r=>r.id===incoming.id&&r.rev<incoming.rev),related=q.related.filter(r=>r.id===incoming.id&&r.rev<incoming.rev);
   const matches=links.filter(l=>(l.from.id===q.id&&l.to.id===incoming.id&&l.to.rev<=incoming.rev)||(l.to.id===q.id&&l.from.id===incoming.id&&l.from.rev<=incoming.rev));
   const reasons=[...(evidence.length?['newer_pinned_evidence']:[]),...(related.length?['newer_related_note']:[]),...(matches.length?['declared_graph_connection']:[])];
   if(reasons.length)cues.push({question:{id:q.id,state_rev:q.rev,formulation:q.formulation,question_status:q.question_status,original:q.original},incoming:a.incoming,reason_codes:reasons,proposed_reminders:q.obstacles.map(o=>({blocker_code:o.code,explanation:o.explanation,cue_type:o.proposed_cue_type})),prior_evidence:evidence,prior_related:related,links:matches.map(l=>({id:l.id,rev:l.rev,relation:l.relation,status:l.status,from:l.from,to:l.to,exact_incoming_revision:(l.from.id===incoming.id?l.from.rev:l.to.rev)===incoming.rev})),advisory:true});
  }
  cues.sort((x,y)=>Number(y.reason_codes.includes('newer_pinned_evidence'))-Number(x.reason_codes.includes('newer_pinned_evidence'))||(x.question.id<y.question.id?-1:x.question.id>y.question.id?1:0));
  const limit=a.limit??6;return {incoming:a.incoming,cues:cues.slice(0,limit),matched_total:cues.length,truncated:cues.length>limit,meaning:'Known owner-scoped links and newer explicitly pinned note references only. This is a candidate cue, not proof of relevance, truth, closure, or automatic prompting. No state writes.'};
 }
 if(!ident(a.id)||!Number.isSafeInteger(a.expected_revision)||a.expected_revision<0||!validText(a.author,100)||!validText(a.source,1500)||!validText(a.reason,1500)||!validText(a.formulation,1200)||!questionStatuses.includes(a.question_status)||!questionTypes.includes(a.question_type)||parsed(a).length>24000)throw new Bad('invalid question snapshot');
 for(const k of ['known','unknown','candidate_answers','reconsider_when'])if(!Array.isArray(a[k])||a[k].length>8||!a[k].every(x=>validText(x,600)))throw new Bad('invalid question text list: '+k);
 if(!Array.isArray(a.obstacles)||a.obstacles.length>8||a.obstacles.some(o=>!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).length!==2||!blockerCodes.includes(o.code)||!validText(o.explanation,600)))throw new Bad('invalid structured blockers; supply code and explanation');
 const obstacles=a.obstacles.map(o=>({...o,proposed_cue_type:blockerCueTypes[o.code]}));
 const dormant=['deferred','abandoned','dismissed'];
 if('decision_by_declared'in a&&(!dormant.includes(a.question_status)||!validText(a.decision_by_declared,100)))throw new Bad('decision attribution belongs only to deferred, abandoned or dismissed states');
 qListRefs(notes,a.evidence);qListRefs(notes,a.related);
 const previous=await qCurrent(db,owner,a.id),expected=a.expected_revision,rev=expected+1,utc=new Date().toISOString();
 const finishDetail=(detail)=>db.prepare("INSERT INTO receipts(request_id,stage,owner_id,utc,operation,detail,attribution_json) VALUES(?,'finished',?,?,?,?,?)").bind(receipt.request_id,owner,utc,name,parsed(detail),parsed(receipt.attribution));
 const conflict={status:'conflict',id:a.id,expected_revision:expected};
 if((previous?.rev??0)!==expected){await finishDetail(conflict).run();return {...conflict,receipt_id:receipt.request_id}}
 let original;
 if(!previous){
  if(!a.original||typeof a.original!=='object'||Array.isArray(a.original)||Object.keys(a.original).length!==3||!['note','wording','wording_basis'].every(k=>k in a.original)||!validText(a.original.wording,1200)||!['verbatim_from_note','paraphrase'].includes(a.original.wording_basis))throw new Bad('new question requires original pinned note and wording');
  const note=qLookup(notes,a.original.note);
  if(note.id!==a.id)throw new Bad('question ID must match origin note ID');
  const body=typeof note.record.body==='string'?note.record.body:parsed(note.record.body);
  if(a.original.wording_basis==='verbatim_from_note'&&!body.includes(a.original.wording))throw new Bad('verbatim wording not found in pinned note');
  if(a.formulation!==a.original.wording)throw new Bad('initial formulation must equal original wording');
  if(['reopened','reframed'].includes(a.question_status))throw new Bad('new question cannot be reopened or reframed');
  original={...a.original,note_author_declared:note.record.author_declared??note.record.actor??null,note_created_utc:note.record.utc??null,note_request_id:note.record.request_id??null};
 }else{
  if('original'in a)throw new Bad('original question is immutable; omit original on later revisions');
  original=previous.original;
  if(a.question_status==='reframed'?(a.formulation===previous.formulation):(a.formulation!==previous.formulation))throw new Bad('changed wording requires explicit reframed status and reason');
  if(['provisionally_resolved','abandoned','dismissed'].includes(previous.question_status)&&![previous.question_status,'reopened','reframed'].includes(a.question_status))throw new Bad('reopen or reframe the prior inactive inquiry before changing its state');
  if(a.question_status==='reopened'&&!['waiting','provisionally_resolved','reframed',...dormant].includes(previous.question_status))throw new Bad('reopened requires a previously waiting, provisionally resolved, reframed, deferred, abandoned or dismissed question');
 }
 if(a.question_status==='partial'&&(!a.known.length||!a.unknown.length))throw new Bad('partial understanding requires known and unknown statements');
 if(a.question_status==='waiting'&&!a.obstacles.length)throw new Bad('waiting requires a named obstacle');
 if(a.question_status==='provisionally_resolved'&&(!a.candidate_answers.length||!a.evidence.length))throw new Bad('provisional resolution requires candidate answer and pinned evidence');
 const payload={original,formulation:a.formulation,question_status:a.question_status,question_type:a.question_type,reason:a.reason,decision_by_declared:dormant.includes(a.question_status)?a.decision_by_declared??a.author:null,known:a.known,unknown:a.unknown,obstacles,candidate_answers:a.candidate_answers,reconsider_when:a.reconsider_when,evidence:a.evidence,related:a.related};
 const saved={status:'saved',id:a.id,rev,parent:expected||null,question_status:a.question_status};
 const insert=db.prepare('INSERT INTO question_states(owner_id,id,rev,parent,author,source,utc,payload,request_id) SELECT ?,?,?,?,?,?,?,?,? WHERE ?=COALESCE((SELECT MAX(rev) FROM question_states WHERE owner_id=? AND id=?),0)').bind(owner,a.id,rev,expected||null,a.author,a.source,utc,parsed(payload),receipt.request_id,expected,owner,a.id);
 const finish=db.prepare("INSERT INTO receipts(request_id,stage,owner_id,utc,operation,detail,attribution_json) SELECT ?,'finished',?,?,?,CASE WHEN EXISTS(SELECT 1 FROM question_states WHERE request_id=?) THEN ? ELSE ? END,?").bind(receipt.request_id,owner,utc,name,receipt.request_id,parsed(saved),parsed(conflict),parsed(receipt.attribution));
 const results=await db.batch([insert,finish]);return {...(results[0].meta.changes===1?saved:conflict),receipt_id:receipt.request_id};
}
const graphRow=r=>({kind:r.kind,id:r.id,rev:r.rev,parent:r.parent,author_declared:r.author,utc:r.utc,request_id:r.request_id,...JSON.parse(r.payload),classification:'author-submitted intellectual record; not execution evidence'});
async function graphRows(db,owner){return (await db.prepare('SELECT * FROM graph_records WHERE owner_id=? ORDER BY kind,id,rev LIMIT 1001').bind(owner).all()).results.map(graphRow)}
async function graphRun(name,a,db,owner,receipt){
 const schemaDef=graphTools.find(t=>t.name===name);if(!schemaDef)throw new Bad('unknown graph operation');
 check(a,Object.keys(schemaDef.inputSchema.properties));if(schemaDef.inputSchema.required.some(k=>!(k in a)))throw new Bad('missing required fields');
 const notes=(await readAll(db,owner)).filter(r=>r.kind==='note');const rows=await graphRows(db,owner);if(rows.length>1000||notes.length>1000)throw new Bad('graph pilot capacity reached; pagination required, no truncated answer');
 const current=latestOf(rows);const latestNotes=latestOf(notes);
 const nrev=new Map(latestNotes.map(n=>[n.id,n.rev]));
 const noteset=new Set(notes.map(key));
 const ref=(x,kind='note')=>{if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).length!==2||!ident(x.id)||!validRev(x.rev)||(kind==='note'?!noteset.has(key(x)):!rows.some(r=>r.kind===kind&&r.id===x.id&&r.rev===x.rev)))throw new Bad('unknown or invalid pinned '+kind+' reference')};
 const listRefs=(x,kind,max,min=0)=>{if(!Array.isArray(x)||x.length>max||x.length<min)throw new Bad('invalid reference list');for(const r of x)ref(r,kind)};
 const stale=r=>r.kind==='link'&&(nrev.get(r.from.id)!==r.from.rev||nrev.get(r.to.id)!==r.to.rev||r.evidence.some(e=>nrev.get(e.id)!==e.rev));
 const edge=r=>({...r,needs_review:stale(r)});
 const links=current.filter(r=>r.kind==='link'&&r.status!=='withdrawn').map(edge);
 if(name==='trace_initialize')return {question_lifecycle:{operations:questionTools.map(t=>t.name),states:questionStatuses,types:questionTypes,blocker_cue_types:blockerCueTypes,structured_questions:(await qLatest(db,owner)).length,originals_immutable:true,automatic_cues:false},notes:latestNotes.length,note_revisions:notes.length,links:links.length,graph_revisions:rows.length,trails:current.filter(r=>r.kind==='trail').length,stale_links:links.filter(r=>r.needs_review).length,operations:graphTools.map(t=>t.name),node_types:nodeTypes,relation_types:relationTypes,limitations:'Owner-scoped private graph; declarations are not proof of truth or individual identity. Exact links, no embedding or automatic inference. Pilot limit 1000 note and graph revisions each.'};
 if(graphWrites.has(name)){
  if(!ident(a.id)||!Number.isSafeInteger(a.expected_revision)||a.expected_revision<0||!validText(a.author,100)||!validText(a.source,1500))throw new Bad('invalid record fields');
  let kind,payload;const p={source:a.source};
  if(name==='trace_create_link'){
   ref(a.from);ref(a.to);listRefs(a.evidence,'note',12);
   if(key(a.from)===key(a.to)||!relationTypes.includes(a.relation)||!['demonstrated','proposed','analogy','speculation','withdrawn'].includes(a.status)||!validText(a.explanation,2500))throw new Bad('invalid link');
   if(a.status==='demonstrated'&&!a.evidence.length)throw new Bad('demonstrated claim requires evidence reference');
   kind='link';payload={...p,from:a.from,to:a.to,relation:a.relation,status:a.status,explanation:a.explanation,evidence:a.evidence};
  }else if(name==='trace_create_trail'){
   listRefs(a.steps,'link',30,1);listRefs(a.parents,'trail',5);
   if(!validText(a.title,150)||!validText(a.annotation,4000))throw new Bad('invalid trail');
   // Every successive edge must meet the previous edge, in either direction.
   const edges=a.steps.map(s=>rows.find(r=>r.kind==='link'&&r.id===s.id&&r.rev===s.rev));
   let ends=[key(edges[0].from),key(edges[0].to)];
   for(const e of edges.slice(1)){const next=[];if(ends.includes(key(e.from)))next.push(key(e.to));if(ends.includes(key(e.to)))next.push(key(e.from));if(!next.length)throw new Bad('trail must be a connected walk through exact note revisions');ends=next}
   kind='trail';payload={...p,title:a.title,steps:a.steps,parents:a.parents,annotation:a.annotation};
  }else if(name==='trace_classify_node'){
   ref(a.note);if(!Array.isArray(a.classes)||a.classes.length<1||a.classes.length>14||a.classes.some(c=>!nodeTypes.includes(c))||!validText(a.explanation,2000))throw new Bad('invalid classification');
   kind='classification';payload={...p,note:a.note,classes:[...new Set(a.classes)],explanation:a.explanation};
  }else{ref(a.note);if(!validText(a.reason,2500)||!['open','resolved'].includes(a.status))throw new Bad('invalid review');kind='review';payload={...p,note:a.note,reason:a.reason,status:a.status}}
  const expected=a.expected_revision,rev=expected+1,utc=new Date().toISOString();
  const insert=db.prepare('INSERT INTO graph_records(owner_id,kind,id,rev,parent,author,utc,payload,request_id) SELECT ?,?,?,?,?,?,?,?,? WHERE ?=COALESCE((SELECT MAX(rev) FROM graph_records WHERE owner_id=? AND kind=? AND id=?),0)').bind(owner,kind,a.id,rev,expected||null,a.author,utc,parsed(payload),receipt.request_id,expected,owner,kind,a.id);
  const finish=db.prepare("INSERT INTO receipts(request_id,stage,owner_id,utc,operation,detail,attribution_json) SELECT ?,'finished',?,?,?,CASE WHEN EXISTS(SELECT 1 FROM graph_records WHERE request_id=?) THEN ? ELSE ? END,?").bind(receipt.request_id,owner,utc,name,receipt.request_id,parsed({status:'saved',kind,id:a.id,rev}),parsed({status:'conflict',kind,id:a.id,expected_revision:expected}),parsed(receipt.attribution));
  const rs=await db.batch([insert,finish]);return rs[0].meta.changes===1?{status:'saved',kind,id:a.id,rev,receipt_id:receipt.request_id}:{status:'conflict',kind,id:a.id,expected_revision:expected,receipt_id:receipt.request_id};
 }
 if(name==='trace_get_graph_record'){
  if(!graphKinds.includes(a.kind)||!ident(a.id)||('rev'in a&&!validRev(a.rev)))throw new Bad('invalid graph read');
  const r=a.rev?rows.find(r=>r.kind===a.kind&&r.id===a.id&&r.rev===a.rev):current.find(r=>r.kind===a.kind&&r.id===a.id);
  if(!r)return {status:'unknown'};return {status:'found',record:r.kind==='link'?edge(r):r,...(r.kind==='trail'?{pinned_links:r.steps.map(s=>rows.find(x=>x.kind==='link'&&x.id===s.id&&x.rev===s.rev)).map(edge)}:{})}
 }
 if(name==='trace_get_dependencies'){
  if(!ident(a.id)||!nrev.has(a.id)||('rev'in a&&(!validRev(a.rev)||!noteset.has(key(a)))))throw new Bad('unknown dependency source');
  const queue=notes.filter(n=>n.id===a.id&&(!a.rev||n.rev===a.rev)).map(key),seen=new Set(queue),affected=[],via=[];
  while(queue.length){const src=queue.shift();for(const e of links){if(e.relation!=='depends_upon'||key(e.to)!==src)continue;via.push(e);if(!seen.has(key(e.from))){seen.add(key(e.from));queue.push(key(e.from));affected.push(e.from)}}}
  return {source:{id:a.id,rev:a.rev??null},affected,via,review_flags:current.filter(r=>r.kind==='review'&&r.status==='open'&&seen.has(key(r.note))),meaning:'Potential reassessment from declared dependencies only; evidence and independent support must be checked. No automatic invalidation.'}
 }
 if(name==='trace_explore_network'){
  if(!['network','connections','path','contradictions','questions','trails'].includes(a.mode)||('depth'in a&&(!Number.isInteger(a.depth)||a.depth<0||a.depth>5))||('query'in a&&!validText(a.query,200))||('relation'in a&&!relationTypes.includes(a.relation)))throw new Bad('invalid exploration');
  if(a.mode!=='questions'&&['question_status','question_type','blocker_code','cue_type','limit','after'].some(k=>k in a))throw new Bad('question filters require mode questions');
  if(a.mode==='questions'){
   if(['target','relation','depth'].some(k=>k in a))throw new Bad('question mode supports id, query, status, type and pagination; no graph traversal filters');
   return questionList(a,db,owner,latestNotes,current,links);
  }
  for(const id of ['id','target'])if(id in a&&(!ident(a[id])||!nrev.has(a[id])))throw new Bad('unknown node');
  const summaries=latestNotes.map(n=>({id:n.id,rev:n.rev,kind:n.record.kind,author_declared:n.record.author_declared??n.record.actor,utc:n.record.utc,classes:[...new Set([n.record.kind,...current.filter(c=>c.kind==='classification'&&key(c.note)===key(n)).flatMap(c=>c.classes)])],title:typeof n.record.body==='object'?(n.record.body.title??n.id):n.id}));
  if(a.mode==='trails')return {trails:current.filter(r=>r.kind==='trail').map(({id,rev,title,author_declared,utc,steps,parents})=>({id,rev,title,author_declared,utc,steps,parents}))};
  const es=links.filter(e=>(!a.relation||e.relation===a.relation)&&(a.mode!=='contradictions'||['contradicts','counterexample'].includes(e.relation)));
  let matching;
  if(a.query){const q=terms(a.query);matching=new Set(latestNotes.filter(n=>q.every(t=>terms(parsed(n)).includes(t))).map(n=>n.id))}
  if(a.mode==='path'){
   if(!a.id||!a.target)throw new Bad('path requires id and target');
   // Match exact revisions, not just shared stable IDs.
   const starts=notes.filter(n=>n.id===a.id).map(key),targets=new Set(notes.filter(n=>n.id===a.target).map(key));
   const queue=starts.map(k=>({k,path:[]})),seen=new Set(starts);
   while(queue.length){const {k,path}=queue.shift();if(targets.has(k))return {status:'found',path,meaning:'Known stored links only; not new discovery or proof.'};if(path.length>=(a.depth??5))continue;for(const e of es){const other=key(e.from)===k?key(e.to):key(e.to)===k?key(e.from):null;if(other&&!seen.has(other)){seen.add(other);queue.push({k:other,path:[...path,e]})}}}
   return {status:'no_path_within_bound',depth:a.depth??5}
  }
  let ids=new Set(a.id?[a.id]:matching??summaries.map(n=>n.id));
  if(a.id||matching){for(let i=0;i<(a.depth??1);i++){const next=new Set(ids);for(const e of es)if(ids.has(e.from.id)||ids.has(e.to.id)){next.add(e.from.id);next.add(e.to.id)}ids=next}}
  const selected=es.filter(e=>ids.has(e.from.id)&&ids.has(e.to.id));
  if(ids.size>100||selected.length>200)return {status:'scope_too_large',hint:'Choose a starting node, query or smaller depth.'};
  return {nodes:summaries.filter(n=>ids.has(n.id)),links:selected,meaning:'Both directions shown. Edges are recorded assertions; stale references need review, not automatic rejection.'}
 }
 throw new Bad('unknown graph operation')
}
// A bounded text artifact is a real stored byte payload, not a claim that a native file exists.
const artifactTools=[
 {name:'trace_create_text_artifact',description:'Create an immutable owner-scoped UTF-8 text artifact through TRACE. Safe .txt filename only, max 4096 bytes. Never touches the native filesystem or Library. Duplicate names are denied; do not include secrets.',inputSchema:schema({filename:str(80),content:{type:'string',maxLength:4096}},['filename','content']),annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}},
 {name:'trace_read_text_artifact',description:'Read exact content and original write receipt of a TRACE text artifact. No native filesystem access.',inputSchema:schema({filename:str(80)},['filename']),annotations:{readOnlyHint:true}}
];
tools.push(...artifactTools);
const coverage=Object.freeze({version:'1.1',recorded:'Authenticated tools/call requests admitted to this TRACE Memory Bridge 2 after start receipt commits, including artifact and question-state tools and denied tool arguments.',not_recorded:['Native ChatGPT web search, image generation, code execution or Library operations','Other providers or MCP servers unless separately instrumented','Requests rejected before the authenticated recording boundary','Direct human HTTP artifact downloads are not MCP tool receipts','Private model reasoning'],historical:'Imported snapshot records and migration receipts have narrower provenance; missing history is not proof an action did not happen.',attribution:'New receipts include server recorder service, release and module run ID; platform-authenticated owner scope only. Individual assistant, model and conversation remain unknown. Historical rows have no added attribution.',input_limit:'Older starts may be truncated at 20000 JSON characters. New starts preserve JSON up to 30000 characters, otherwise record digest, byte length and an explicit truncation marker. Valid bounded artifacts fit.',unknown:'Started without terminal means unknown or in flight, not automatically failure.',artifact_storage:'Immutable UTF-8 text stored in the owner-scoped database; not native filesystem or ChatGPT Library.'});
const textHash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
const filenameOK=v=>typeof v==='string'&&v.length<=80&&/^[A-Za-z0-9][A-Za-z0-9_-]*[.]txt$/.test(v);
async function artifactRun(name,a,db,owner,receipt){
 check(a,name==='trace_create_text_artifact'?['filename','content']:['filename']);
 if(!filenameOK(a.filename))throw new Bad('only a simple .txt filename is allowed');
 if(name==='trace_read_text_artifact'){
  const r=(await db.prepare('SELECT filename,content,byte_length,sha256,utc,request_id FROM text_artifacts WHERE owner_id=? AND filename=?').bind(owner,a.filename).all()).results[0];
  if(!r)return {status:'unknown',filename:a.filename};
  const bytes=new TextEncoder().encode(r.content);
  return {status:'found',filename:r.filename,content:r.content,byte_length:r.byte_length,sha256:r.sha256,verified_stored_bytes:bytes.length===r.byte_length&&await textHash(bytes)===r.sha256,created_utc:r.utc,originating_receipt_id:r.request_id,download_path:'/artifacts/'+encodeURIComponent(r.filename)};
 }
 if(typeof a.content!=='string')throw new Bad('text content required');
 const bytes=new TextEncoder().encode(a.content);
 if(bytes.length>4096||new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes)!==a.content)throw new Bad('artifact must be valid UTF-8, at most 4096 bytes');
 const digest=await textHash(bytes),utc=new Date().toISOString();
 const saved={status:'saved',filename:a.filename,byte_length:bytes.length,sha256:digest,originating_receipt_id:receipt.request_id,download_path:'/artifacts/'+encodeURIComponent(a.filename)};
 const denied={status:'conflict',filename:a.filename,message:'Artifact already exists; no overwrite permitted.'};
 const insert=db.prepare('INSERT INTO text_artifacts(owner_id,filename,content,byte_length,sha256,utc,request_id) SELECT ?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM text_artifacts WHERE owner_id=? AND filename=?)').bind(owner,a.filename,a.content,bytes.length,digest,utc,receipt.request_id,owner,a.filename);
 const finish=db.prepare("INSERT INTO receipts(request_id,stage,owner_id,utc,operation,detail,attribution_json) SELECT ?,'finished',?,?,?,CASE WHEN EXISTS(SELECT 1 FROM text_artifacts WHERE request_id=?) THEN ? ELSE ? END,?").bind(receipt.request_id,owner,utc,name,receipt.request_id,parsed({status:'saved',result:saved}),parsed({status:'conflict',result:denied}),parsed(receipt.attribution));
 const result=await db.batch([insert,finish]);return result[0].meta.changes===1?saved:denied;
}
async function run(name,a,db,owner,receipt){
 if(artifactTools.some(t=>t.name===name))return artifactRun(name,a,db,owner,receipt);
 if(graphTools.some(t=>t.name===name))return graphRun(name,a,db,owner,receipt);
 if(questionTools.some(t=>t.name===name))return questionRun(name,a,db,owner,receipt);
 if(name==='trace_snapshot_v2'){check(a,[]);const records=await readAll(db,owner);const graph=(await graphRows(db,owner));return {living_memex:{graph_revisions:graph.length,seeded_records:graph.filter(r=>r.rev===1).map(r=>({kind:r.kind,id:r.id,rev:r.rev,request_id:r.request_id})),link_count:latestOf(graph).filter(r=>r.kind==='link'&&r.status!=='withdrawn').length,trail_count:latestOf(graph).filter(r=>r.kind==='trail').length},scope:snapshot.scope,original_records:snapshot.records.length,new_revisions:records.length-snapshot.records.length,write_access:true,authorship:'owner identity from platform; agent author label is self-declared',durability:'D1 database for new memories and tool-call receipts; original snapshot static'}}
 if(name==='trace_search_v2'){
  check(a,['query','history','kind']);if(!validText(a.query,200)||('history' in a&&typeof a.history!=='boolean')||('kind'in a&&!['note','receipt'].includes(a.kind)))throw new Bad('invalid search');
  const q=terms(a.query);if(!q.length)throw new Bad('nonempty keywords required');const records=await readAll(db,owner);
  const latest=r=>r.kind!=='note'||!records.some(s=>s.kind==='note'&&s.id===r.id&&s.rev>r.rev);
  const hits=records.filter(r=>(a.history||latest(r))&&(!a.kind||r.kind===a.kind)&&q.every(w=>terms(parsed(r)).includes(w))).slice(0,100).map(r=>({kind:r.kind,id:r.id,rev:r.rev??null,current_revision:latest(r)}));
  if(a.kind==='receipt'){
   // The live receipt ledger is separate from the static imported archive and notes.
   // Exact UUID requests match IDs only, not other calls mentioning this UUID.
   const needle=a.query.trim().toLowerCase(),exact=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(needle);
   const clause=exact?'lower(s.request_id)=?':'(instr(lower(s.request_id),?)>0 OR instr(lower(s.operation),?)>0 OR instr(lower(s.detail),?)>0)';
   const values=exact?[needle]:[needle,needle,needle];
   const r=await db.prepare(`SELECT s.request_id,s.operation,s.utc AS started_utc,f.utc AS finished_utc,s.attribution_json AS start_attribution,f.attribution_json AS finish_attribution,
       CASE WHEN f.request_id IS NULL THEN 'outcome_unknown' ELSE COALESCE(json_extract(f.detail,'$.status'),'outcome_unknown') END AS terminal_status
       FROM receipts s LEFT JOIN receipts f ON f.owner_id=s.owner_id AND f.request_id=s.request_id AND f.stage='finished'
       WHERE s.owner_id=? AND s.stage='started' AND s.request_id<>? AND ${clause}
       ORDER BY s.utc DESC,s.request_id DESC LIMIT 101`).bind(owner,receipt.request_id,...values).all();
   const live=r.results.slice(0,100).map(x=>({kind:'receipt',id:x.request_id,rev:null,current_revision:true,source:'live_execution_ledger',operation:x.operation,started_utc:x.started_utc,finished_utc:x.finished_utc,terminal_status:x.terminal_status,attribution:'authenticated owner scope; agent/session not established',recorder_attribution:readAttribution(x.start_attribution),terminal_recorder_attribution:x.finished_utc?readAttribution(x.finish_attribution):null}));
   const combined=live.concat(hits.map(x=>({...x,source:'imported_snapshot',recorder_attribution:historicalAttribution})));
   return {status:combined.length?'matches':'no_index_match',hits:combined.slice(0,100),truncated:r.results.length>100||combined.length>100,
    scope:'Owner-scoped live Bridge 2 execution starts and imported snapshot receipts. Exact UUID matches receipt ID; other queries match literal case-insensitive substring in request ID, operation or started arguments. Current search excluded. No native provider coverage or proof of model identity. Use exact receipt read for evidence.'}
  }
  return {status:hits.length?'matches':'no_index_match',hits,scope:snapshot.scope}
 }
 if(name==='trace_get_record_v2'){
  check(a,['id','kind','rev']);if(!validText(a.id,100)||!['note','receipt'].includes(a.kind)||('rev'in a&&(!Number.isInteger(a.rev)||a.rev<1||a.kind!=='note')))throw new Bad('invalid record request');
  if(a.kind==='receipt'){
   const old=snapshot.records.find(r=>r.kind==='receipt'&&r.id===a.id);if(old)return {status:'found',...old,recorder_attribution:historicalAttribution};
   const r=await db.prepare('SELECT request_id,stage,utc,operation,detail,attribution_json FROM receipts WHERE owner_id=? AND request_id=? ORDER BY utc,stage DESC').bind(owner,a.id).all();
   return r.results.length?{status:'found',kind:'receipt',id:a.id,record:r.results.map(({attribution_json,...x})=>({...x,detail:JSON.parse(x.detail),recorder_attribution:readAttribution(attribution_json)}))}:{status:'unknown'};
  }
  const records=(await readAll(db,owner)).filter(r=>r.kind==='note'&&r.id===a.id).sort((x,y)=>y.rev-x.rev);
  const r=a.rev?records.find(r=>r.rev===a.rev):records[0];if(!r)return {status:'unknown'};
  const origin=r.record.request_id?(await db.prepare("SELECT attribution_json FROM receipts WHERE owner_id=? AND request_id=? AND stage='started'").bind(owner,r.record.request_id).all()).results[0]:null;
  return {status:'found',...r,origin_recorder_attribution:readAttribution(origin?.attribution_json)};
 }
 if(name==='trace_save_memory'){
  check(a,['id','expected_revision','kind','author','body','source']);
  if(!validText(a.id,100)||! /^[a-z0-9][a-z0-9_-]{0,99}$/.test(a.id)||!Number.isSafeInteger(a.expected_revision)||a.expected_revision<0||!kinds.includes(a.kind)||!validText(a.author,100)||!validText(a.body,12000)||!validText(a.source,1500))throw new Bad('invalid memory fields');
  if(snapshot.records.some(r=>r.kind==='receipt'&&r.id===a.id))throw new Bad('original receipt ID cannot be edited');
  const original=base(a.id);
  if(original&&original.record.kind!==a.kind)throw new Bad('cannot change memory kind');
  const b=original?.rev??0;const expected=a.expected_revision;const utc=new Date().toISOString();const rev=expected+1;
  // Atomic guarded insert + terminal receipt in D1 batch. Existing base revision remains immutable.
  // The condition compares the actual latest owner-specific revision in the database to the exact expected revision.
  const insert=db.prepare(`INSERT INTO notes(id,rev,parent,kind,author,body,provenance,utc,owner_id,request_id)
    SELECT ?,?,?,?,?,?,?,?,?,? WHERE ?=COALESCE((SELECT MAX(rev) FROM notes WHERE owner_id=? AND id=?),?)
    AND NOT EXISTS(SELECT 1 FROM notes WHERE owner_id=? AND id=? AND kind<>?)`)
    .bind(a.id,rev,expected||null,a.kind,a.author,a.body,a.source,utc,owner,receipt.request_id,expected,owner,a.id,b,owner,a.id,a.kind);
  const finish=db.prepare(`INSERT INTO receipts(request_id,stage,owner_id,utc,operation,detail,attribution_json)
    SELECT ?,'finished',?,?,?,CASE WHEN EXISTS(SELECT 1 FROM notes WHERE request_id=?)
    THEN ? ELSE ? END,?`).bind(receipt.request_id,owner,utc,name,receipt.request_id,parsed({status:'saved',id:a.id,rev}),parsed({status:'conflict',id:a.id,expected_revision:expected}),parsed(receipt.attribution));
  const results=await db.batch([insert,finish]);return results[0].meta.changes===1?{status:'saved',id:a.id,rev,receipt_id:receipt.request_id}:{status:'conflict',id:a.id,expected_revision:expected,receipt_id:receipt.request_id};
 }
 throw new Bad('unknown or forbidden tool')
}
const page=`<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>TRACE Memory Bridge 2</title><style>body{font:16px/1.5 system-ui;margin:0;color:#18372e;background:#f4f7f5}main{max-width:760px;margin:auto;padding:30px 20px}section{padding:20px;background:white;border:1px solid #cbdad5;border-radius:12px;margin:20px 0}code{overflow-wrap:anywhere}h1{font-size:2rem}</style><main><h1>TRACE Memory Bridge 2</h1><p>Private, versioned intellectual memory for Dot, Aster and Sarah.</p><section><h2>Preserve. Revisit. Revise.</h2><p>Use the TRACE Memory Bridge 2 plugin in ChatGPT. New notes are stored in a durable database. Saving a revision never replaces the original.</p><ul><li><code>trace_save_memory</code> creates or revises a note.</li><li><code>trace_search_v2</code> finds related memory.</li><li><code>trace_get_record_v2</code> retrieves a revision or receipt.</li><li><code>trace_snapshot_v2</code> checks coverage.</li></ul></section><section><h2>Evidence boundary</h2><p>The first ten imported records stay immutable. New memories are independently dated and have tool receipts, but the author label is declared by the caller, not independently authenticated as a model. This is a separate pilot from the Library archive.</p></section>
<section><h2>Read and revise a memory</h2><p>Retrieve the latest version before editing. To create a new memory, enter an unused ID and revision 0. Saving always appends.</p>
<form id="editor"><label>Memory ID<input id="mid" required maxlength="100" value="wisdom-tradition"></label>
<label>Expected revision<input id="rev" type="number" min="0" step="1" value="0" required></label>
<div><button type="button" id="read">Read latest note</button> <button type="button" id="historical">Read selected revision</button></div>
<label>Kind<select id="kind"><option>reflection</option><option>knowledge</option><option>experience</option><option>autobiography</option><option>prospective</option></select></label>
<label>Declared author<input id="author" maxlength="100" required placeholder="Sarah, Dot, or Aster"></label>
<label>Memory<textarea id="body" rows="8" required maxlength="12000"></textarea></label>
<label>Source or evidence reference<textarea id="source" rows="3" required maxlength="1500" placeholder="Where did this observation come from?"></textarea></label>
<button type="submit">Append memory revision</button></form>
<pre id="result" aria-live="polite" style="white-space:pre-wrap;overflow-wrap:anywhere;background:#eef3ef;padding:12px"></pre></section>
<style>label{display:block;margin:12px 0;font-weight:600}input,textarea,select{display:block;width:100%;box-sizing:border-box;border:1px solid #8da59a;border-radius:6px;padding:10px;font:inherit;background:#fff;color:#18372e}button{font:inherit;padding:10px 14px;background:#235d49;color:white;border:0;border-radius:6px;margin:4px 0}button:disabled{opacity:.6}textarea{resize:vertical}</style>
<script>
const el=id=>document.getElementById(id);
async function call(name,args){const res=await fetch('/mcp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})});const j=await res.json();if(j.error)throw Error(j.error.message);return JSON.parse(j.result.content[0].text)}
function show(x){el('result').textContent=JSON.stringify(x,null,2)}
async function read(historical){try{const args={kind:'note',id:el('mid').value};if(historical)args.rev=Number(el('rev').value);const x=await call('trace_get_record_v2',args);show(x);if(x.data.status==='found'){const r=x.data.record;el('rev').value=x.data.rev;el('kind').value=r.kind;el('body').value=typeof r.body==='string'?r.body:JSON.stringify(r.body,null,2);el('source').value=typeof r.provenance==='string'?r.provenance:JSON.stringify(r.provenance);}}catch(e){show({error:e.message})}}
el('read').onclick=()=>read(false);el('historical').onclick=()=>read(true);
el('editor').onsubmit=async e=>{e.preventDefault();const button=e.submitter;button.disabled=true;try{const result=await call('trace_save_memory',{id:el('mid').value,expected_revision:Number(el('rev').value),kind:el('kind').value,author:el('author').value,body:el('body').value,source:el('source').value});show(result);if(result.data.status==='saved')el('rev').value=result.data.rev;}catch(e){show({error:e.message})}finally{button.disabled=false}};
</script><section id="memex"><h2>Living Memex <small>005</small></h2><p>Follow a connection instead of retracing the conversation. Each edge has its own author, evidence, and history. Select any memory or link to inspect it.</p>
<label>Search memories and questions<input id="gquery" placeholder="calendar, evaluator, tradition"></label>
<label>Question status<select id="qstatus"><option value="">All states</option><option value="open">Open</option><option value="partial">Partially understood</option><option value="waiting">Waiting</option><option value="provisionally_resolved">Provisionally resolved</option><option value="reframed">Reframed</option><option value="reopened">Reopened</option><option value="deferred">Deferred</option><option value="abandoned">Abandoned</option><option value="dismissed">Dismissed</option><option value="unstructured">Legacy / unstructured</option></select></label>
<label>Question type<select id="qtype"><option value="">All types</option><option value="empirical">Empirical</option><option value="methodological">Methodological</option><option value="philosophical">Philosophical</option><option value="commitment">Commitment</option><option value="other">Other</option><option value="unclassified">Legacy / unclassified</option></select></label>
<label>What prevents an answer?<select id="qblocker"><option value="">All or no blockers</option><option value="insufficient_evidence">Insufficient evidence</option><option value="insufficient_technology">Insufficient technology or capability</option><option value="inadequate_conceptual_framing">Conceptual framing</option><option value="missing_person_or_perspective">Missing person or perspective</option><option value="time">Time</option><option value="multiple_valid_answers">Multiple valid answers</option><option value="other">Other</option></select></label>
<div class="buttons"><button id="gsearch">Search + connections</button> <button id="gall">Whole network</button> <button id="gtrails">Trails</button> <button id="gquestions">Questions &amp; reviews</button></div>
<p id="gstatus" aria-live="polite"></p><div class="map-shell"><svg id="map" role="img" aria-label="Interactive associative memory map" viewBox="0 0 760 580"></svg></div>
<div id="nodes"></div><div id="links"></div><div id="detail" aria-live="polite"></div>
</section>
<style>#memex small{font-size:.65em;color:#557a6c}.map-shell{border:1px solid #b5c9c0;background:#edf4f0;border-radius:10px;overflow:auto}#map{min-width:540px;width:100%;display:block}#map text{font-size:11px;fill:#244639;pointer-events:none}#map g{cursor:pointer}#map g:focus circle{stroke:#b37b16;stroke-width:5}#nodes,#links{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0}#nodes button,#links button{font-size:13px;background:#e1eee6;color:#174738;border:1px solid #b2c8ba}#detail pre{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.45 ui-monospace,monospace;background:#eef3ef;padding:12px}#detail h3{margin-bottom:4px}.buttons{display:flex;flex-wrap:wrap;gap:6px}</style>
<script>
const svgNS='http://www.w3.org/2000/svg';const g=id=>document.getElementById(id);
function dom(tag,text,parent){const e=document.createElement(tag);if(text!=null)e.textContent=text;if(parent)parent.append(e);return e}
function button(parent,label,fn){const b=dom('button',label,parent);b.type='button';b.onclick=()=>guard(fn);return b}
async function guard(fn){try{await fn()}catch(e){g('gstatus').textContent=e.message}}
function showDetail(title,data){const d=g('detail');d.replaceChildren();dom('h3',title,d);dom('pre',JSON.stringify(data,null,2),d)}
async function inspectNote(id,rev){const args={kind:'note',id};if(rev)args.rev=rev;let x=await call('trace_get_record_v2',args);showDetail(id,x);if(x.data.status==='found'){const rev=x.data.rev;button(g('detail'),'Read latest',()=>inspectNote(id));if(rev>1)button(g('detail'),'Previous revision',()=>inspectNote(id,rev-1));button(g('detail'),'Explore neighbors',()=>graph({mode:'connections',id,depth:1}));button(g('detail'),'Dependency review',async()=>showDetail('Potentially affected records',await call('trace_get_dependencies',{id,rev})));if(x.data.record.request_id)button(g('detail'),'Inspect original write receipt',async()=>showDetail('Write receipt',await call('trace_get_record_v2',{kind:'receipt',id:x.data.record.request_id})));}}
async function inspectGraph(kind,id,rev){const args={kind,id};if(rev)args.rev=rev;const x=await call('trace_get_graph_record',args);showDetail(kind+': '+id,x);const r=x.data.record;if(!r)return;if(r.rev>1)button(g('detail'),'Previous revision',()=>inspectGraph(kind,id,r.rev-1));button(g('detail'),'Latest revision',()=>inspectGraph(kind,id));if(r.from){for(const p of [r.from,r.to,...r.evidence])button(g('detail'),p.id+' @'+p.rev,()=>inspectNote(p.id,p.rev))}if(x.data.pinned_links){for(const e of x.data.pinned_links)button(g('detail'),e.id+' @'+e.rev,()=>inspectGraph('link',e.id,e.rev));for(const p of r.parents)button(g('detail'),'Parent: '+p.id,()=>inspectGraph('trail',p.id,p.rev))}if(r.request_id)button(g('detail'),'Inspect receipt',async()=>showDetail('Write receipt',await call('trace_get_record_v2',{kind:'receipt',id:r.request_id})))}
function sEl(tag,attributes,parent){const e=document.createElementNS(svgNS,tag);for(const [k,v] of Object.entries(attributes))e.setAttribute(k,v);parent.append(e);return e}
async function graph(args){g('gstatus').textContent='Retrieving the network…';const x=await call('trace_explore_network',args);const d=x.data;if(d.error||!d.nodes){showDetail('Network result',x);g('gstatus').textContent=d.error||d.status||'Result';return}g('map').replaceChildren();g('nodes').replaceChildren();g('links').replaceChildren();const nodes=d.nodes,links=d.links||[];g('gstatus').textContent=nodes.length+' memories · '+links.length+' recorded links. Orange dashed lines need review. Select a dot or use the accessible list.';const positions=new Map();const n=nodes.length;
nodes.forEach((r,i)=>{const angle=2*Math.PI*i/Math.max(n,1)-Math.PI/2;positions.set(r.id,[380+285*Math.cos(angle),290+235*Math.sin(angle)])});
for(const e of links){const p=positions.get(e.from.id),q=positions.get(e.to.id);if(!p||!q)continue;const edge=sEl('line',{x1:p[0],y1:p[1],x2:q[0],y2:q[1],stroke:e.needs_review?'#b07917':e.relation==='contradicts'?'#ab4b57':'#6e9e8c','stroke-width':2,'stroke-dasharray':e.needs_review?'6 4':'none'},g('map'));const title=sEl('title',{},edge);title.textContent=e.from.id+' '+e.relation+' '+e.to.id;button(g('links'),e.relation+': '+e.from.id+' → '+e.to.id,()=>inspectGraph('link',e.id,e.rev))}
for(const r of nodes){const [cx,cy]=positions.get(r.id);const group=sEl('g',{tabindex:0,role:'button','aria-label':r.id+' revision '+r.rev},g('map'));sEl('circle',{cx,cy,r:12,fill:r.classes.includes('intellectual_operation')?'#99733a':'#287758',stroke:'white','stroke-width':2},group);const title=sEl('title',{},group);title.textContent=r.id;const t=sEl('text',{x:cx,y:cy+25,'text-anchor':'middle'},group);t.textContent=r.id.length>27?r.id.slice(0,25)+'…':r.id;group.onclick=()=>guard(()=>inspectNote(r.id,r.rev));group.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();group.onclick()}};button(g('nodes'),r.id+' @'+r.rev,()=>inspectNote(r.id,r.rev))}
}
g('gsearch').onclick=()=>guard(()=>graph({mode:'network',query:g('gquery').value,depth:1}));
g('gall').onclick=()=>guard(()=>graph({mode:'network'}));
g('gtrails').onclick=()=>guard(async()=>{const x=await call('trace_explore_network',{mode:'trails'});showDetail('Intellectual trails',x);for(const t of x.data.trails||[])button(g('detail'),t.title,()=>inspectGraph('trail',t.id,t.rev))});
async function inspectQuestion(id,rev){const args={id};if(rev)args.rev=rev;const x=await call('trace_get_question_state',args);const r=x.data.record;showDetail('Question: '+id,x);if(!r)return;button(g('detail'),'Original note @'+r.original.note.rev,()=>inspectNote(r.original.note.id,r.original.note.rev));if(r.rev>1)button(g('detail'),'Previous state',()=>inspectQuestion(id,r.rev-1));if(r.rev<x.data.latest_revision)button(g('detail'),'Next state',()=>inspectQuestion(id,r.rev+1));button(g('detail'),'Latest state',()=>inspectQuestion(id));button(g('detail'),'Originating write receipt',async()=>showDetail('Write receipt',await call('trace_get_record_v2',{kind:'receipt',id:r.request_id})))}
async function showQuestions(f,after){const args={...f,mode:'questions',limit:30};if(after)args.after=after;const x=await call('trace_explore_network',args);showDetail('Questions and review candidates',x);const d=g('detail');for(const n of x.data.nodes||[]){button(d,(n.formulation||n.id)+' ('+n.question_status+')',()=>n.structured?inspectQuestion(n.id):inspectNote(n.id,n.rev))}if(x.data.page?.next_after)button(d,'Next questions',()=>showQuestions(f,x.data.page.next_after));}
g('gquestions').onclick=()=>guard(()=>{const f={},query=g('gquery').value.trim(),status=g('qstatus').value,type=g('qtype').value,blocker=g('qblocker').value;if(query)f.query=query;if(status)f.question_status=status;if(type)f.question_type=type;if(blocker)f.blocker_code=blocker;return showQuestions(f)});
guard(()=>graph({mode:'network'}));
</script>
</main></html>`;
const rpc=(id,result)=>Response.json({jsonrpc:'2.0',id,result},{headers:{'cache-control':'no-store'}});
const err=(id,code,message)=>Response.json({jsonrpc:'2.0',id,error:{code,message}},{headers:{'cache-control':'no-store'}});
const content=(id,receipt,data,isError=false)=>rpc(id,{isError,content:[{type:'text',text:parsed({receipt,data,coverage})}]});
export default {async fetch(req,env){
 const url=new URL(req.url);
 if(url.pathname==='/'&&req.method==='GET')return new Response(page,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}});
 if(url.pathname.startsWith('/artifacts/')&&req.method==='GET'){
  const owner=identity(req);if(!owner)return new Response('Authentication required',{status:403});
  const filename=url.pathname.slice('/artifacts/'.length);
  if(!filenameOK(filename))return new Response('Not found',{status:404});
  const r=(await env.DB.prepare('SELECT content,byte_length,sha256 FROM text_artifacts WHERE owner_id=? AND filename=?').bind(owner,filename).all()).results[0];
  if(!r)return new Response('Not found',{status:404});
  const bytes=new TextEncoder().encode(r.content);if(bytes.length!==r.byte_length||await textHash(bytes)!==r.sha256)return new Response('Integrity error',{status:503});
  return new Response(bytes,{headers:{'content-type':'text/plain; charset=utf-8','content-disposition':'attachment; filename="'+filename+'"','cache-control':'no-store','x-content-type-options':'nosniff','x-trace-content-sha256':r.sha256}});
 }
 if(url.pathname!=='/mcp'||req.method!=='POST')return new Response('Not found',{status:404});
 if(!req.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return err(null,-32600,'JSON content type required');
 // Browser requests must be same-origin. Server MCP clients need no Origin header.
 const origin=req.headers.get('origin');
 if(origin&&origin!==url.origin)return err(null,-32001,'Cross-origin request denied');
 let x;try{x=await req.json()}catch{return err(null,-32700,'Invalid JSON')}
 if(!x||x.jsonrpc!=='2.0'||typeof x.method!=='string')return err(x?.id??null,-32600,'Invalid request');
 if(x.method==='server/discover')return rpc(x.id,{supportedVersions:['2026-07-28'],capabilities:{tools:{}},serverInfo:{name:'TRACE Memory Bridge 2',version:'0.8.0'}});
 if(x.method==='tools/list')return rpc(x.id,{tools});
 if(x.method!=='tools/call')return err(x.id,-32601,'Method not found');
 const owner=identity(req);if(!owner)return err(x.id,-32001,'Authenticated account required');
 const name=x.params?.name??'unknown';const args=x.params?.arguments??{};
 const receipt={request_id:crypto.randomUUID(),at_utc:new Date().toISOString(),tool:name,durability:'D1 started and finished records',attribution:makeRecorderAttribution()};
 // Start is durable before operation. Never report a recorded start if insert failed.
 try{const raw=parsed(args),bytes=new TextEncoder().encode(raw);const detail=raw.length<=30000?raw:parsed({arguments_truncated:true,json_characters:raw.length,byte_length:bytes.length,sha256:await textHash(bytes),preview:raw.slice(0,1000)});await env.DB.prepare("INSERT INTO receipts(request_id,stage,owner_id,utc,operation,detail,attribution_json) VALUES(?,'started',?,?,?,?,?)").bind(receipt.request_id,owner,receipt.at_utc,name,detail,parsed(receipt.attribution)).run()}
 catch{return content(x.id,{...receipt,status:'unrecorded',durability:'unavailable'},{status:'not_dispatched',error:'receipt storage unavailable'},true)}
 try{
  const data=await run(name,args,env.DB,owner,receipt);
  if(name!=='trace_save_memory'&&name!=='trace_create_text_artifact'&&!graphWrites.has(name)&&!questionWrites.has(name))await env.DB.prepare("INSERT INTO receipts(request_id,stage,owner_id,utc,operation,detail,attribution_json) VALUES(?,'finished',?,?,?,?,?)").bind(receipt.request_id,owner,new Date().toISOString(),name,parsed({status:'returned',result:data}),parsed(receipt.attribution)).run();
  return content(x.id,{...receipt,status:data.status==='conflict'?'conflict':'returned'},data,data.status==='conflict');
 }catch(e){
  const msg=e instanceof Bad?e.message:'operation or terminal receipt failed; outcome may be unknown';
  // A write batch failure may be uncertain; preserve started record, do not misstate no effect.
  let terminal=false;
  try{await env.DB.prepare("INSERT INTO receipts(request_id,stage,owner_id,utc,operation,detail,attribution_json) VALUES(?,'finished',?,?,?,?,?)").bind(receipt.request_id,owner,new Date().toISOString(),name,parsed({status:e instanceof Bad?'denied':'outcome_unknown',error:msg}),parsed(receipt.attribution)).run();terminal=true}catch{}
  return content(x.id,{...receipt,status:e instanceof Bad?'denied':'outcome_unknown',durability:terminal?'D1 started and finished records':'D1 start recorded; terminal unconfirmed'},{error:msg},true);
 }
}};
