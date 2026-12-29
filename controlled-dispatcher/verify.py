"""Offline independent implementation: reads both SQLite files read-only.

Run after the host stops accepting requests. This checks completeness against
admitted requests (not all requests a provider ever made) and chain integrity,
not truth of tool results or tamper-proof independent custody.
"""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3


def encode(value):
    return json.dumps(value, ensure_ascii=True, sort_keys=True,
                      allow_nan=False, separators=(",", ":")).encode("utf-8")


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read(db, query):
    with sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True) as con:
        con.row_factory = sqlite3.Row
        return [dict(row) for row in con.execute(query)]


def verify(directory, expected_head=None):
    root = Path(directory)
    intake = read(root / "ingress.sqlite", "SELECT * FROM attempts ORDER BY batch,position")
    faults = read(root / "ingress.sqlite", "SELECT * FROM faults ORDER BY seq")
    rows = read(root / "ledger.sqlite", "SELECT * FROM events ORDER BY seq")
    ids = {r["id"]: r for r in intake}
    errors = []
    batches = {}
    for r in intake:
        batches.setdefault(r["batch"], []).append(r)
    for batch in batches.values():
        if [r["position"] for r in batch] != list(range(len(batch))):
            errors.append("noncontiguous batch positions")
        if len({(r["actor"], r["session"]) for r in batch}) != 1:
            errors.append("mixed attribution in batch")
    grouped = {k: [] for k in ids}
    previous = "0" * 64
    for n, row in enumerate(rows, 1):
        obj = json.loads(row["body"])
        if row["seq"] != n or row["previous"] != previous:
            errors.append("sequence or previous-hash mismatch")
        if sha(encode([row["seq"], row["previous"], row["body"]])) != row["hash"]:
            errors.append("event hash mismatch")
        if obj["id"] != row["id"] or obj["stage"] != row["stage"]:
            errors.append("event envelope mismatch")
        rec = ids.get(row["id"])
        if rec is None:
            errors.append("event without intake")
        else:
            if (obj["actor"], obj["session"]) != (rec["actor"], rec["session"]):
                errors.append("attribution mismatch")
            if obj["stage"] == "start" and (obj["detail"]["batch"], obj["detail"]["position"]) != (rec["batch"], rec["position"]):
                errors.append("batch attribution mismatch")
            grouped[row["id"]].append(obj)
        previous = row["hash"]
    outcomes = {}
    for rid, events in grouped.items():
        stages = [e["stage"] for e in events]
        if stages not in ([], ["start"], ["start","dispatch"],
                          ["start","finish"], ["start","dispatch","finish"]):
            errors.append("invalid stage order")
        end = next((e for e in events if e["stage"] == "finish"), None)
        if end:
            detail = end["detail"]
            if detail["dispatched"] != ("dispatch" in stages):
                errors.append("dispatch state mismatch")
            if detail["status"] not in ("returned","denied","error"):
                errors.append("invalid terminal status")
            if "dispatch" not in stages and detail["status"] != "denied":
                errors.append("non-denial without dispatch")
            if sha(encode(detail["result"])) != detail["result_sha256"]:
                errors.append("result hash mismatch")
        outcomes[rid] = end["detail"]["status"] if end else "unknown"
    if expected_head is not None and previous != expected_head:
        errors.append("external head mismatch")
    return {"valid": not errors, "complete": not errors and all(s != "unknown" for s in outcomes.values()),
            "errors": errors, "admitted": len(ids),
            "events": len(rows), "batches": len({r["batch"] for r in intake}),
            "outcomes": {s: list(outcomes.values()).count(s) for s in sorted(set(outcomes.values()))},
            "missing_start": [rid for rid, e in grouped.items() if not e],
            "missing_terminal": [rid for rid, s in outcomes.items() if s == "unknown"],
            "recording_faults": faults, "head": previous,
            "scope": "quiescent local databases; no independent custody or provider completeness"}


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("directory")
    p.add_argument("--expected-head")
    a = p.parse_args()
    result = verify(a.directory, a.expected_head)
    print(json.dumps(result, indent=2))
    raise SystemExit(0 if result["valid"] else 1)
