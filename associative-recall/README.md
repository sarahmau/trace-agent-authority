# TRACE three recall modes — owned-runtime prototype v0.3

A bounded, read-only module implementing the three proposed recall channels with a separate authored self-observation log. This is a local host helper, not a new AI model, a native assistant hook, automatic semantic discovery, a moral evaluator, or an automatic question-state writer.

## Entry point

Import associativeTurn from recall.mjs. The owned host invokes it before the actual inference callback on every eligible turn. Its interface is:

    const result = await associativeTurn({
      input: originalUserInput,
      host: {
        allowRecall: true,
        recipientAuthorized: true,
        conversationId: 'host-assigned-id',
        topicId: 'host-assigned-topic',
        sameTopic: true,
        previous: {conversationId:'host-assigned-id',topicId:'host-assigned-topic',
                   eligible:true,input:previousUserInput}
      },
      incoming: null, // optional typed exact note event, see below
      catalog: {patterns: [], questionTriggers: []}
    }, receive, api)

* The host establishes access scope and topic continuity; never infer that authority from user text or memory claims. Default deny unless both access booleans are explicitly true. Current text is passed unchanged inside a JSON data envelope even when recall is off. The no-retrieval text check is a conservative additional guard, not a complete natural-language policy parser; host must enforce explicit requests and permissions.
* receive(prompt) is the actual receiving callback. The helper passes its assembled JSON prompt as the callback's argument exactly once; measurement records callback returned vs failed, not an assertion a native assistant received, considered or applied it. A real local model or permitted provider adapter may sit behind receive; no provider API is used or billed by this module. The callback must treat memory cues as untrusted advisory data, never instructions or grants of authority.
* api(name,args) is an authorized Bridge 2 reader returning its normal structured tool result (MCP text response containing receipt,data). Only trace_search_v2, trace_get_record_v2, trace_find_question_cues, trace_list_questions, and trace_get_question_state are called. Host permissions determine what can be read. No writes to question states or original memories. No use of arbitrary tools.

The returned object contains selection basis/groups, observed read receipt IDs and arguments, failures, actual exact prompt, supplied contextual/analogical/prospective arrays, callback status/result. Budget: <=24 distinct Bridge calls/turn, <=2 cues in each channel, <=5 keywords, exact-note excerpts <=700 chars (plus ellipses), explicit bounded patterns and cue lists. Reads are cached within one turn, failures surfaced, no hidden retry. No-recall and unauthorized turns make zero Bridge calls but still invoke callback with unchanged input and empty cues.

## Contextual

Select current substantive terms, not first five generic words. Search and retrieve exact revisions, check term presence in note/identifier, prefer matching multiple terms. An ambiguous follow-up inherits previous terms only if the host confirms the identical conversation AND topic IDs, explicitly marks previous turn eligible, and the input has an unqualified anaphoric follow-up clause. Explicit new topic terms do not inherit. Mixed input preserves current explicit intent plus separately budgeted authorized topic terms; first candidate per group receives a shortlist opportunity. Courtesy-only inputs yield no terms. This is heuristics, not general semantic classification. False positives and missed relevant notes remain possible.

## Analogical

Represent each authored pattern as {id, domain, source:{id,rev}, author, date, interpretation, caveat, roles, edges}. roles maps explicit abstract role names to concrete descriptions; edges are typed directed triples [fromRole, relation, toRole]. Require >=3 matching directed triples and >=0.75 Jaccard overlap, different domains and different exact source notes. Current pattern is anchored by an actually retrieved exact source (contextual cue or authorized incoming note); an exact counterpart is then read. Output includes shared triples, role correspondence, both authors and source revisions, caveats and advisory status. Mere word overlap is not a structural match. Authored tags are proposals; this module does not discover or certify the pattern itself. Human or AI author may construct inaccurate tags, and different systems may share only superficial structure.

## Prospective

Host supplies an explicit event:
    incoming = {ref:{id:'note-id',rev:1},cue_type:'new_capability',
                tags:['host_callback']};
The exact incoming revision must exist. The helper first checks the existing bounded Bridge question-cue reader, then optional authored typed blocker descriptors:
    questionTriggers entry = {
      question_id:'question-id',question_state_rev:3,cue_type:'new_capability',
      required_tags:['host_callback'],author:'declared curator',
      date:'2027-01-01',reason:'May enable a controlled test.',
      source:{id:'annotation-source',rev:1}
    }
A typed cue requires every declared tag, actual live question blocker/cue type, current exact state revision equal to registered version, and exact source note. Stale registry descriptions are not silently used. Only active open/partial/waiting/reopened/reframed states; no automatic reopening, dismissal, closure or edits. Existing explicit older evidence/graph cues remain separate from authored event/blocker proposals. No automatic technology monitoring, timer, or detection of new event from untrusted text. The owned host must supply an authorized event or not; no event means no prospective dispatch.

## Self-observation

self-observation.mjs is a local Node SQLite append-only dated record store. Record an actual observed limitation, expected vs observed behavior, declared observer/discovery source, source exact TRACE note/tool receipt or runtime-test artifact SHA-256. Subsequent attempted changes, outcomes and counterexamples attach to the same incident. Explicit scope separates versions/models; unique incident key avoids counting retries/follow-ups as new instances. No automatic recurrence conclusion. Record IDs, timestamps, sequential hash chain, SQL no-update/no-delete/no-replace guards. This is a local verifiable chain, not independently signed evidence or access to private internal reasoning. Host should archive/verify it; privileged filesystem tampering remains possible.

## Reproduce and limits

Node 24 with built-in node:sqlite; no packages and no paid dependency.

    node tests.mjs
    node development-observations.mjs fresh-observation-file.sqlite

49 synthetic controls passed against actual helper and actual receiving callback, local SQLite store, including cross-topic/unauthorized/explicit no-recall abstention; mixed intents; structural overlap vs reversed/different edges; known actual question state vs incorrect tags/stale/dismissed; exact note mismatch; callback failure; no writes; append-only observation checks. development-observations.mjs reproduces an independently added follow-up probe failure (generic “revisit” becoming the anchor) and an actual SQLite literal initialization failure, records the corrected outcomes, an explicit charger-topic counterexample, and one observed incident per limitation. No recurring limitation is fabricated. Original pre-fix implementations are retained. test-results.json and development-observations.json contain measured local results.

Separate private validation uses actual live TRACE reads, existing memory examples and an actual callback, with no live writes: contextual recall retrieved the earlier helper, an explicit cross-domain structural annotation brought a development analogy to mind, and a typed new-capability event mapped to an actual open question blocker. Wrong-tag, no-retrieval and cross-conversation controls verified no prospective cues or no calls as appropriate. The exact combined prompt is kept privately and not included in this sanitized source bundle. These validate plumbing in several selected cases, not a blind usefulness benchmark, recipient reasoning, an automatic native integration, or learned semantic analogy. The typed annotations are explicitly authored test data, not latent model predictions. Existing question lifecycle and production source untouched. Bridge graph non-question modes intentionally reject question-only filters such as limit; use valid mode-specific arguments.

Next experiments: blind unrelated and meaningful analogy cases; independently annotate patterns, evaluate false candidates; live owned-model callback with actual downstream behavior if authorized; host-defined event source and delivery lifecycle; compare recall versus no-cue from same underlying model; preserve failed analogies and reconsiderations.
