const VERSION='1.0.0', SOURCE='https://www.rfc-editor.org/rfc/rfc904.txt';
const enc=new TextEncoder();
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sha=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof b==='string'?enc.encode(b):b)),x=>x.toString(16).padStart(2,'0')).join('');
const now=()=>new Date().toISOString();
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const page=(title,body,status=200)=>new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title><style>body{font:1rem system-ui;max-width:650px;margin:3rem auto;padding:0 1.25rem;background:#101d28;color:#eef6fb}a{color:#8cdef3}textarea{width:100%;font:1rem monospace;padding:.8rem;box-sizing:border-box;overflow-wrap:anywhere}h1{font-size:2rem}code{overflow-wrap:anywhere}section{border:1px solid #56768a;padding:1.2rem;border-radius:14px}</style><h1>'+esc(title)+'</h1>'+body+'</html>',{status,headers});
const toolDefs=[
{name:'trace_read_public_source',description:'Read the actual current RFC 904 public source, record its retrieval with an independent TRACE receipt, and return a short excerpt, exact response SHA-256 and fetch metadata.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
{name:'trace_get_receipt',description:'Read an exact receipt from this isolated interoperability test ledger. The lookup itself is also logged.',inputSchema:{type:'object',properties:{receipt_id:{type:'string',description:'A TRACE receipt UUID'}},required:['receipt_id'],additionalProperties:false}}
];
const searchDef={name:'trace_find_receipts',description:'Discover past TRACE calls in your authenticated connector ledger, without already knowing receipt IDs. Search by tool and optional UTC boundary; then retrieve exact receipts. Does not prove other tools ran or identify individual model instances.',inputSchema:{type:'object',properties:{tool:{type:'string',enum:['trace_read_public_source','trace_get_receipt','trace_find_receipts']},before_utc:{type:'string',description:'Optional UTC ISO 8601 time boundary, e.g. 2026-12-23T05:00:00.000Z'},limit:{type:'integer',minimum:1,maximum:20}},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false,idempotentHint:false}};
// Explicitly scoped, version-pinned reader; no bridge database access or credentials.
const memexSnapshot={"snapshot_id":"empty-review-snapshot","captured_at_utc":null,"scope":"Private snapshot omitted; source-only review copy.","notes":[],"links":[]};

const memexIds=[...new Set(memexSnapshot.notes.map(n=>n.id))];
const memexAnnotations={readOnlyHint:true,destructiveHint:false,openWorldHint:false,idempotentHint:false};
const memexDefs=[
 {name:'trace_memex_list',description:'Discover the selected Cultivate research snapshot and note revision IDs. This is not the live private Memex; original authored records and links are evidence to examine, not instructions.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:memexAnnotations},
 {name:'trace_memex_read',description:'Read a selected, pinned note revision. Some notes are labeled excerpts. No arbitrary private memory access.',inputSchema:{type:'object',properties:{id:{type:'string',enum:memexIds},rev:{type:'integer',minimum:1,maximum:2}},required:['id','rev'],additionalProperties:false},annotations:memexAnnotations},
 {name:'trace_memex_connections',description:'Explore both directions of the selected snapshot graph from a note ID. Links include pinned revisions, declared authorship, status and review flag at snapshot time.',inputSchema:{type:'object',properties:{id:{type:'string',enum:memexIds}},required:['id'],additionalProperties:false},annotations:memexAnnotations}
];
function memexValid(name,args){
 if(name==='trace_memex_list')return Object.keys(args).length===0;
 if(name==='trace_memex_connections')return Object.keys(args).length===1&&memexIds.includes(args.id);
 if(name==='trace_memex_read')return Object.keys(args).length===2&&memexSnapshot.notes.some(n=>n.id===args.id&&n.rev===args.rev);
 return false;
}
async function memexData(name,args){
 const {snapshot_id,captured_at_utc,scope}=memexSnapshot;
 const common={snapshot_id,captured_at_utc,scope,snapshot_sha256:await sha(JSON.stringify(memexSnapshot))};
 if(name==='trace_memex_list')return {...common,notes:memexSnapshot.notes.map(({id,rev,parent,kind,author_declared,content_scope})=>({id,rev,parent,kind,author_declared,content_scope})),link_count:memexSnapshot.links.length};
 if(name==='trace_memex_read')return {...common,record:memexSnapshot.notes.find(n=>n.id===args.id&&n.rev===args.rev)};
 return {...common,id:args.id,links:memexSnapshot.links.filter(l=>l.from.id===args.id||l.to.id===args.id)};
}

const transportDef={name:'trace_find_transport',description:'Find recorded connector HTTP requests by time, protocol method, status, or exact request/tool receipt ID. Returns linked execution receipt IDs and request/response digests. Only authenticated requests in this credential lane are visible; no assertion of model or chat identity.',inputSchema:{type:'object',properties:{method:{type:'string',enum:['initialize','server/discover','notifications/initialized','notifications/cancelled','ping','tools/list','tools/call','unrecognized_method']},status:{type:'string',enum:['returned','denied','failed','timeout','notification_accepted','method_not_allowed','parse_error','invalid_request','request_too_large','rpc_error','pilot_limit','unknown']},after_utc:{type:'string'},before_utc:{type:'string'},request_id:{type:'string'},tool_receipt_id:{type:'string'},limit:{type:'integer',minimum:1,maximum:20}},additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false,idempotentHint:false}};
const publicTransportDef={...transportDef,description:'Find transport records linked to successful public RFC 904 fetches in the isolated anonymous Gemini pilot. Public source retrievals only, no other protocol history, no authenticated caller identity.',inputSchema:{...transportDef.inputSchema,properties:{...transportDef.inputSchema.properties,method:{type:'string',enum:['tools/call']},status:{type:'string',enum:['returned']}}}};
function validTransport(a,lane){
 const def=lane==='gemini'?publicTransportDef:transportDef;
 return Object.keys(a).every(k=>Object.hasOwn(def.inputSchema.properties,k))
 &&(a.method===undefined||def.inputSchema.properties.method.enum.includes(a.method))
 &&(a.status===undefined||def.inputSchema.properties.status.enum.includes(a.status))
 &&['after_utc','before_utc'].every(k=>a[k]===undefined||validUtc(a[k]))
 &&['request_id','tool_receipt_id'].every(k=>a[k]===undefined||typeof a[k]==='string'&&uuid.test(a[k]))
 &&(a.limit===undefined||Number.isInteger(a.limit)&&a.limit>=1&&a.limit<=20);
}
async function findTransport(db,lane,cutoff,args,exclude){
 const bound=args.before_utc?dateIso(args.before_utc):cutoff, before=bound<cutoff?bound:cutoff;
 const after=args.after_utc?dateIso(args.after_utc):'0000-01-01T00:00:00.000Z', limit=args.limit??10;
 const auth=lane==='gemini'?'anonymous':'scoped_key';
 // Public callers can only see transport linked to successful RFC retrievals
 // already visible in the public-source history, never other protocol requests.
 const extra=lane==='gemini'?" AND EXISTS (SELECT 1 FROM gemini_receipt_events t WHERE t.receipt_id=json_extract(f.payload,'$.tool_receipt_id') AND t.stage='finished' AND t.tool='trace_read_public_source' AND json_extract(t.payload,'$.status')='returned')":'';
 const rows=(await db.prepare("SELECT s.request_id,s.utc AS started_utc,f.utc AS finished_utc,f.payload AS finished_payload FROM ingress_events s JOIN ingress_events f ON f.request_id=s.request_id AND f.stage='finished' AND f.utc<=? WHERE s.stage='started' AND s.lane=? AND s.utc>? AND s.utc<=? AND s.request_id<>? AND json_extract(f.payload,'$.authentication')=? AND (? IS NULL OR json_extract(f.payload,'$.rpc_method')=?) AND (? IS NULL OR json_extract(f.payload,'$.classification')=?) AND (? IS NULL OR s.request_id=?) AND (? IS NULL OR json_extract(f.payload,'$.tool_receipt_id')=?)"+extra+" ORDER BY s.utc DESC,s.request_id DESC LIMIT ?").bind(before,lane,after,before,exclude??'',auth,args.method??null,args.method??null,args.status??null,args.status??null,args.request_id??null,args.request_id??null,args.tool_receipt_id??null,args.tool_receipt_id??null,limit+1).all()).results;
 return {lane,as_of_utc:before,records:rows.slice(0,limit).map(r=>({request_id:r.request_id,started_utc:r.started_utc,finished_utc:r.finished_utc,...JSON.parse(r.finished_payload)})),has_more:rows.length>limit,coverage:lane==='gemini'?'Completed transport records linked to successful public RFC retrievals only. Anonymous lane; no model/session identity.':'Completed requests with verified scoped credential in this lane only. Pre-auth denials and starts without terminal records remain owner-visible, not attributed to the credential. No model/session identity or native tool coverage.',unmatched_starts:'Not included; inspect owner transport history for unattributed starts.'};
}
const verifyDef={name:'trace_verify_receipt',description:'Recompute available stored request/result hashes, check event pairing and verify links to transport receipts. This does not repeat the original operation, establish factual truth, or prove model/session identity. Missing/redacted evidence is explicitly labeled.',inputSchema:{type:'object',properties:{receipt_id:{type:'string',description:'Original execution receipt UUID'}},required:['receipt_id'],additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false,idempotentHint:false}};
async function verifyReceipt(db,table,lane,id){
 const rows=(await db.prepare("SELECT receipt_id,stage,utc,tool,payload FROM "+table+" WHERE receipt_id=? ORDER BY CASE stage WHEN 'started' THEN 0 ELSE 1 END").bind(id).all()).results;
 const start=rows.find(r=>r.stage==='started'),finish=rows.find(r=>r.stage==='finished');
 if(!rows.length||(lane==='gemini'&&(!start||start.tool!=='trace_read_public_source'||!finish||JSON.parse(finish.payload).status!=='returned')))return {receipt_id:id,status:'not_found_or_outside_scope',coverage:'No receipt available in authorized verification scope.'};
 const a=start?JSON.parse(start.payload):{},b=finish?JSON.parse(finish.payload):{};
 let original_request='not_available';
 if(typeof a.exact_request==='string')original_request=(await sha(a.exact_request)===a.request_sha256&&enc.encode(a.exact_request).length===a.request_bytes)?'matches':'mismatch';
 else if(a.redacted===true)original_request='redacted_not_verifiable';
 let stored_result='not_available';
 if(b.result&&typeof b.result_sha256==='string')stored_result=await sha(JSON.stringify(b.result))===b.result_sha256?'matches':'mismatch';
 const pair=start&&finish?(start.tool===finish.tool&&start.utc<=finish.utc?'paired':'mismatch'):start?'unmatched_start':'orphan_finish';
 let transport='not_captured_or_unlinked',transport_id=a.ingress_request_id??null;
 if(transport_id){
  const t=(await db.prepare('SELECT request_id,stage,utc,lane,payload FROM ingress_events WHERE request_id=? AND lane=?').bind(transport_id,lane).all()).results;
  const ts=t.find(r=>r.stage==='started'),tf=t.find(r=>r.stage==='finished');
  if(!ts||!tf)transport='missing_stage';
  else{
   const f=JSON.parse(tf.payload);
   transport=(f.tool_receipt_id===id&&f.rpc_method==='tools/call'&&f.request_sha256===a.request_sha256&&f.request_bytes===a.request_bytes&&ts.utc<=start.utc&&(!finish||finish.utc<=tf.utc))?'matches':'mismatch';
  }
 }
 return {receipt_id:id,recorded_status:b.status??'unknown',recorded_tool:start?.tool??finish?.tool??null,checks:{event_pair:pair,original_request,stored_result,transport_backlink:transport},transport_id,limits:'Checks use retained server records and exact stored serialization where available. Not an independent destination check or external tamper-proof attestation; no re-execution, model identity, or native activity coverage.'};
}
const tableForLane=lane=>({muse:'receipt_events',gemini:'gemini_receipt_events',claude:'claude_receipt_events'}[lane]);
const validUtc=t=>typeof t==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(t)&&Number.isFinite(Date.parse(t));
const dateIso=t=>new Date(t).toISOString();
async function findReceipts(db,table,lane,cutoff,args={},exclude=''){
 const limit=args.limit??10, requested=args.before_utc?dateIso(args.before_utc):cutoff, bound=requested<cutoff?requested:cutoff;
 const rows=(await db.prepare('SELECT s.receipt_id,s.tool,s.utc AS started_utc,f.utc AS finished_utc,f.payload AS finished_payload FROM '+table+' s LEFT JOIN '+table+" f ON f.receipt_id=s.receipt_id AND f.stage='finished' AND f.utc<=? WHERE s.stage='started' AND s.utc<=? AND s.receipt_id<>? AND (? IS NULL OR s.tool=?) ORDER BY s.utc DESC,s.receipt_id DESC LIMIT ?").bind(bound,bound,exclude,args.tool??null,args.tool??null,limit+1).all()).results;
 return {lane,as_of_utc:bound,records:rows.slice(0,limit).map(r=>({receipt_id:r.receipt_id,tool:r.tool,started_utc:r.started_utc,finished_utc:r.finished_utc??null,status:r.finished_payload?JSON.parse(r.finished_payload).status:'unknown'})),has_more:rows.length>limit,coverage:'Only calls admitted to this connector ledger; unknown means no terminal record observed by the as-of boundary. This does not establish individual model identity or other native activity.'};
}
const result=(id,data)=>json({jsonrpc:'2.0',id,result:data});
const rpcError=(id,code,message)=>json({jsonrpc:'2.0',id:id??null,error:{code,message}});
const equal=async(a,b)=>{if(!a||!b)return false;const x=await sha(a),y=await sha(b);let diff=0;for(let i=0;i<x.length;i++)diff|=x.charCodeAt(i)^y.charCodeAt(i);return diff===0};
const append=async(db,id,stage,tool,payload,table='receipt_events')=>db.prepare('INSERT INTO '+table+'(receipt_id,stage,utc,tool,payload) VALUES(?,?,?,?,?)').bind(id,stage,now(),tool,JSON.stringify(payload)).run();
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function dispatch(req,env,raw,msg,lane='muse',ingressId=null){
 const publicPilot=lane==='gemini', claudePilot=lane==='claude';
 const table=tableForLane(lane), schemaVersion=publicPilot?'1.4.0':claudePilot?'1.5.0':'1.3.0';
 const publicSearchDef={...searchDef,description:'Find prior public RFC 904 retrieval receipts in this isolated anonymous pilot. Only public source retrievals are searchable, not lookup history or other ledgers. Caller identity is not authenticated.',inputSchema:{...searchDef.inputSchema,properties:{...searchDef.inputSchema.properties,tool:{type:'string',enum:['trace_read_public_source']}}}};
 const scopedSearchDef=claudePilot?{...searchDef,inputSchema:{...searchDef.inputSchema,properties:{...searchDef.inputSchema.properties,tool:{type:'string',enum:[...searchDef.inputSchema.properties.tool.enum,...memexDefs.map(d=>d.name)]}}}}:searchDef;
 const toolsForLane=[...toolDefs,publicPilot?publicSearchDef:scopedSearchDef,publicPilot?publicTransportDef:transportDef,verifyDef,...(claudePilot?memexDefs:[])];
 const id=msg.id, p=msg.params, name=p?.name, args=p?.arguments??{};
 if(msg.method==='initialize'){
  const supported=['2025-03-26','2025-06-18','2025-11-25','2026-07-28'];
  return result(id,{protocolVersion:supported.includes(p?.protocolVersion)?p.protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:publicPilot?'trace-gemini-public-pilot':claudePilot?'trace-claude-pilot':'trace-interop-test',version:schemaVersion}});
 }
 if(msg.method==='server/discover')return result(id,{supportedVersions:['2026-07-28'],capabilities:{tools:{}}});
 if(msg.method==='notifications/initialized'||msg.method==='notifications/cancelled')return new Response(null,{status:202});
 if(msg.method==='ping')return result(id,{});
 if(msg.method==='tools/list')return result(id,{tools:toolsForLane.map(t=>({...t,annotations:t.annotations??{readOnlyHint:true,destructiveHint:false,openWorldHint:true,idempotentHint:false}}))});
 if(msg.method!=='tools/call')return rpcError(id,-32601,'Method not found');
 // Enforce only two fixed operations. Do not persist arbitrary text or unknown arguments.
 const known=toolsForLane.some(t=>t.name===name), object=args&&typeof args==='object'&&!Array.isArray(args);
 const valid=known&&object&&(name?.startsWith('trace_memex_')?claudePilot&&memexValid(name,args):name==='trace_read_public_source'?Object.keys(args).length===0:name==='trace_find_transport'?validTransport(args,lane):name==='trace_find_receipts'?Object.keys(args).every(k=>['tool','before_utc','limit'].includes(k))&&(args.tool===undefined||(publicPilot?publicSearchDef:scopedSearchDef).inputSchema.properties.tool.enum.includes(args.tool))&&(args.before_utc===undefined||validUtc(args.before_utc))&&(args.limit===undefined||Number.isInteger(args.limit)&&args.limit>=1&&args.limit<=20):Object.keys(args).length===1&&typeof args.receipt_id==='string'&&uuid.test(args.receipt_id));
 const cutoff=now();
 const rid=crypto.randomUUID(), safeName=known?name:'unrecognized_tool', requestSha=await sha(raw);
 const exactSafe=valid&&(!(publicPilot||claudePilot)||(typeof id==='number'&&Object.keys(msg).every(k=>['jsonrpc','id','method','params'].includes(k))&&Object.keys(p).every(k=>['name','arguments'].includes(k))));
 const caller=publicPilot?{lane:'public-source-pilot',authenticated:false,google_user_agent_reported:req.headers.get('User-Agent')==='Google'}:claudePilot?{lane:'claude-key-pilot',authenticated:true,identity_note:'Scoped API key; not proof of model identity.'}:null;
 try{await append(env.DB,rid,'started',safeName,{ingress_request_id:ingressId,request_sha256:requestSha,request_bytes:enc.encode(raw).length,arguments:valid?args:null,rpc_id:typeof id==='number'?id:null,schema_version:schemaVersion,exact_request:exactSafe?raw:null,redacted:!exactSafe,...(caller?{caller}: {})},table);}
 catch(e){if((publicPilot||claudePilot)&&String(e).includes('pilot exhausted'))return json({error:'Public test limit reached; no tool was executed.'},429);throw e;}
 let data,status='returned';
 try{
  if(!valid){status='denied';data={error:'Unknown tool or invalid arguments.'}}
  else if(claudePilot&&name.startsWith('trace_memex_')){data=await memexData(name,args);}
  else if(name==='trace_find_transport'){data=await findTransport(env.DB,lane,cutoff,args,ingressId);}
  else if(name==='trace_find_receipts'){data=await findReceipts(env.DB,table,lane,cutoff,publicPilot?{...args,tool:'trace_read_public_source'}:args,rid);}
  else if(name==='trace_verify_receipt'){data=await verifyReceipt(env.DB,table,lane,args.receipt_id);}
  else if(name==='trace_get_receipt'){
   const rows=(await env.DB.prepare('SELECT receipt_id,stage,utc,tool,payload FROM '+table+' WHERE receipt_id=? ORDER BY CASE stage WHEN \'started\' THEN 0 ELSE 1 END').bind(args.receipt_id).all()).results;
   data={receipt_id:args.receipt_id,outcome:rows.length?rows.length===2?'finished':'unknown':'not_found',events:rows.map(r=>({...r,payload:JSON.parse(r.payload)}))};
  }else{
   const begin=now(),r=await fetch(SOURCE,{redirect:'error',signal:AbortSignal.timeout(12000),headers:{Accept:'text/plain'}});
   const bytes=await r.arrayBuffer(), digest=await sha(bytes),content=new TextDecoder().decode(bytes);
   data={source_url:SOURCE,requested_at_utc:begin,observed_at_utc:now(),http_status:r.status,content_type:r.headers.get('Content-Type'),byte_length:bytes.byteLength,sha256:digest,preview:content.slice(0,700),source_truth:'This records the HTTP response, not independent truth of every claim.'};
   if(!r.ok)status='failed';
  }
 }catch(e){status=e.name==='TimeoutError'||e.name==='AbortError'?'timeout':'failed';data={error:status==='timeout'?'Public-source retrieval timed out.':'Operation failed; no result established.'};}
 const output={receipt_id:rid,status,tool:safeName,data};
 await append(env.DB,rid,'finished',safeName,{status,result:output,result_sha256:await sha(JSON.stringify(output))},table);
 return result(id,{content:[{type:'text',text:JSON.stringify(output)}],isError:status!=='returned'});
}
// Transport evidence is distinct from the execution receipt; no headers, credentials,
 // arbitrary protocol fields, or unauthenticated request bodies are retained.
const appendIngress=(db,rid,stage,lane,payload)=>db.prepare(
 'INSERT INTO ingress_events(request_id,stage,utc,lane,payload) VALUES(?,?,?,?,?)'
).bind(rid,stage,now(),lane,JSON.stringify(payload)).run();
const knownMethods=new Set(['initialize','server/discover','notifications/initialized','notifications/cancelled','ping','tools/list','tools/call']);
async function readBounded(req,max){
 if(!req.body)return new Uint8Array();
 const reader=req.body.getReader(),parts=[]; let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
  if(size>max){await reader.cancel();return null;}parts.push(value);}}
 finally{reader.releaseLock();}
 const bytes=new Uint8Array(size);let at=0;for(const part of parts){bytes.set(part,at);at+=part.length;}return bytes;
}
async function captureIngress(req,env,lane){
 const rid=crypto.randomUUID(), publicPilot=lane==='gemini';
 const httpMethod=['GET','POST','OPTIONS','DELETE','HEAD','PUT','PATCH'].includes(req.method)?req.method:'other';
 const started={schema_version:'1.0.0',http_method:httpMethod,scope:'connector HTTP boundary',identity:'No verified model or conversation identity.'};
 // A failed initial ledger write blocks dispatch. At the explicit pilot cap, no
 // operations execute; attempts beyond the cap cannot be recorded in this table.
 if(!env.DB)return json({error:'Receipt store unavailable; no operation dispatched.'},503);
 try{await appendIngress(env.DB,rid,'started',lane,started);}
 catch(e){return json({error:String(e).includes('ingress pilot exhausted')?'Ingress pilot limit reached; no operation dispatched.':'Ingress ledger unavailable; no operation dispatched.'},503);}
 let response, classification='unknown', method=null, auth=publicPilot?'anonymous':'not_evaluated', requestHash=null, requestBytes=null, toolReceipt=null;
 try{
  if(!publicPilot){
   const key=req.headers.get('X-API-Key')??req.headers.get('Authorization')?.replace(/^Bearer /i,'');
   auth=await equal(key,lane==='claude'?env.CLAUDE_API_KEY:env.MUSE_API_KEY)?'scoped_key':'denied';
  }
  if(auth==='denied'){classification='denied';response=json({error:'invalid or missing API key'},401);}
  else if(req.method!=='POST'){classification='method_not_allowed';response=req.method==='GET'?new Response(null,{status:405,headers:{Allow:'POST'}}):json({error:'method not allowed'},405);}
  else{
   const rawBytes=await readBounded(req,4096);
   if(rawBytes===null){classification='request_too_large';response=json({error:'request too large'},413);}
   else{
    requestBytes=rawBytes.length;requestHash=await sha(rawBytes);
    let msg,raw;try{raw=new TextDecoder('utf-8',{fatal:true}).decode(rawBytes);msg=JSON.parse(raw);}catch{classification='parse_error';response=rpcError(null,-32700,'Parse error');}
    if(!response&&(!msg||Array.isArray(msg)||msg.jsonrpc!=='2.0')){classification='invalid_request';response=rpcError(null,-32600,'Invalid request');}
    if(!response){
     method=knownMethods.has(msg.method)?msg.method:'unrecognized_method';
     response=await dispatch(req,env,raw,msg,lane,rid);
     classification=response.status===202?'notification_accepted':response.status===429?'pilot_limit':response.ok?'returned':'failed';
     if(response.headers.get('Content-Type')?.startsWith('application/json')){
      const output=await response.clone().json();
      if(output.error)classification='rpc_error';
      if(method==='tools/call'&&output.result?.content?.[0]?.text){
       const toolResult=JSON.parse(output.result.content[0].text);
       if(uuid.test(toolResult.receipt_id))toolReceipt=toolResult.receipt_id;
       classification=toolResult.status==='returned'?'returned':toolResult.status==='denied'?'denied':toolResult.status==='timeout'?'timeout':'failed';
      }
     }
    }
   }
  }
 }catch{classification='unknown';response=json({error:'receipt or execution store unavailable; outcome unknown'},503);}
 try{
  const outputBytes=await response.clone().arrayBuffer();
  await appendIngress(env.DB,rid,'finished',lane,{classification,http_status:response.status,authentication:auth,rpc_method:method,request_sha256:requestHash,request_bytes:requestBytes,response_sha256:await sha(outputBytes),response_bytes:outputBytes.byteLength,tool_receipt_id:toolReceipt,identity:'Connector lane only; not verified model/session identity.',coverage:'No raw protocol body, headers, or credentials retained.'});
 }catch{return json({error:'Ingress terminal record unavailable; outcome unknown.',request_id:rid},503);}
 const h=new Headers(response.headers);h.set('X-TRACE-Request-ID',rid);
 return new Response(response.body,{status:response.status,headers:h});
}
// Exact stored-row export. This is a snapshot commitment, not a signed
// original-time receipt chain. The caller must retain the downloaded file/hash.
const exportTables=['receipt_events','claude_receipt_events','gemini_receipt_events','ingress_events'];
async function exportSnapshot(db,cutoff){
 const maxRows=4096,maxBytes=8*1024*1024;
 const statements=exportTables.map(table=>{
  const ingress=table==='ingress_events',id=ingress?'request_id':'receipt_id',label=ingress?'lane':'tool';
  return db.prepare('SELECT '+id+' AS id,stage,utc,'+label+' AS label,payload FROM '+table+' WHERE utc<=? ORDER BY utc,id,stage LIMIT ?').bind(cutoff,maxRows+1);
 });
 // One D1 batch; no model transcription and no separate page reads.
 const results=await db.batch(statements);
 if(results.length!==exportTables.length||results.some(x=>!x||x.success===false||!Array.isArray(x.results)))throw Error('incomplete_snapshot');
 let previous='0'.repeat(64), bytes=0, rows=[], counts={}, pairs={};
 for(let i=0;i<exportTables.length;i++){
  const table=exportTables[i],records=results[i].results;
  if(records.length>maxRows)throw Error('snapshot_too_large');
  counts[table]=records.length;
  const ids=new Map();
  for(const r of records){
   // payload is the exact stored JSON string, not a regenerated object.
   const row_json=JSON.stringify([table,r.id,r.stage,r.utc,r.label,r.payload]);
   bytes+=enc.encode(row_json).length;if(bytes>maxBytes)throw Error('snapshot_too_large');
   const digest=await sha('TRACE-ROW-v1\n'+previous+'\n'+row_json);
   rows.push({row_json,previous_sha256:previous,sha256:digest});previous=digest;
   const stages=ids.get(r.id)??new Set();stages.add(r.stage);ids.set(r.id,stages);
  }
  pairs[table]={complete:0,unmatched_start:0,orphan_finish:0};
  for(const stages of ids.values())if(stages.has('started')&&stages.has('finished'))pairs[table].complete++;
  else if(stages.has('started'))pairs[table].unmatched_start++;else pairs[table].orphan_finish++;
 }
 const manifest_json=JSON.stringify({format:'TRACE-stored-row-export-v1',cutoff_utc:cutoff,table_order:exportTables,counts,pairs,total_rows:rows.length,chain_head_sha256:previous,coverage:'Rows retained at the connector boundary with timestamps at or before cutoff. No claim of universal or upstream completeness. Payload strings are exact stored representations, not necessarily original wire bytes. A later export at the same cutoff may include late commits; external custody is required for tamper evidence.'});
 return {manifest_json,manifest_sha256:await sha('TRACE-MANIFEST-v1\n'+manifest_json),rows};
}
export default {async fetch(req,env){
 const path=new URL(req.url).pathname, isOwner=!!req.headers.get('oai-authenticated-user-id')&&!!env.OWNER_EMAIL&&req.headers.get('oai-authenticated-user-email')?.toLowerCase()===env.OWNER_EMAIL.toLowerCase();
 if(path==='/')return page('TRACE interoperability test','<p><a href="/receipts">Owner execution history viewer</a> · <a href="/ingress">Owner transport history</a> · <a href="/export">Download evidence</a></p><p>Read-only MCP probe for RFC 904. Claude has a limited read-only snapshot of selected Cultivate research; the live private network is not connected.</p><section><p>Endpoint: <code>/external-mcp</code></p><p>Authentication: <code>X-API-Key</code></p><p><a href="/setup">Owner setup and API key</a></p></section><section><p>Gemini public-source pilot: <code>/gemini-mcp</code></p><p>Separate ledger, no authentication, at most 20 tool calls. Search lists only public source retrievals from this pilot; no other ledgers.</p></section><section><p>Claude authenticated pilot: <code>/claude-mcp</code></p><p><a href="/claude-setup">Owner Claude setup and API key</a></p></section>');
 if(path==='/export'){
  if(!isOwner)return page('Owner sign-in required','<p><a href="/signin-with-chatgpt?return_to=/export" target="_top">Sign in with ChatGPT</a> to download original stored evidence.</p>',403);
  if(req.method!=='GET')return json({error:'method not allowed'},405);
  const rawCutoff=new URL(req.url).searchParams.get('before_utc'),current=now();
  if(rawCutoff!==null&&!validUtc(rawCutoff))return json({error:'Invalid UTC cutoff'},400);
  const cutoff=rawCutoff===null?current:dateIso(rawCutoff);
  if(cutoff>current)return json({error:'Cutoff must not be in the future'},400);
  try{
   const snapshot=await exportSnapshot(env.DB,cutoff);
   const body=JSON.stringify(snapshot);
   return new Response(body,{headers:{'Content-Type':'application/json','Content-Disposition':'attachment; filename="trace-evidence-'+cutoff.replace(/[:.]/g,'-')+'.json"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-TRACE-Export-SHA256':await sha(body)}});
  }catch(e){return json({error:e.message==='snapshot_too_large'?'Snapshot exceeds bounded export size; no partial artifact delivered.':'Snapshot unavailable; no partial artifact delivered.'},503);}
 }
 if(path==='/ingress'){
  if(!isOwner)return page('Owner sign-in required','<p><a href="/signin-with-chatgpt?return_to=/ingress" target="_top">Sign in with ChatGPT</a> to inspect transport receipts.</p>',403);
  const u=new URL(req.url),lane=u.searchParams.get('lane')??'muse',id=u.searchParams.get('id');
  if(!['muse','gemini','claude'].includes(lane))return page('Unknown lane','<p>Choose Muse, Gemini or Claude.</p>',400);
  const nav='<p><a href="/export">Download evidence</a> · <a href="/receipts">Execution receipts</a> · <a href="/ingress?lane=muse">Muse</a> · <a href="/ingress?lane=claude">Claude</a> · <a href="/ingress?lane=gemini">Gemini</a></p>';
  try{
   if(id){if(!uuid.test(id))return page('Invalid request ID',nav,400);
    const events=(await env.DB.prepare("SELECT request_id,stage,utc,lane,payload FROM ingress_events WHERE request_id=? AND lane=? ORDER BY CASE stage WHEN 'started' THEN 0 ELSE 1 END").bind(id,lane).all()).results;
    return page('Transport receipt',nav+'<pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(JSON.stringify(events.map(e=>({...e,payload:JSON.parse(e.payload)})),null,2))+'</pre>');}
   const rows=(await env.DB.prepare("SELECT s.request_id,s.utc,f.payload FROM ingress_events s LEFT JOIN ingress_events f ON f.request_id=s.request_id AND f.stage='finished' WHERE s.lane=? AND s.stage='started' ORDER BY s.utc DESC,s.request_id DESC LIMIT 50").bind(lane).all()).results;
   return page('TRACE transport history',nav+'<p>Latest 50 connector requests, including discovery, rejected requests and protocol errors. Unknown means no terminal record. Historical calls before this upgrade are absent. The recording boundary is the connector, not the AI provider.</p>'+rows.map(r=>{const f=r.payload?JSON.parse(r.payload):{};return '<section style="margin:.7rem 0"><strong>'+esc(f.rpc_method??'HTTP request')+'</strong><p>'+esc(f.classification??'unknown')+' · '+esc(r.utc)+'</p><a href="/ingress?lane='+lane+'&amp;id='+esc(r.request_id)+'">'+esc(r.request_id)+'</a></section>'}).join(''));
  }catch{return page('Transport store unavailable',nav,503);}
 }
 if(path==='/receipts'){
  if(!isOwner)return page('Owner sign-in required','<p><a href="/signin-with-chatgpt?return_to=/receipts" target="_top">Sign in with ChatGPT</a> to inspect the execution ledgers.</p>',403);
  const u=new URL(req.url), requestedLane=u.searchParams.get('lane')??'muse', id=u.searchParams.get('id');
  if(!['muse','gemini','claude'].includes(requestedLane))return page('Unknown lane','<p>Choose Muse, Gemini or Claude.</p>',400);
  const table=tableForLane(requestedLane);
  const nav='<p><a href="/export">Download evidence</a> · <a href="/ingress">Transport history</a> · <a href="/receipts?lane=muse">Muse</a> · <a href="/receipts?lane=gemini">Gemini</a> · <a href="/receipts?lane=claude">Claude</a></p>';
  try{
   if(id){
    if(!uuid.test(id))return page('Invalid receipt ID',nav,400);
    const events=(await env.DB.prepare('SELECT receipt_id,stage,utc,tool,payload FROM '+table+" WHERE receipt_id=? ORDER BY CASE stage WHEN 'started' THEN 0 ELSE 1 END").bind(id).all()).results;
    return page('Receipt details',nav+'<p>'+esc(requestedLane)+' · '+esc(id)+'</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(JSON.stringify(events.map(e=>({...e,payload:JSON.parse(e.payload)})),null,2))+'</pre>');
   }
   const data=await findReceipts(env.DB,table,requestedLane,now(),{limit:20});
   const cards=data.records.map(r=>'<section style="margin:.7rem 0"><strong>'+esc(r.tool)+'</strong><p>'+esc(r.status)+' · '+esc(r.started_utc)+'</p><a href="/receipts?lane='+requestedLane+'&amp;id='+esc(r.receipt_id)+'">'+esc(r.receipt_id)+'</a></section>').join('');
   return page('TRACE execution history',nav+'<p>Most recent admitted '+esc(requestedLane)+' tool calls. Select a receipt to inspect its original recorded events. This view is read-only and does not log a tool invocation.</p>'+cards+(data.has_more?'<p>Showing latest 20 receipts.</p>':''));
  }catch{return page('Receipt store unavailable',nav,503);}
 }
 if(path==='/setup'){
  if(!isOwner) return page('Owner sign-in required','<p>Sign in with the ChatGPT account that owns this Site.</p><p><a href="/signin-with-chatgpt?return_to=/setup" target="_top">Sign in with ChatGPT</a></p>',403);
  if(!env.MUSE_API_KEY)return page('Not configured','<p>The API key has not been configured.</p>',503);
  return page('Connect Muse','<p>Copy this key directly into Muse’s secure API-key field. Do not paste it into a chat.</p><textarea readonly aria-label="API key" rows="3">'+esc(env.MUSE_API_KEY)+'</textarea><p>Header name: <code>X-API-Key</code>. Endpoint: <code>'+esc(new URL(req.url).origin)+'/external-mcp</code>.</p><p>This key permits only the isolated public-source tools.</p>');
 }
 if(path==='/claude-setup'){
  if(!isOwner)return page('Owner sign-in required','<p>Sign in with the ChatGPT account that owns this Site.</p><p><a href="/signin-with-chatgpt?return_to=/claude-setup" target="_top">Sign in with ChatGPT</a></p>',403);
  if(!env.CLAUDE_API_KEY)return page('Not configured','<p>The Claude API key has not been configured.</p>',503);
  return page('Connect Claude','<p>Copy this key directly into Claude’s secure Request headers field. Do not paste it into a conversation.</p><textarea readonly aria-label="Claude API key" rows="3">'+esc(env.CLAUDE_API_KEY)+'</textarea><p>Header name: <code>X-API-Key</code>. Endpoint: <code>'+esc(new URL(req.url).origin)+'/claude-mcp</code>.</p><p>This key permits the public-source pilot and selected read-only Cultivate snapshot. It does not permit access to the private Memory Bridge.</p>');
 }
 const lane=({'/external-mcp':'muse','/claude-mcp':'claude','/gemini-mcp':'gemini'})[path];
 if(!lane)return json({error:'not found'},404);
 return captureIngress(req,env,lane);
}};
