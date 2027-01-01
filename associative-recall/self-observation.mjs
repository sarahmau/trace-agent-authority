import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
// Local append-only, inspectable authored observations, not private model reasoning.
const sha=x=>createHash('sha256').update(x).digest('hex');
const ORIGINS=new Set(['self_noticed','user_reported','collaborator_reported','test_detected']);
const KINDS=new Set(['incident','attempt','outcome','counterexample']);
const idOK=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9_-]{0,99}$/.test(x);
const tx=(x,n)=>typeof x==='string'&&x.length>0&&x.length<=n;
function sourceOK(x){return x&&typeof x==='object'&&!Array.isArray(x)&&(x.type==='trace_note'&&idOK(x.id)&&Number.isSafeInteger(x.rev)&&x.rev>0||x.type==='runtime_test'&&idOK(x.id)&&tx(x.artifact_sha256,64)&&/^[a-f0-9]{64}$/.test(x.artifact_sha256)||x.type==='tool_receipt'&&tx(x.id,100));}
class ObservationLog{
 constructor(path){
  this.db=new DatabaseSync(path);
  this.db.exec("PRAGMA busy_timeout=5000; PRAGMA recursive_triggers=ON; CREATE TABLE IF NOT EXISTS observations (record_id TEXT PRIMARY KEY, scope TEXT NOT NULL, limitation_key TEXT NOT NULL, incident_id TEXT NOT NULL, record_kind TEXT NOT NULL, recorded_utc TEXT NOT NULL, detail TEXT NOT NULL, prev_sha256 TEXT, sha256 TEXT NOT NULL); CREATE UNIQUE INDEX IF NOT EXISTS one_incident ON observations(scope,limitation_key,incident_id) WHERE record_kind='incident';");
  this.db.exec("CREATE TRIGGER IF NOT EXISTS no_observation_update BEFORE UPDATE ON observations BEGIN SELECT RAISE(ABORT,'append-only'); END; CREATE TRIGGER IF NOT EXISTS no_observation_delete BEFORE DELETE ON observations BEGIN SELECT RAISE(ABORT,'append-only'); END; CREATE TRIGGER IF NOT EXISTS no_observation_replace BEFORE INSERT ON observations WHEN EXISTS(SELECT 1 FROM observations WHERE record_id=NEW.record_id OR (NEW.record_kind='incident' AND record_kind='incident' AND scope=NEW.scope AND limitation_key=NEW.limitation_key AND incident_id=NEW.incident_id)) BEGIN SELECT RAISE(ABORT,'duplicate observation'); END;");
 }
 append(r){
  const allowed=['record_id','scope','limitation_key','incident_id','kind','discovery_origin','observer_declared','observed_utc','source_refs','expected','observed','attempted_change','outcome','notes'];
  if(!r||Object.keys(r).some(k=>!allowed.includes(k))||!['record_id','scope','limitation_key','incident_id'].every(k=>idOK(r[k]))||!KINDS.has(r.kind)||!ORIGINS.has(r.discovery_origin)||!tx(r.observer_declared,150)||!tx(r.observed_utc,50)||!Number.isFinite(Date.parse(r.observed_utc))||!Array.isArray(r.source_refs)||!r.source_refs.length||r.source_refs.length>8||!r.source_refs.every(sourceOK)||!tx(r.expected,1000)||!tx(r.observed,1000)||!['attempted_change','outcome','notes'].every(k=>r[k]===undefined||tx(r[k],1000)))throw Error('invalid authored observation');
  const record={...r,observed_utc:new Date(r.observed_utc).toISOString(),classification:"author-declared observation; not hidden reasoning or independently authenticated identity"};
  this.db.exec('BEGIN IMMEDIATE');
  try{
   if(r.kind!=='incident'&&!this.db.prepare("SELECT 1 FROM observations WHERE scope=? AND limitation_key=? AND incident_id=? AND record_kind='incident'").get(r.scope,r.limitation_key,r.incident_id))throw Error('follow-up or counterexample must reference an existing incident');
   const prev=this.db.prepare('SELECT sha256 FROM observations ORDER BY rowid DESC LIMIT 1').get()?.sha256??null;
   const recorded_utc=new Date().toISOString(),detail=JSON.stringify(record);
   const digest=sha(JSON.stringify({recorded_utc,detail,previous:prev}));
   this.db.prepare('INSERT INTO observations VALUES(?,?,?,?,?,?,?,?,?)').run(r.record_id,r.scope,r.limitation_key,r.incident_id,r.kind,recorded_utc,detail,prev,digest);
   this.db.exec('COMMIT');
   return {record_id:r.record_id,recorded_utc,previous_sha256:prev,sha256:digest};
  }catch(e){this.db.exec('ROLLBACK');throw e}
 }
 history(scope,limitation_key){
  return this.db.prepare('SELECT recorded_utc,detail,prev_sha256,sha256 FROM observations WHERE scope=? AND limitation_key=? ORDER BY rowid').all(scope,limitation_key).map(x=>({...x,detail:JSON.parse(x.detail)}));
 }
 summary(scope,limitation_key){
  const h=this.history(scope,limitation_key);
  const incidents=new Set(h.filter(x=>x.detail.kind==='incident').map(x=>x.detail.incident_id));
  return {scope,limitation_key,distinct_observed_incidents:incidents.size,followups:h.filter(x=>['attempt','outcome'].includes(x.detail.kind)).length,counterexamples:h.filter(x=>x.detail.kind==='counterexample').length,claim:incidents.size===0?'no recorded incident; not proof of absence':incidents.size===1?'one recorded incident; recurrence not established':'multiple separately labeled recorded incidents; review source provenance and independence before calling this recurring',recurrence_established:false};
 }
 verify(){
  const rows=this.db.prepare('SELECT recorded_utc,detail,prev_sha256,sha256 FROM observations ORDER BY rowid').all();let prev=null;
  for(const r of rows){if(r.prev_sha256!==prev||r.sha256!==sha(JSON.stringify({recorded_utc:r.recorded_utc,detail:r.detail,previous:prev})))return {ok:false,rows:rows.length};prev=r.sha256}
  return {ok:true,rows:rows.length,head_sha256:prev};
 }
 close(){this.db.close()}
}
export {ObservationLog};

