# TRACE 008 — mandatory per-call dispatcher (Python pilot)

**Status:** working standalone prototype, December 29, 2026. Not installed in any consumer assistant's native dispatcher. Extends the ideas in `python-execution-history/` without changing that earlier study or the hosted bridges.

## Why this change?

An optional recorder misses ordinary work whenever the assistant forgets it. Even one code execution batch may contain many actual tool requests. The host, not the model, should assign each request an identity and record it before deciding whether it may run.

This small implementation offers five capabilities: read or hash an approved public file, create a digest manifest, find prior execution history, and inspect a receipt. No general shell, arbitrary file path, network tool or Python evaluator is exposed by the request interface. Every admitted item in a JSON array goes through one dispatcher. A batch is serial, not a claim of concurrent execution.

## Read the Python in this order

1. `canonical()` and `digest()`: turn dictionaries into an agreed sequence of bytes and compute SHA-256. This is a specified Python JSON representation, not a claim of cross-language RFC 8785 canonicalization.
2. `Runtime.__init__()`: the trusted launcher assigns an actor and a new session UUID, opens two SQLite databases. The caller's JSON cannot choose its actor, session, or directory.
3. `batch()`: assign one batch ID and a separate request ID and position for *each* item. Commit all expected items to an intake journal before any operation. This is the population against which the ledger can be checked.
4. `dispatch()`: save a start event, validate the request, commit a dispatch event, call the selected function, then commit a finish event before returning a result. Do not execute if the initial receipt cannot be stored.
5. `execute()`: actual ordinary work, not logging. Reads real bytes; creates a digest file using exclusive creation (`"x"`) so the second creation cannot overwrite the first.
6. `fault()`: record recorder failures in the separate intake database. If the finish write fails, the effect may already exist. Return unknown and stop the rest of the batch rather than retrying blindly. If both databases fail, the program cannot promise a durable receipt.
7. `find_history` / `get_receipt`: read earlier activity for the host's same actor. A missed terminal is unknown; an empty history result is not proof an outside action never happened.
8. `verify.py`: independently implements serialization and chain verification, matches intake IDs in both directions, checks batch positions, stage order, actor/session, and result digests. `valid` means structurally consistent; `complete` means every admitted request also has a terminal event. A valid history may still have gaps.

```
JSON requests -> intake journal (one ID per item)
                         |
                         v
                  trusted dispatcher
             start -> validate -> dispatch
                         |
                    approved tool
                         |
                   finish -> response
                         |
                inspect and reconcile
```

## Reproduce locally

Python 3.10+; standard library only. From this folder:

```sh
python -m unittest -v test_runtime.py
mkdir -p demo-public
cp ../README.md demo-public/README.md
cp ../python-execution-history/broker.py demo-public/broker.py
cp ../python-execution-history/check.py demo-public/check.py
printf '%s' '[{"tool":"save_manifest","argument":"README.md"},{"tool":"hash_public_file","argument":"broker.py"}]' |
  python runtime.py --state demo-state --public demo-public --actor dot
# New process, no receipt ID supplied:
printf '%s' '[{"tool":"find_history","argument":"save_manifest"}]' |
  python runtime.py --state demo-state --public demo-public --actor dot
python verify.py demo-state
# Compare the manifest with the actual source independently:
python -c "import hashlib,pathlib; p=pathlib.Path('demo-public/README.md'); print(hashlib.sha256(p.read_bytes()).hexdigest()); print(pathlib.Path('demo-state/README.md.sha256').read_text())"
```

Choose a new state directory for a new independent trial. Reusing one preserves old history and causes a repeated manifest creation to fail safely. Do not commit state, copied private files, receipts or credentials.

## Observed results

Eleven unit tests passed on Python 3.12. Included:

- 37 actual local file-hash operations across five batches: 37 distinct intake IDs, 111 ledger events, 37 completed calls. This is a controlled regression test, not a recovered transcript of an earlier assistant run.
- Exact public-file read, real manifest creation, duplicate-create error, missing file error, out-of-scope path denial, malformed/identity-injection denial. Denied raw values were deliberately not persisted.
- Separate runtime sessions found an earlier action without an ID; another host-assigned actor could not find or read it.
- Real SQLite write failures at intake, start, dispatch and finish (injected using database triggers); before-dispatch failures prevented creation; a finish failure after creation left an unknown result and stopped the batch.
- A real child process exited immediately after file creation, leaving a durable start/dispatch with no terminal. The next session found the pending history.
- A large byte payload was returned exactly; ordinary updates and duplicate replacement were blocked; privileged ledger mutation detected against a prior hash.

Ordinary-task trial: the current assistant selected a batch of normal public-repository file tools and sent only their tool names and approved arguments, with no explicit recording command. The runtime created two real SHA-256 manifests, then a separate process found both earlier operations by tool name alone. A further process read both receipts. Independent `sha256sum`, source lengths, and actual destination contents matched. Six admitted calls, eighteen events, three batches, all terminal statuses returned; no unmatched IDs. Actual input files were fetched from the public repository at a fixed commit and Git blob hashes were verified. This is a real current-assistant client and process-restart trial, **not** a blinded fresh-model experiment. An attempt to use the signed-in Codex CLI as a separate model client failed to initialize with a read-only filesystem error; no model response was returned. No paid API call or alternative model was used.

## Coverage, privacy, trust

- Covers only the five operations admitted through this interface, including permitted readback operations and individual items in a batch. Host must own the sole tool dispatch path, and model must not have direct access to the OS, SQLite files, or implementation. This CLI alone does not sandbox a hostile same-user process; the host is trusted. The tests run locally, not in an independently administered server.
- Attribution is host-assigned per process, not authenticated provider/model identity. An actor label is only meaningful if a trusted launcher controls it. The same actor's historical sessions are searchable. No model private reasoning is collected.
- Approved filenames and arguments are stored; arbitrary malformed and denied values are omitted to avoid copying secrets. The only input files should be explicitly public and reviewed. Exact approved bytes/returned JSON are retained within size limits. No raw provider traffic is captured. Rejected/oversized envelopes and failures prior to successful intake may not be durably recorded. History filters may omit unknown tool names; the unfiltered search includes them.
- Intake and ledger are separate files but share a host and may fail together. Local append-only triggers and hash chains detect some modification after recording. They do not stop privileged rewriting or establish independent custody. An external trusted chain-head anchor would improve deletion detection. `verify.py` checks quiescent databases; it is not a distributed snapshot protocol.
- Tool return is distinct from verified real-world outcome. Actual file inspection is stronger than reading its receipt again; arbitrary destination truth and causal model identity are not proven.

## Closest native integration available

OpenAI's [Codex hooks documentation](https://learn.chatgpt.com/docs/hooks) describes lifecycle hooks for local shell, file edits, MCP, and other supported local functions, including individual code-mode MCP calls. It also says hosted web search and some specialized routes are excluded; personal accounts do not get enterprise managed cloud hooks for dots; hook error/timeout can fail open. Local/user/project plugins require trusted hook setup. Therefore installing an optional skill or MCP tool cannot guarantee universal recording of consumer assistants' native calls. A trusted local Codex hook pilot is a useful next step for coverage measurement, not a demonstrated full enforcement boundary. An owned developer-API or local-model runtime can route its declared functions through this dispatcher; provider-hosted tools and any non-dispatched operations require independent instrumentation. No API key is required for the Python demonstration.

Next: connect a genuinely fresh model to the restricted request/response interface, record independently witnessed destination operations, and compare the full expected request population. An external agent-facing service would also need authentication, access controls, isolation, retention, and independently anchored receipts before use on private data.
