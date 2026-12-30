"""TRACE controlled dispatcher v1. Python standard library only.

The trusted host launches this process with a private state directory and
actor. The untrusted client supplies only JSON requests on stdin.
No arbitrary Python, filesystem paths, network, or shell tools are offered.
"""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import sys
import uuid
from datetime import datetime, timezone

TOOLS = {"read_public_file", "hash_public_file", "save_manifest",
         "find_history", "get_receipt"}
FILES = {"README.md", "broker.py", "check.py"}
MAX_BYTES = 256 * 1024
ZERO = "0" * 64


def canonical(value):
    """The exact serialization hashed by this prototype."""
    return json.dumps(value, sort_keys=True, ensure_ascii=True,
                      separators=(",", ":"), allow_nan=False)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def now():
    return datetime.now(timezone.utc).isoformat()


def connect(path):
    db = sqlite3.connect(path, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA synchronous=FULL")
    db.execute("PRAGMA journal_mode=WAL")
    return db


def append_only(db, table):
    # The caller supplies constant table names, never model input.
    for verb in ("UPDATE", "DELETE"):
        db.execute(f"CREATE TRIGGER IF NOT EXISTS {table}_{verb} "
                   f"BEFORE {verb} ON {table} BEGIN "
                   "SELECT RAISE(ABORT,'append-only'); END")


class Denied(Exception):
    pass


class Runtime:
    def __init__(self, state, public, actor, origin=None):
        if actor not in ("dot", "aster", "test-other", "openclaw-pilot"):
            raise ValueError("host actor not registered")
        self.state, self.public = Path(state), Path(public)
        self.state.mkdir(mode=0o700, parents=True, exist_ok=True)
        self.actor, self.session = actor, str(uuid.uuid4())
        # Optional host-supplied correlation; never comes from model JSON.
        self.origin = origin
        self.run = str(uuid.uuid4())
        self.ingress = connect(self.state / "ingress.sqlite")
        self.ledger = connect(self.state / "ledger.sqlite")
        with self.ingress:
            self.ingress.execute("""CREATE TABLE IF NOT EXISTS attempts(
                id TEXT PRIMARY KEY, batch TEXT, position INTEGER, actor TEXT,
                session TEXT, utc TEXT, UNIQUE(batch,position))""")
            self.ingress.execute("""CREATE TABLE IF NOT EXISTS faults(
                seq INTEGER PRIMARY KEY, id TEXT, stage TEXT, utc TEXT,
                error_type TEXT)""")
            append_only(self.ingress, "attempts")
            append_only(self.ingress, "faults")
            self.ingress.execute("""CREATE TRIGGER IF NOT EXISTS attempts_no_replace
                BEFORE INSERT ON attempts WHEN EXISTS(SELECT 1 FROM attempts
                WHERE id=NEW.id OR (batch=NEW.batch AND position=NEW.position))
                BEGIN SELECT RAISE(ABORT,'duplicate intake'); END""")
        with self.ledger:
            self.ledger.execute("""CREATE TABLE IF NOT EXISTS events(
                seq INTEGER PRIMARY KEY, id TEXT, stage TEXT, body TEXT,
                previous TEXT, hash TEXT, UNIQUE(id,stage))""")
            append_only(self.ledger, "events")
            self.ledger.execute("""CREATE TRIGGER IF NOT EXISTS events_no_replace
                BEFORE INSERT ON events WHEN EXISTS(SELECT 1 FROM events
                WHERE seq=NEW.seq OR (id=NEW.id AND stage=NEW.stage))
                BEGIN SELECT RAISE(ABORT,'duplicate event'); END""")

    def event(self, rid, stage, detail):
        self.ledger.execute("BEGIN IMMEDIATE")
        try:
            last = self.ledger.execute(
                "SELECT seq,hash FROM events ORDER BY seq DESC LIMIT 1").fetchone()
            seq, previous = (last[0]+1, last[1]) if last else (1, ZERO)
            body = canonical({"id": rid, "stage": stage, "utc": now(),
                              "actor": self.actor, "session": self.session,
                              "recorder_run": self.run, "assurance": "host-assigned",
                              "detail": detail, **({"origin": self.origin} if self.origin else {})})
            h = digest(canonical([seq, previous, body]).encode())
            self.ledger.execute("INSERT INTO events VALUES(?,?,?,?,?,?)",
                                (seq, rid, stage, body, previous, h))
            self.ledger.commit()
        except BaseException:
            self.ledger.rollback()
            raise

    def fault(self, rid, stage, error):
        # Separate file so ledger faults can be recorded even when the
        # ledger is locked. Both can fail; never manufacture an ack.
        try:
            with self.ingress:
                self.ingress.execute("INSERT INTO faults(id,stage,utc,error_type)"
                                     " VALUES(?,?,?,?)",
                                     (rid, stage, now(), type(error).__name__))
            recorded = True
        except Exception:
            recorded = False
        return {"receipt_id": rid, "status": "recording_failure",
                "stage": stage, "fault_recorded": recorded,
                "execution": "not_dispatched" if stage == "start" else "unknown"}

    def validate(self, call):
        # Denied input is not archived verbatim: it might be a secret.
        if not isinstance(call, dict) or set(call) != {"tool", "argument"}:
            raise Denied("invalid request shape")
        tool, arg = call["tool"], call["argument"]
        if not isinstance(tool, str) or tool not in TOOLS:
            raise Denied("unknown tool")
        if not isinstance(arg, str):
            raise Denied("invalid argument type")
        if tool in {"read_public_file", "hash_public_file", "save_manifest"}:
            if arg not in FILES:
                raise Denied("file not allowlisted")
        elif tool == "find_history":
            if arg not in TOOLS | {""}:
                raise Denied("invalid history filter")
        elif tool == "get_receipt":
            try:
                if str(uuid.UUID(arg)) != arg:
                    raise ValueError()
            except ValueError:
                raise Denied("invalid receipt ID")
        return tool, arg

    def public_bytes(self, name):
        # Public input directory is host-controlled, not writable by client.
        path = self.public / name
        if path.is_symlink():
            raise Denied("symlink denied")
        with path.open("rb") as f:
            data = f.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise Denied("file exceeds recording bound")
        return data

    def own_events(self, rid=None):
        # Read the persisted events, never an assistant's narrative.
        rows = self.ledger.execute("SELECT seq,body FROM events ORDER BY seq")
        return [json.loads(row["body"]) for row in rows
                if json.loads(row["body"])["actor"] == self.actor
                and (rid is None or json.loads(row["body"])["id"] == rid)]

    def execute(self, tool, arg):
        if tool in {"read_public_file", "hash_public_file", "save_manifest"}:
            data = self.public_bytes(arg)
            result = {"file": arg, "bytes": len(data), "sha256": digest(data)}
            if tool == "read_public_file":
                result["base64"] = base64.b64encode(data).decode("ascii")
            elif tool == "save_manifest":
                # A real irreversible-create within an isolated demo workspace.
                # Only a hash of host-approved public data can be written.
                dest = self.state / (arg + ".sha256")
                with dest.open("x", encoding="ascii") as f:
                    f.write(result["sha256"] + "\n")
                    f.flush()
                    os.fsync(f.fileno())
                result["manifest"] = dest.name
            return result
        if tool == "find_history":
            events = self.own_events()
            ends = {e["id"]: e for e in events if e["stage"] == "finish"}
            dispatches = {e["id"]: e for e in events if e["stage"] == "dispatch"}
            starts = {e["id"]: e for e in events if e["stage"] == "start"}
            matches = []
            intake = self.ingress.execute(
                "SELECT * FROM attempts WHERE actor=? AND session<>? ORDER BY utc,batch,position",
                (self.actor, self.session))
            for row in intake:
                rid = row["id"]
                end, dispatch = ends.get(rid), dispatches.get(rid)
                name = (end["detail"].get("tool") if end else
                        dispatch["detail"]["tool"] if dispatch else None)
                if arg and name != arg:
                    continue
                matches.append({"id": rid, "session": row["session"],
                                "status": end["detail"]["status"] if end else "unknown",
                                "tool": name, "start_recorded": rid in starts})
            return {"matches": matches[-50:], "matching_count": len(matches),
                    "coverage": "same host-assigned actor, earlier sessions, admitted dispatcher calls only; unknown means no terminal; filter may exclude unknown tool names"}
        events = self.own_events(arg)
        # Avoid unbounded recursive receipt amplification by not returning
        # nested lookup results; history remains inspectable outside the model.
        if not events:
            row = self.ingress.execute(
                "SELECT id,session FROM attempts WHERE id=? AND actor=?",
                (arg, self.actor)).fetchone()
            if row:
                return {"id": arg, "session": row["session"], "status": "unknown",
                        "events": [], "coverage": "intake only; no start recorded"}
            raise Denied("receipt unavailable for this actor")
        terminal = next((e for e in events if e["stage"] == "finish"), None)
        if terminal and terminal["detail"].get("tool") == "get_receipt":
            terminal = {**terminal, "detail": {k: v for k, v in
                        terminal["detail"].items() if k != "result"}}
        if terminal is None:
            return {"id": arg, "status": "unknown", "events": events}
        return {"id": arg, "status": terminal["detail"]["status"],
                "events": [e if e["stage"] != "finish" else terminal for e in events]}

    def dispatch(self, rid, batch, index, call):
        # Record BEFORE validation. Exact approved arguments go in dispatch,
        # while rejected raw values are intentionally not retained.
        try:
            self.event(rid, "start", {"batch": batch, "position": index,
                                      "input_policy": "minimized until validated"})
        except Exception as exc:
            return self.fault(rid, "start", exc)
        tool = None
        dispatched = False
        try:
            tool, arg = self.validate(call)
        except Denied as exc:
            status, result = "denied", {"error": str(exc)}
        else:
            try:
                self.event(rid, "dispatch", {"tool": tool, "argument": arg})
            except Exception as exc:
                return self.fault(rid, "dispatch", exc) | {"execution": "not_dispatched"}
            dispatched = True
            try:
                result = self.execute(tool, arg)
                status = "returned"
            except Denied as exc:
                status, result = "denied", {"error": str(exc)}
            except Exception as exc:
                # Never return or persist unreviewed exception text/paths.
                status, result = "error", {"error_type": type(exc).__name__}
        try:
            self.event(rid, "finish", {"tool": tool, "status": status,
                                       "dispatched": dispatched, "result": result,
                                       "result_sha256": digest(canonical(result).encode())})
        except Exception as exc:
            # The destination may already have changed. Never retry automatically.
            return self.fault(rid, "finish", exc)
        return {"receipt_id": rid, "status": status, "result": result}

    def batch(self, calls):
        if not isinstance(calls, list) or not 1 <= len(calls) <= 32:
            raise ValueError("expected 1–32 requests; envelope rejected before admission")
        bid = str(uuid.uuid4())
        ids = [str(uuid.uuid4()) for _ in calls]
        # Independent intake journal: full expected population before any execution.
        with self.ingress:
            self.ingress.executemany("INSERT INTO attempts VALUES(?,?,?,?,?,?)",
                [(rid, bid, i, self.actor, self.session, now()) for i, rid in enumerate(ids)])
        results = []
        for i, (rid, call) in enumerate(zip(ids, calls)):
            result = self.dispatch(rid, bid, i, call)
            results.append(result)
            if result["status"] == "recording_failure":
                # Remaining admitted calls have no start; reconciler reports them.
                break
        return {"batch": bid, "session": self.session, "results": results,
                "admitted": len(ids), "processed": len(results)}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--state", required=True)
    parser.add_argument("--public", required=True)
    parser.add_argument("--actor", required=True)
    parser.add_argument("--origin-json", help="host-supplied OpenClaw correlation, not model identity")
    args = parser.parse_args()
    # The launcher, not the request JSON, supplies the identity and directories.
    os.umask(0o077)
    raw = sys.stdin.buffer.read(131073)
    if len(raw) > 131072:
        raise SystemExit("oversized envelope rejected before admission")
    origin = None
    if args.origin_json:
        try:
            origin = json.loads(args.origin_json)
            keys = {"harness", "adapter_attempt_id", "agent_id_sha256",
                    "run_id_sha256", "tool_call_id_sha256"}
            import re
            if (args.actor != "openclaw-pilot" or not isinstance(origin, dict)
                    or set(origin) != keys or origin["harness"] != "openclaw"
                    or str(uuid.UUID(origin["adapter_attempt_id"])) != origin["adapter_attempt_id"]
                    or any(v is not None and (not isinstance(v, str)
                               or re.fullmatch(r"[0-9a-f]{64}", v) is None)
                           for k, v in origin.items() if k.endswith("_sha256"))):
                raise ValueError("invalid host attribution")
        except (ValueError, TypeError, AttributeError, KeyError):
            raise SystemExit("invalid host attribution; no dispatch")
    rt = Runtime(args.state, args.public, args.actor, origin)
    try:
        print(canonical(rt.batch(json.loads(raw))))
    except (ValueError, sqlite3.Error) as exc:
        print(canonical({"status": "envelope_or_intake_failure",
                         "error_type": type(exc).__name__}))
        raise SystemExit(2)


if __name__ == "__main__":
    main()
