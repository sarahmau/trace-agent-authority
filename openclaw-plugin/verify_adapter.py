"""Independent adapter/dispatcher reconciliation. Run on a stopped pilot."""
import argparse
import json
from pathlib import Path
import sqlite3


def reconcile(state):
    state = Path(state)
    rows = [json.loads(line) for line in
            (state / "openclaw-adapter.jsonl").read_text().splitlines()]
    starts = {}
    finishes = {}
    errors = []
    for row in rows:
        stage = row.get("stage")
        index = starts if stage == "start" else finishes if stage == "finish" else None
        if index is None:
            errors.append("unknown adapter stage")
            continue
        rid = row["attempt_id"]
        if rid in index:
            errors.append("duplicate adapter stage")
        if stage == "finish" and rid not in starts:
            errors.append("finish before start")
        index[rid] = row
    db_path = state / "ledger.sqlite"
    events = []
    if db_path.exists():
        with sqlite3.connect(db_path.resolve().as_uri()+"?mode=ro", uri=True) as db:
            events = [json.loads(body) for (body,) in
                      db.execute("SELECT body FROM events ORDER BY seq")]
    broker = {}
    for event in events:
        origin = event.get("origin")
        if not origin or origin.get("harness") != "openclaw":
            errors.append("unattributed broker event in dedicated pilot")
            continue
        key = origin["adapter_attempt_id"]
        if key not in starts:
            errors.append("broker event without adapter start")
        elif origin != starts[key]["origin"]:
            errors.append("origin mismatch")
        broker.setdefault(key, []).append(event)
    unresolved = []
    for rid in starts:
        entry = finishes.get(rid)
        records = broker.get(rid, [])
        terminal = [e for e in records if e["stage"] == "finish"]
        if not entry or not terminal:
            unresolved.append(rid)
            continue
        if len(terminal) != 1 or entry["receipt_id"] != terminal[0]["id"]:
            errors.append("receipt mismatch")
        elif entry["status"] != terminal[0]["detail"]["status"]:
            errors.append("status mismatch")
    return {"valid": not errors, "complete": not errors and not unresolved,
            "adapter_started": len(starts), "adapter_finished": len(finishes),
            "broker_events": len(events), "unresolved": unresolved,
            "errors": errors,
            "scope": "local quiescent adapter and broker; verify broker hash chain separately"}


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("state")
    result = reconcile(p.parse_args().state)
    print(json.dumps(result, indent=2))
    raise SystemExit(0 if result["valid"] else 1)
