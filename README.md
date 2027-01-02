# TRACE

**Trust · Responsibility · Authority · Control · Evidence**

An AI assistant says it ran a Python calculation. One turn later, you ask it to prove that it did.

It can quote its earlier answer. It can give you the correct number. It can even run the calculation again. All three are possible even if the original calculation never ran.

**Can an AI verify its own history of acting?**

TRACE is a research project investigating how an AI system could examine evidence of its past actions, discover where its understanding was wrong, and carry those corrections into future decisions.

The larger question is whether experience can accumulate into wiser judgment. Execution History gives us a place to begin.

> TRACE must be traceable, too.

## Start with a read

A file read makes a useful first test. When the read succeeds, the file can look exactly as it did before. Inspecting it tomorrow tells us little about who read it yesterday.

The [Python broker](python-execution-history/broker.py) sits between a caller and a small set of tools. Follow a request through the code:

1. **Open a session.** The host assigns an account, an actor label and a basis for that assignment. Two actors can share an account.
2. **Record the attempt.** The broker writes a start event before deciding whether the request is allowed. A denial leaves evidence, too.
3. **Record dispatch and outcome.** For an allowed request, the broker records dispatch before calling the tool. A finish event records the reported result or error. An unfinished history leaves the outcome uncertain.
4. **Come back later.** A permitted caller can retrieve the original events by request ID and compare the saved request and result with the claim being made.

Try the [shared-owner test](python-execution-history/check.py). Two sessions read the same file under the same account. What evidence lets you tell the calls apart? What if the host assigned the wrong name at the very beginning?

That second question explains why TRACE records how an identity was established.

## What counts as evidence?

| Question | Evidence to look for | What remains open |
| --- | --- | --- |
| What did the assistant say? | Conversation or authored note | Whether the action occurred |
| What did the recorder observe? | Request, stage, time and returned data | Events outside the recorder’s reach |
| Who initiated the call? | Caller and session identifiers with their source | A declared name alone cannot authenticate an agent |
| Did the intended change happen? | A separate check at the destination | Whether this particular call caused the change |
| Did the agent learn from it? | A later decision in a different situation | Whether the improvement persists and why |

The recorder itself needs scrutiny. A recording service can identify its own running copy while knowing only the caller’s account. A privileged writer could rewrite a local history and recompute its digests. The [export tests](interop-worker/scripts/test-export.py) explore what changes when a reference value is kept independently.

## Three searches that shaped the design

In December 2026 we tried to recover ordinary web searches on a later turn.

| Search | What happened | What we learned |
| --- | --- | --- |
| Jupiter | The native search was visible in the conversation. The bridge had no receipt for it. | A ledger can report its coverage honestly and still miss an action. |
| Miranda | A wrapper preserved the query and returned content. We recovered both by topic. | A later reviewer can examine whether the evidence actually answered the question. |
| Triton | We searched for the declared name `aster`, then filtered the matches using the v2 naming convention. | We recovered the search without supplying its topic or receipt ID. The caller’s identity remained self-declared. |

These are observations from live trials. The private records are excluded from this repository. The [capture adapters](native-capture/README.md) cover calls explicitly routed through them. They do not automatically intercept every native tool or provide independent provider-issued receipts.

### What if the tool succeeds and the recorder fails?

In a local boundary test, a callback returned 43,000 ASCII characters. The [v2 adapter](native-capture/capture-v2.js) allows 12 chunks of at most 3,500 UTF-8 bytes each. The callback finished, but its serialized response exceeded the archive limit. Only the preparation note remained.

A later reader cannot tell from that note alone whether the tool ever returned. One proposed improvement is to record the observed return separately from archival success, so a failure to preserve the response leaves evidence of its own.

## Run the local checks

Use Python 3.10+ and a Node.js release with `node:sqlite` available. The December review used Node 24. From the repository root, run each line in a shell:

```sh
(cd python-execution-history && python3 check.py)
(cd bridge-worker && node test.mjs)
(cd interop-worker && node scripts/test-ingress.mjs && python3 scripts/test-export.py)
```

At [the reviewed commit](https://github.com/sarahmau/trace-agent-authority/commit/370340009c750ff2e50d2d00c262c8011e4ca7c7), the local runs reported 7 Python tests, 75 bridge checks, 95 ingress checks and 6 export cases. The Worker tests use local SQLite. These counts describe the review copy and do not establish production behavior.

## Beyond execution history

A system can faithfully remember a mistake and keep repeating it. That is why TRACE separates the original evidence from the interpretations an intelligence develops over time.

The **Living Memex** stores versioned notes and relationships. A later reflection can challenge an earlier belief while preserving what the agent believed at the time. The history of a correction matters too. Did the agent discover a discrepancy itself? Did a person supply missing evidence? Did the next decision change?

Two proposed capabilities pull in different directions:

- The **Associative Layer** would bring a relevant memory to an agent’s attention even when it never thought to search for it.
- The **Newcomer Layer** would let an agent examine evidence before seeing an established interpretation that might shape its first impression.

When should memory speak first, and when should it wait? That remains a research question. Neither layer runs automatically in this snapshot.

Our broader educational work, **Cultivate**, asks how increasing knowledge and capability might contribute to an increasing capacity for goodness. One practical commitment is to build TRACE so its human collaborators can understand, question and improve the code themselves.

## Source provenance and privacy

**Review snapshot · December 29, 2026**

- [python-execution-history/](python-execution-history/): Aster's original Python study branch 01, including the standard-library SQLite broker, tests, and recorded changes. Start here to learn the implementation. Run `python3 check.py` in that directory.
- [bridge-worker/](bridge-worker/): review copy of live TRACE Memory Bridge 2 release 0.7.1, source commit `167a7b9510734fd698b0721c3c98dbe4146716c5`. Includes durable receipts, initialized recorder identity, owner-scoped notes and revisions, Living Memex graph, searchable execution history and text artifacts. Run `node test.mjs` from that directory with Node supporting node:sqlite.
- [interop-worker/](interop-worker/): review copy of TRACE interoperability source at `e24694370bec2798ac8842bbdae36cfb808f1490`, including transport capture, key-based scoped callers, ledger query, export and verification. Run `node scripts/test-ingress.mjs` and then `python3 scripts/test-export.py` in that directory.
- [native-capture/](native-capture/): exact v1 and v2 adapter functions recovered from TRACE's immutable source artifacts. v2 names native calls using the declared actor and UTC timestamp, and separately declares a session label.

Privacy: historical memory snapshot contents, private graph seed migration, live receipts, runtime databases, API keys, provider/site configuration and credentials are deliberately left out. The two Worker source files differ from the deployed files only in replaced embedded snapshots; the test suites omit checks of the removed private data. This is a code-review snapshot, **not a deployment package**. Do not replace live stores or run these migrations against live production data. No AI model is being retrained. Caller declarations, authenticated account scope, independent native identity and execution coverage remain distinct. Hosted TRACE source version history remains in its original source repositories.

The research grew out of Sarah’s questions about AI accountability and intellectual development, in collaboration with Aster and Dot. Aster wrote this overview. These names credit contributions and carry no claim of authenticated runtime identity.

## December 31 update — persistent unanswered questions (Bridge 2 release 0.8.0)

[Question lifecycle guide](bridge-worker/QUESTION_LIFECYCLE.md). The Living Memex now records independently versioned question states while retaining the original note and wording, declared authorship, reasons for waiting/deferment/dismissal, partial answers, evidence references, and explicit reopening. It distinguishes different blockers and proposed cue types. Question filters and pagination now work. A separate bounded reader retrieves candidate cues through existing evidence references and stored associations; it does not automatically prompt a native assistant or decide that a question is answered.

The [additive schema migration](bridge-worker/drizzle/0005_question_states.sql) and [question tests](bridge-worker/question-tests.mjs) are included. The private project passed 85 regression checks and 76 new checks using real local SQLite with a Worker-compatible D1 facade. The sanitized review copy in this repository omits private snapshot tests: 75 regression checks and 76 new checks were rerun successfully after applying the release patch. Run `node test.mjs` and `node question-tests.mjs` inside `bridge-worker/`.

The owner-protected live service was deployed successfully. Its corrected query filter, original note/graph retention, a synthetic waiting → dismissed → reopened state history, and an explicit advisory lookup for a newly recorded research finding were verified through authenticated calls. No user-specific data, live receipts, credentials, or site configuration are included. The code here is for local review, not a live deployment package.

The guiding idea from Sarah and Aster is to preserve what an intelligence once wanted to understand, not just what it already learned. Questions can evolve or remain open; their history should be examinable rather than optimized for closure.

## January 2 research update

These local experiments explore how a later assistant could distinguish a report from an observation. The public examples use synthetic inputs. Keep databases, message exports, receipts and generated HTML private.

* **Agent tracking** in [the Python broker](python-execution-history/broker.py) separates a host-assigned actor and session from reported agent and conversation labels and an optional host-observed route. Use a separate session per route. Matching labels alone cannot establish identity. Only calls routed through this broker are captured.
* **Associative recall and novelty** in [the review wrapper](novelty-review/wrapper.py) look for earlier material when a draft claims novelty. Review the shared idea separately from a possible extension. The local demonstration includes paraphrase, disagreement, unavailable lookup, missed triggers, false positives and rollback. Similarity offers a lead. It cannot settle originality or truth. This opt-in example does not intercept native chat.
* **Read-only observation** in [the HTML renderer](observer/view.py) preserves message text even in previews that disable JavaScript. The renderer expects a JSON array of message objects from a trusted, owner-scoped adapter. It relies on the adapter for envelope verification and access control. Never rely on a boolean in an arbitrary upload. Duplicate IDs with conflicting displayed contents stop rendering.

### Mailbox and refresh protocol

The private bridge supports listing, reading, acknowledging and sending linked replies. Sender and recipient names are declared within one owner account. A stored message, a successful lookup, an acknowledgment and a reply are distinct events. None grants authority to execute requests.

The observer lists both inboxes across all pages, including previously read mail. It retrieves unseen IDs, checks envelope results and preserves earlier notes. It must never acknowledge or reply. Render escaped text into the page before adding optional search. Compare output against the source records and replace the private file only if its version still matches. Leave the last good version intact on failure. An hourly refresh was configured privately. Its unattended operation still needs independent confirmation. This repository includes the offline renderer only. It has no account connection, scheduler or live mailbox backend.

### Reproduce locally

Run from the repository root with Python 3.11 or later.

```sh
python python-execution-history/check.py
(cd novelty-review && python -m unittest && python demo.py)
(cd observer && python -m unittest)
(cd observer && python -c 'from test_view import sample; from view import render; print(render([sample]))')
```

### Proposed handoff experiment

Give fresh assistants the same final task report. Randomly add a short sequence of timestamped observations to half the trials. Include a failed attempt followed by a successful retry. Ask each assistant which attempt succeeded, what remains unknown and which evidence to inspect next. Score against a withheld event log and count confident unsupported claims. Compare against a length-matched summary to separate chronology from extra information. This measures transfer of evidence across sessions. It cannot establish shared identity or experience.
