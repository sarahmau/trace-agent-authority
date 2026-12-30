// TRACE pilot transport: plain JavaScript, no OpenClaw or npm dependency.
// The model supplies one argument; the trusted operator supplies all paths.
import {spawn} from "node:child_process";
import {createHash, randomUUID} from "node:crypto";
import {openSync, writeFileSync, fsyncSync, closeSync, realpathSync, statSync} from "node:fs";
import {isAbsolute, join, relative, sep} from "node:path";

export const operations = {
  trace_read_public_file: ["read_public_file", "Read the exact bytes of an approved public fixture."],
  trace_hash_public_file: ["hash_public_file", "Calculate a public fixture's byte length and SHA-256."],
  trace_save_manifest: ["save_manifest", "Create a new SHA-256 manifest for an approved public fixture."],
  trace_find_history: ["find_history", "Search the pilot's previous operation receipts (argument is a broker tool name or empty)."],
  trace_get_receipt: ["get_receipt", "Inspect an original operation receipt using its receipt ID."]
};
const sha = (s) => typeof s === "string" && s ? createHash("sha256").update(s).digest("hex") : null;

export function validateConfig(config) {
  const fields = ["pythonPath", "dispatcherPath", "publicDir", "stateDir", "agentId"];
  if (!config || Object.keys(config).sort().join() !== [...fields].sort().join())
    throw new Error("TRACE pilot requires exactly its five operator settings");
  for (const key of fields)
    if (typeof config[key] !== "string" || !config[key]) throw new Error("Missing TRACE operator setting");
  // Paths must already exist; no implicit creation or resolution against a chat workspace.
  const c = {...config};
  for (const k of fields.slice(0,4)) {
    if (!isAbsolute(c[k])) throw new Error("TRACE requires absolute paths");
    c[k] = realpathSync(c[k]);
  }
  if (!statSync(c.pythonPath).isFile() || !statSync(c.dispatcherPath).isFile() ||
      !statSync(c.publicDir).isDirectory() || !statSync(c.stateDir).isDirectory())
    throw new Error("TRACE path type mismatch");
  const within = (parent, child) => {
    const r = relative(parent, child);
    return r === "" || (r !== ".." && !r.startsWith(".."+sep) && !isAbsolute(r));
  };
  if (within(c.publicDir,c.stateDir) || within(c.stateDir,c.publicDir))
    throw new Error("Public inputs and private state must be separate directories");
  if ((statSync(c.stateDir).mode & 0o077) !== 0)
    throw new Error("TRACE state directory must have mode 0700");
  return Object.freeze(c);
}

// Separate per-attempt intake/finish journal, outside Python's ledger.
// The append must be durable before the child process may begin.
function record(config, event) {
  const fd = openSync(join(config.stateDir, "openclaw-adapter.jsonl"), "a", 0o600);
  try { writeFileSync(fd, JSON.stringify(event)+"\n"); fsyncSync(fd); }
  finally { closeSync(fd); }
}

function invokePython(config, request, origin, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) { resolve({status:"cancelled_before_spawn",execution:"not_dispatched"}); return; }
    // Fixed argv; no shell; no inherited model/API credentials.
    const argv = ["-I", "-B", config.dispatcherPath,
      "--state",config.stateDir,"--public",config.publicDir,
      "--actor","openclaw-pilot","--origin-json",JSON.stringify(origin)];
    let child;
    try {
      child = spawn(config.pythonPath, argv, {
        shell:false, cwd:config.stateDir,
        env:{LANG:"C.UTF-8",PATH:"/usr/bin:/bin"},
        stdio:["pipe","pipe","ignore"]
      });
    } catch { resolve({status:"broker_unavailable"}); return; }
    let chunks=[], bytes=0, problem=null;
    const stop = (reason) => {
      problem ||= reason;
      child.kill("SIGKILL"); // effect may already have happened; never retry blindly
    };
    const abort = () => stop("cancelled_after_spawn");
    const timer = setTimeout(() => stop("timeout"),30000);
    signal?.addEventListener("abort",abort,{once:true});
    if (signal?.aborted) abort();
    child.stdout.on("data",chunk => {
      bytes += chunk.length;
      if (bytes > 2*1024*1024) stop("output_limit");
      else chunks.push(chunk);
    });
    child.stdin.on("error",() => { /* child close decides outcome */ });
    child.on("error",() => { problem ||= "broker_unavailable"; });
    child.on("close",(code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort",abort);
      if (problem || code !== 0) {
        resolve({status:problem || "broker_exit_error", execution:"unknown"});
        return;
      }
      try {
        const envelope=JSON.parse(Buffer.concat(chunks).toString("utf8"));
        const r=envelope.results?.[0];
        if (envelope.admitted !== 1 || envelope.processed !== 1 ||
            envelope.results.length !== 1 || typeof envelope.session !== "string" ||
            typeof r?.receipt_id !== "string" ||
            !["returned","denied","error","recording_failure"].includes(r.status))
          throw new Error("invalid response");
        resolve({...r, broker_session:envelope.session});
      } catch { resolve({status:"invalid_broker_response",execution:"unknown"}); }
    });
    child.stdin.end(JSON.stringify([request]));
  });
}

export function makeAdapter(operatorConfig) {
  const config = validateConfig(operatorConfig);
  // Serialize callbacks even when OpenClaw supplies several at once.
  let tail = Promise.resolve();
  const call = (toolName, params, host, signal) => {
    const execute = async () => {
      const definition = Object.hasOwn(operations,toolName) ? operations[toolName] : null;
      if (!definition || host?.agentId !== config.agentId)
        return {status:"denied", execution:"not_dispatched"};
      // Host must supply current-invocation guard. Recheck after waiting in queue.
      if (typeof host.assertCurrent !== "function")
        return {status:"denied",execution:"not_dispatched"};
      try { host.assertCurrent(); } catch { return {status:"denied",execution:"not_dispatched"}; }
      const attempt = randomUUID();
      const origin = {harness:"openclaw",adapter_attempt_id:attempt,
        agent_id_sha256:sha(host.agentId),run_id_sha256:sha(host.runId),
        tool_call_id_sha256:sha(host.toolCallId)};
      const base = {attempt_id:attempt,tool:toolName,origin};
      try { record(config,{...base,stage:"start",utc:new Date().toISOString()}); }
      catch { return {status:"recording_failure",stage:"adapter_start",execution:"not_dispatched"}; }
      let result;
      try {
        // No caller-chosen paths, actor, or tool code. Malformed values go to
        // Python's denial path without storing arbitrary strings in adapter logs.
        const valid = params && typeof params === "object" && !Array.isArray(params)
          && Object.keys(params).length === 1 && Object.hasOwn(params,"argument")
          && typeof params.argument === "string" && params.argument.length <= 1024;
        host.assertCurrent();
        result = await invokePython(config, valid ? {tool:definition[0],argument:params.argument} : {},
          origin, signal);
      } catch { result={status:"adapter_error",execution:"unknown"}; }
      try { record(config,{...base,stage:"finish",utc:new Date().toISOString(),
        status:result.status,receipt_id:result.receipt_id??null}); }
      catch { return {status:"recording_failure",stage:"adapter_finish",
        execution:"unknown",receipt_id:result.receipt_id??null,attempt_id:attempt}; }
      // Recheck authority before releasing recorded data, not before execution only.
      try { host.assertCurrent(); }
      catch { return {status:"delivery_denied",execution:"unknown",attempt_id:attempt}; }
      return {...result,attempt_id:attempt,coverage:"TRACE pilot calls only; not all OpenClaw tools"};
    };
    const pending=tail.then(execute,execute);
    tail=pending.catch(()=>{});
    return pending;
  };
  return {call};
}
