import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {fileURLToPath} from "node:url";
import {makeAdapter,operations} from "./adapter.js";

const here=fileURLToPath(new URL(".",import.meta.url));
const python=process.env.TRACE_TEST_PYTHON || execFileSync("python3",["-c","import sys;print(sys.executable)"],{encoding:"utf8"}).trim();
const broker=process.env.TRACE_TEST_DISPATCHER || resolve(here,"../controlled-dispatcher/runtime.py");
const verifier=process.env.TRACE_TEST_VERIFIER || resolve(here,"../controlled-dispatcher/verify.py");
function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),"trace-adapter-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const state=join(root,"state"),pub=join(root,"public");
  mkdirSync(state,{mode:0o700});mkdirSync(pub);
  // Real bytes from this source file; no fabricated tool outputs.
  const bytes=readFileSync(join(here,"adapter.js"));
  writeFileSync(join(pub,"README.md"),bytes);
  writeFileSync(join(pub,"broker.py"),readFileSync(broker));
  return {config:{pythonPath:python,dispatcherPath:broker,publicDir:pub,stateDir:state,agentId:"pilot"},bytes};
}
const host=(id="tool-1")=>({agentId:"pilot",runId:"public-test-run",toolCallId:id,assertCurrent(){}});
const op=(adapter,tool,argument,id)=>adapter.call(tool,{argument},host(id));
function audit(c) {
  return JSON.parse(execFileSync(python,[verifier,c.stateDir],{encoding:"utf8"}));
}
const journal=(c)=>readFileSync(join(c.stateDir,"openclaw-adapter.jsonl"),"utf8").trim().split("\n").map(JSON.parse);
function origins(c) {
  return JSON.parse(execFileSync(python,["-c",
    "import sqlite3,sys,json; c=sqlite3.connect(sys.argv[1]); print(json.dumps([json.loads(x[0]) for x in c.execute('select body from events order by seq')]))",
    join(c.stateDir,"ledger.sqlite")],{encoding:"utf8"}));
}

test("ordinary manifest then fresh adapter/history lookup and independent destination hash",async t=>{
  const f=fixture(t);
  const a=makeAdapter(f.config);
  const result=await op(a,"trace_save_manifest","README.md");
  assert.equal(result.status,"returned");
  const expected=createHash("sha256").update(f.bytes).digest("hex");
  assert.equal(readFileSync(join(f.config.stateDir,"README.md.sha256"),"utf8"),expected+"\n");
  const b=makeAdapter(f.config);
  const found=await op(b,"trace_find_history","save_manifest");
  assert.equal(found.result.matches[0].id,result.receipt_id);
  const receipt=await op(b,"trace_get_receipt",found.result.matches[0].id);
  assert.equal(receipt.result.status,"returned");
  const events=origins(f.config),e=events[0];
  assert.equal(e.origin.adapter_attempt_id,result.attempt_id);
  assert.equal(e.actor,"openclaw-pilot");
  assert.equal(e.origin.tool_call_id_sha256,createHash("sha256").update("tool-1").digest("hex"));
  assert.equal(audit(f.config).complete,true);
});

test("37 concurrent callbacks in five batches have individual correlated receipts",async t=>{
  const f=fixture(t),a=makeAdapter(f.config);
  let results=[];
  for (const count of [7,8,6,9,7]) {
    const batch=await Promise.all(Array.from({length:count},(_,i)=>op(a,"trace_hash_public_file","README.md",`call-${results.length+i}`)));
    results.push(...batch);
  }
  assert.equal(results.length,37);
  assert.ok(results.every(r=>r.status==="returned"));
  assert.equal(new Set(results.map(x=>x.receipt_id)).size,37);
  const j=journal(f.config),es=origins(f.config);
  assert.equal(j.length,74);
  for (const r of results) {
    assert.equal(j.filter(x=>x.attempt_id===r.attempt_id).length,2);
    assert.equal(es.filter(x=>x.origin?.adapter_attempt_id===r.attempt_id).length,3);
  }
  const v=audit(f.config);
  assert.equal(v.admitted,37);assert.equal(v.events,111);assert.ok(v.complete);
  const independent=JSON.parse(execFileSync(python,[join(here,"verify_adapter.py"),f.config.stateDir],{encoding:"utf8"}));
  assert.ok(independent.complete);
  // Deliberate test mutation: removal of one finish remains detectable.
  writeFileSync(join(f.config.stateDir,"openclaw-adapter.jsonl"),j.slice(0,-1).map(x=>JSON.stringify(x)).join("\n")+"\n");
  const mutated=JSON.parse(execFileSync(python,[join(here,"verify_adapter.py"),f.config.stateDir],{encoding:"utf8"}));
  assert.equal(mutated.complete,false);
  assert.equal(mutated.unresolved.length,1);
});

test("unapproved path, malformed input and missing file do not expose private values",async t=>{
  const f=fixture(t),a=makeAdapter(f.config);
  const denied=await op(a,"trace_read_public_file","../sensitive-private-marker");
  assert.equal(denied.status,"denied");
  const malformed=await a.call("trace_save_manifest",{argument:"README.md",actor:"aster"},host());
  assert.equal(malformed.status,"denied");
  const missing=await op(a,"trace_read_public_file","check.py");
  assert.equal(missing.status,"error");
  assert.ok(!JSON.stringify(origins(f.config)).includes("sensitive-private-marker"));
  assert.ok(!existsSync(join(f.config.stateDir,"README.md.sha256")));
  assert.ok(audit(f.config).complete);
});

test("failed adapter journal write blocks actual manifest creation",async t=>{
  const f=fixture(t);
  mkdirSync(join(f.config.stateDir,"openclaw-adapter.jsonl"));
  const r=await op(makeAdapter(f.config),"trace_save_manifest","README.md");
  assert.equal(r.status,"recording_failure");
  assert.equal(r.execution,"not_dispatched");
  assert.ok(!existsSync(join(f.config.stateDir,"README.md.sha256")));
  assert.ok(!existsSync(join(f.config.stateDir,"ledger.sqlite")));
});

test("Python recorder error before execution blocks real effect",async t=>{
  const f=fixture(t),a=makeAdapter(f.config);
  await op(a,"trace_hash_public_file","README.md");
  execFileSync(python,["-c","import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.execute(\"CREATE TRIGGER break_start BEFORE INSERT ON events WHEN NEW.stage='start' BEGIN SELECT RAISE(ABORT,'test'); END\"); c.commit()",join(f.config.stateDir,"ledger.sqlite")]);
  const r=await op(a,"trace_save_manifest","README.md");
  assert.equal(r.status,"recording_failure");
  assert.equal(r.execution,"not_dispatched");
  assert.ok(!existsSync(join(f.config.stateDir,"README.md.sha256")));
  assert.equal(audit(f.config).complete,false);
});

test("Python finish recording failure preserves unknown despite actual side effect",async t=>{
  const f=fixture(t),a=makeAdapter(f.config);
  await op(a,"trace_hash_public_file","README.md");
  execFileSync(python,["-c","import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.execute(\"CREATE TRIGGER break_finish BEFORE INSERT ON events WHEN NEW.stage='finish' BEGIN SELECT RAISE(ABORT,'test'); END\"); c.commit()",join(f.config.stateDir,"ledger.sqlite")]);
  const r=await op(a,"trace_save_manifest","README.md");
  assert.equal(r.status,"recording_failure");
  assert.equal(r.execution,"unknown");
  assert.ok(existsSync(join(f.config.stateDir,"README.md.sha256")));
  assert.equal(audit(f.config).complete,false);
});

test("missing executable, stale invocation and other agent fail safely",async t=>{
  const f=fixture(t);
  const noexec=join(f.config.publicDir,"nonexecutable");
  writeFileSync(noexec,"not executable");
  const r=await op(makeAdapter({...f.config,pythonPath:noexec}),"trace_save_manifest","README.md");
  assert.equal(r.status,"broker_unavailable");
  assert.ok(!existsSync(join(f.config.stateDir,"README.md.sha256")));
  const a=makeAdapter(f.config);
  const wrong=await a.call("trace_save_manifest",{argument:"README.md"},{...host(),agentId:"other"});
  assert.equal(wrong.status,"denied");
  const stale=await a.call("trace_save_manifest",{argument:"README.md"},{...host(),assertCurrent(){throw Error("stale");}});
  assert.equal(stale.status,"denied");
  assert.ok(!existsSync(join(f.config.stateDir,"README.md.sha256")));
});

test("manifest and registered tool contracts match; all model args are narrow",async t=>{
  const manifest=JSON.parse(readFileSync(join(here,"openclaw.plugin.json"),"utf8"));
  assert.deepEqual(manifest.contracts.tools.sort(),Object.keys(operations).sort());
  // Actual pinned OpenClaw SDK imported; host callback context is a test double.
  const f=fixture(t),entry=(await import("./index.js")).default,tools=[];
  entry.register({pluginConfig:f.config,registerTool(factory,opts){tools.push({factory,opts});}});
  assert.equal(tools.length,5);
  for (const {factory,opts} of tools) {
    assert.equal(opts.optional,true);
    assert.equal(factory.create({}),null);
    assert.equal(factory.create({memoryAudience:{kind:"owner-private",agentId:"other"},assertInvocationCurrent(){},assertMemoryAudienceCurrent(){}}),null);
    const tool=factory.create({memoryAudience:{kind:"owner-private",agentId:"pilot"},runId:"test-run",assertInvocationCurrent(){},assertMemoryAudienceCurrent(){}});
    assert.equal(tool.name,opts.name);
    assert.deepEqual(Object.keys(tool.parameters.properties),["argument"]);
  }
  const factory=tools.find(t=>t.opts.name==="trace_save_manifest").factory;
  const tool=factory.create({memoryAudience:{kind:"owner-private",agentId:"pilot"},runId:"test-run",assertInvocationCurrent(){},assertMemoryAudienceCurrent(){}});
  const r=await tool.execute("sdk-test-call",{argument:"README.md"});
  assert.equal(r.details.ok,true);
  assert.equal(r.details.trace.status,"returned");
  assert.ok(existsSync(join(f.config.stateDir,"README.md.sha256")));
});
