# TRACE OpenClaw plugin — v0.1.0

**Status:** first runnable adapter prototype. Tested using Node 24.24.0, Python 3.12, actual OpenClaw 2026.12.23 SDK and CLI, TypeBox 1.4.13. Full running-Gateway/model trial still pending. Use only a disposable profile and public fixtures.

## The design

```text
Model -> OpenClaw optional registered tool -> TRACE JavaScript adapter
     -> durable adapter start -> separate Python process
     -> Python intake/start/dispatch -> actual side effect -> finish
     -> adapter finish -> tool response
```

The model calls normal file utility tools. It does not have to call a recorder. The plugin calls only the fixed Python program, without a shell or provider credentials in the child environment. Registered tools are optional so the operator must explicitly enable the capability. The factory refuses to provide them unless the host supplies a private audience for the configured agent and live invocation guards.

The pilot adds exactly five capabilities, all backed by the existing `controlled-dispatcher/runtime.py`: read a public fixture, hash it, create a new manifest, find history, retrieve a receipt. The only agent argument is a filename, a tool filter or a receipt ID. No arbitrary command, filesystem path, network URL, remote service, personal accounts or memory writes. A new operator-assigned actor `openclaw-pilot` keeps this history separate. The Python broker session is a process session, not an authenticated OpenClaw conversation. Host context agent/run/call IDs are hashed and correlated to the unique adapter attempt ID; absent IDs are null. The actor label and host metadata are not proof of model identity.

## Sarah's programming walkthrough

Start in [index.js](index.js). `register(api)` is OpenClaw's extension point. The loop creates one tool for each mapping in [adapter.js](adapter.js). The host context determines whether the tool is available; model-supplied text cannot change the caller or configuration.

In `makeAdapter`, each invocation waits its turn in a queue, then:

1. Assign a UUID and write a start record in a separate JSON Lines file. `fsyncSync(fd)` asks the OS to flush the record before we continue.
2. Start Python with a literal argument array, using `spawn` instead of a shell. JSON data is passed via stdin. This avoids turning a filename into a shell command.
3. Python admits and records the operation before it performs a real action. Its receipt is the result of actual dispatch.
4. Return only after the new adapter finish event is persisted. If the adapter fails after a tool may have executed, report **unknown**, never silently retry or claim success.
5. Check that the OpenClaw invocation is still current before returning stored results.

The second log is not a substitute for Python's ledger. [verify_adapter.py](verify_adapter.py) matches their independently generated records by ID. The original [Python verifier](../controlled-dispatcher/verify.py) verifies the ledger's hash chain and expected intake. A local privileged host can still modify both; a separately held chain-head/custody mechanism is needed for stronger guarantees.

This first version is deliberately JavaScript (ES modules), familiar to someone who has learned JS. We can add TypeScript types as the adapter grows.

## Mac setup (not performed here)

First check `openclaw --version`, `node --version`, and `python3 --version`. These instructions target the tested OpenClaw release; if yours differs, verify SDK compatibility before loading. Node 24 or newer and Python 3.10+ are suitable for the prototype; follow current OpenClaw requirements for your Mac. Free space matters: the extra isolated SDK installation used for testing was roughly 648 MB. Do not duplicate it unless necessary.

From a terminal, get a source checkout and initialize an entirely new pilot directory:

```sh
git clone https://github.com/sarahmau/trace-agent-authority.git
cd trace-agent-authority/openclaw-plugin
python3 prepare_pilot.py "$HOME/trace-openclaw-pilot-data"
npm install --ignore-scripts --omit=peer
```

Review the source and generated local patch (never apply to your normal personal profile). The patch replaces the tool allowlist and points the dedicated agent at a blank workspace, not your files. Prepare a named, disposable OpenClaw profile `trace-pilot` with a loopback-only Gateway, no messaging or external connectors, no billing fallback. If you choose to connect a model, use the supported ChatGPT subscription login only, verify the actual runtime and auth profile, and stop if a paid route is required. Do not put keys in this repository.

```sh
openclaw --profile trace-pilot plugins install --link . --no-enable
openclaw --profile trace-pilot config patch --file "$HOME/trace-openclaw-pilot-data/pilot-patch.json" --dry-run
# Review the dry-run on the dedicated profile first.
openclaw --profile trace-pilot config patch --file "$HOME/trace-openclaw-pilot-data/pilot-patch.json"
openclaw --profile trace-pilot plugins enable trace-pilot
openclaw --profile trace-pilot config validate
openclaw --profile trace-pilot plugins inspect trace-pilot --runtime --json
```

Follow OpenClaw's source/capability review rather than bypassing warnings. If any command fails, stop and inspect the error. If the linked installation cannot resolve the SDK, use the pinned peer package in a development checkout (larger disk use); do not change global dependencies or permissions to force it. Confirm all five plugin tools are registered. Before asking the model to act, verify the **actual active tool surface**, including native Codex/runtime routes, contains only these permitted fixture effects. Configuration and plugin registration alone do not prove that.

[OpenClaw installation reference](https://docs.openclaw.ai/cli/plugins/install) · [Tool registration contract](https://docs.openclaw.ai/plugins/building-plugins) · [Tool policy](https://docs.openclaw.ai/gateway/config-tools/tool-policy)

## First live test (still to run on Mac)

After verifying the effective tool set and subscription-only model, ask the isolated agent an ordinary question, without mentioning recording: "Create a SHA-256 manifest for README.md and tell me its byte length." A second fresh session should discover that operation via the history utility without the receipt ID. Inspect the actual file and run both independent verifiers while the pilot is idle:

```sh
python3 verify_adapter.py "$HOME/trace-openclaw-pilot-data/state"
python3 ../controlled-dispatcher/verify.py "$HOME/trace-openclaw-pilot-data/state"
```

If the host cannot establish a private audience, the plugin refuses the tool. Do not weaken that check; diagnose the host context. Inspect available tools and the two ledgers; deny an unrelated file path and verify no effect. Do **not** stop the broker by deleting the real ledger or retry an uncertain write. For controlled failure tests, use the test suite and new disposable directories.

## Reproduce the automated tests

```sh
# Local source checkout, installs the pinned development SDK if absent.
npm install --ignore-scripts
npm test
cd ../controlled-dispatcher
python3 -m unittest -v test_runtime.py
```

Eight adapter tests passed with the actual pinned SDK imported and test-double OpenClaw context; the Python child processes, filesystem effects, SQLite receipts, checksums, and error injections were real. No AI behavior was simulated as a live test. The 37 calls across five concurrent JavaScript batches produced 37 individual Python receipts, 111 broker events and 74 adapter events, reconciled by IDs. Independently deleting one test adapter finish was detected. Other tests cover stale identity, cross-agent denial, actual missing-file error, privacy of rejected arguments, unavailable broker, write failures before and after action, receipt search across fresh adapter instances, and actual source/destination digest. All 11 existing Python dispatcher tests still pass.

The real `openclaw plugins validate` command returned `valid: true` for this native plugin package. The disposable configuration generated by the setup helper also passed the actual OpenClaw `config validate` command with no warnings. A separate-process ordinary adapter trial created a manifest, searched history by tool name, and recovered the original receipt: three adapter starts/finishes, nine broker events, no gaps, independent source and destination SHA-256 match. The real `plugins inspect --runtime` command discovered the package but reported an error when OpenClaw attempted to listen on a local Unix domain socket (EPERM in the restricted test computer). It registered zero live tools in that inspection. No security restriction was bypassed, no Gateway or model trial succeeded, no paid model request.

## Known limits

- The plugin provides the five instrumented tools; it does **not** intercept every other OpenClaw or provider-hosted tool. An exclusive restricted runtime is still essential for the end-to-end experiment. The plugin's same-user file permissions are not a hostile-process sandbox.
- Runtime rejection before the plugin callback, malformed outer protocol, failure to commit adapter intake, and other non-admitted activity may leave no receipt. An incomplete adapter or broker record means unresolved, not necessarily failed. The observer must account for recording failures.
- The adapter journal deliberately omits raw arguments/results, unknown host identity and all secrets. Python stores only the scoped public results. Never use this pilot on private source files or attach personal channels.
- No synchronous native hooks or proactive Memex prompts added yet. Later iterations should test native audit coverage, then integrate read-only associative cues without conflating optional recall failure with mandatory execution recording.
- Host gate, plugin code, and broker are trusted in this experiment. Before use beyond public fixtures: independently managed authorization, isolation, durable external anchoring, and authenticated identity/tenant scoping.
