# trace-agent-authority
Idea for agent authority tracking 

## TRACE source review — 2026-12-29
This private repository now brings together source for the current Execution History research architecture.

- `python-execution-history/`: Aster's original Python study branch 01, including the standard-library SQLite broker, tests, and recorded changes. Start here to learn the implementation. Run `python3 check.py` in that directory.
- `bridge-worker/`: review copy of live TRACE Memory Bridge 2 release 0.7.1, source commit `167a7b9510734fd698b0721c3c98dbe4146716c5`. Includes durable receipts, initialized recorder identity, owner-scoped notes and revisions, Living Memex graph, searchable execution history and text artifacts. Run `node test.mjs` from that directory with Node supporting node:sqlite.
- `interop-worker/`: review copy of TRACE interoperability source at `e24694370bec2798ac8842bbdae36cfb808f1490`, including transport capture, key-based scoped callers, ledger query, export and verification. Run `node scripts/test-ingress.mjs` and then `python3 scripts/test-export.py` in that directory.
- `native-capture/`: exact v1 and v2 adapter functions recovered from TRACE's immutable source artifacts. v2 names native calls using the declared actor and UTC timestamp, and separately declares a session label.

Privacy: historical memory snapshot contents, private graph seed migration, live receipts, runtime databases, API keys, provider/site configuration and credentials are deliberately left out. The two Worker source files differ from the deployed files only in replaced embedded snapshots; the test suites omit checks of the removed private data. This is a code-review snapshot, **not a deployment package**. Do not replace live stores or run these migrations against live production data. No AI model is being retrained. Caller declarations, authenticated account scope, independent native identity and execution coverage remain distinct. Hosted TRACE source version history remains in its original source repositories.
