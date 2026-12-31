# TRACE Bridge 2 — question lifecycle (release 0.8.0)

Questions remain part of the Living Memex. A note is the original record (an attributed, possibly paraphrased intellectual contribution). A structured lifecycle adds independent, append-only question-state snapshots; it does not edit the note, rewrite old answers, or change the graph's evidence. No automatic closure, dismissal, scheduling, or native model prompting is implemented.

## Actual interfaces

* Existing trace_explore_network mode questions: keyword filtering now searches the current note and structured state, rather than ignoring the query; status/type/blocker/cue filters compose with exact ID and keywords. Scope is owner-private. Review flags and stale links are restricted to selected question IDs. The dedicated trace_list_questions exposes these same filters. limit defaults to 50 (1–100); pass next_after as after with the same filters for the next stable-ID page. This is a live projection, not a frozen snapshot. The existing 1,000 note/graph revision pilot limit still applies; the endpoint refuses rather than pretending the view is complete at capacity. An unstructured note tagged question, prospective, or future research remains discoverable as unstructured, not presumed open or resolved.
* trace_append_question_state: creates (expected_revision: 0) or appends (expected_revision equals latest state revision) a full snapshot. id must match exact pinned original note ID. Supply original only on initial creation: {note:{id,rev}, wording, wording_basis:"verbatim_from_note"|"paraphrase"}. Verbatim requires a literal substring of the pinned note, not proof of what someone said before it was written. A server-observed note author/date and originating write receipt are included when available. Each state records declared author, source, reason, UTC, request receipt, parent, question type, formulation, known and unknown statements, candidate answers, obstacles, reconsideration conditions, evidence and related exact {id,rev} references. The original cannot be edited.
* trace_get_question_state: exact historical read by id and rev or latest if rev omitted, with original-note availability and staleness advisory for newest evidence/related note revisions. It never invents a missing state.
* trace_find_question_cues: a bounded reader (default 6, max 12) that receives an exact incoming note ID/rev and finds structured questions that explicitly pin older evidence/related revisions of that note or are connected by stored graph links. Withdrawn links excluded; graph claims and outdated links are labeled. This is advisory only, not a claim of relevance or a background cue delivery mechanism. It does not update states. A changed origin note is not automatically invalidated.

## State semantics

open, partial, waiting, provisionally_resolved, reframed, reopened, deferred, abandoned, dismissed. Partial requires known and unknown; waiting requires a named structured blocker; provisional resolution requires a candidate answer and pinned evidence. The server rejects silent wording changes; explicit reframing appends a changed formulation while retaining the original. Leaving provisionally resolved, abandoned or dismissed state for another active state requires explicit reopening/reframing. Deferred, abandoned and dismissed are distinct authored decisions with reasons; optional decision_by_declared identifies the decision author (otherwise state author). They are retained in lists and chronology; they are not synonyms for resolution. A reader must independently evaluate the evidence and decide whether a question is still meaningful. No authority is inferred from a human or assistant's declared name.

Question type: empirical, methodological, philosophical, commitment, other. Multiple valid answers can be preserved explicitly; no requirement for a globally optimal answer or a finish date.

Each blocker is an object {code, explanation}. The server derives a proposed reminder type; do not pass the read-only proposed_cue_type field back when appending a revision.

| Blocker code | Proposed reminder type |
| --- | --- |
| insufficient_evidence | new_evidence |
| insufficient_technology | new_capability |
| inadequate_conceptual_framing | alternative_framing |
| missing_person_or_perspective | new_perspective |
| time | time_review |
| multiple_valid_answers | competing_answer |
| other | manual_review |

These mappings support future typed cues; they do not imply that a new technology was detected, a person contacted, a timer activated, or a question solved. Preserve explicit reconsider_when in words. The cue reader surfaces existing references only; later automatic prompting should apply a budget and permit rejection/silence.

## Storage and verification

Migration drizzle/0005_question_states.sql is schema-only, with owner/id/revision primary key and append-only no-update/no-delete/no-replace triggers. The write operation performs a guarded insert and terminal receipt in one D1 batch; start receipt exists before dispatch. Racing writers with the same expected revision cannot both succeed. A denied or conflict attempt leaves a truthful receipt. A terminal failure does not guarantee absence of an effect. Owner and service identity come from existing platform/runtime; individual assistant authorship remains self-declared.

Run node test.mjs and node question-tests.mjs in the original private project checkout. Existing test coverage is preserved (85 checks). The new suite uses a separate real local SQLite file and actual Worker JSON-RPC entrypoint with a D1 shim, two synthetic owners, closes and reopens the database, and exercises 76 checks. Original seed data and existing live records are not included in the sanitized source archive. The source diff against 0.7.1 can be integrated into the sanitized review repository; tests are synthetic. question-test-results.json and question-baseline-results.json are actual local-run outputs. They do not by themselves demonstrate deployed D1 writes or client access.

The website's Living Memex question button uses keyword, status, type and blocker controls, clickable state history and exact original note/receipt access. State creation/updates are presently MCP-only; the page remains a history inspector. The native consumer assistant still needs connector discovery/refresh and, later, an owned runtime pre-turn hook before any proactive cue delivery can be considered automatic.

## Sanitized review and live verification

The public review copy passed 75 pre-existing checks (private snapshot checks omitted) and 76 new question-lifecycle checks after applying the release patch. The private source suite passed 85 + 76. Both are local SQLite-backed tests rather than hosted D1 tests.

Subsequent authenticated production checks confirmed the corrected search filter, the original question associations, a deliberately synthetic question's waiting/dismissed/reopened state revisions and unchanged original note, and an explicit advisory cue from an actual new research record. No automatic cue delivery was implemented. Private records, live receipts and credentials remain excluded.
