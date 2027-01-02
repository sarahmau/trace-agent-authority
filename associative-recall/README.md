# TRACE recall v0.4 candidate — rotating tied matches

Built from sarahmau/trace-agent-authority, research/three-recall-modes,
c712fb502e909fd266852f0dd1cc8ae202f91d03. See BASELINE.md for the
original adapter and recall contract. Use Node 24. No package install required.

## Try it

Run node tests.mjs and node --test rotation-tests.mjs. The first uses a
temporary SQLite database. The second shows how to supply an in-memory adapter.

For a host that already uses associativeTurn, construct once per trusted
recipient, conversation and topic. Supply the same scope on each turn.

```js
import {createRotatingTurn} from './recall.mjs';
const scope = {recipientId, conversationId, topicId};
const next = createRotatingTurn(scope);
const result = await next({
  input, host: {...trustedHost, ...scope}, catalog, incoming
}, receive, api);
```

Keep authorization in the host. The caller must bind the recipient and scope
to authenticated state and provide a scoped adapter. Serialize calls. Discard
the instance on revocation, account change, or session end. To disable rotation,
discard it and call associativeTurn as before. The original entry point is
stateless and unchanged in behavior.

## Selection and limits

Only contextual candidates with identical matched search terms and numerical
scores exchange positions. Prefer unseen revisions, then the least recently
included. Up to 32 distinct ID/revision pairs survive in the instance across
queries. A returned callback advances the list even if its return value is
negative. Throw or reject on failure. This records inclusion only. No usage
or human attention is inferred. Scope errors fail before search. History never
creates a candidate. Exact reads and lexical validation still follow ranking.
A changed contextual anchor may indirectly change proposed analogies.

The score measures lexical overlap. A tie does not establish equal usefulness.
Rotation can displace a useful recurring note, and pools larger than 32 can
starve later candidates after eviction. Keep the default for stable repeat
lookups. No automatic prompt insertion, server deployment or weight updates.

## Local evaluation, January 1, 2027

49 baseline checks and 7 additional tests passed. A separate private replay
used one TRACE search for “recall” (34 hits, 9 exact revisions cached for
replay). Four identical turns with two contextual slots per turn delivered
2 distinct IDs in the original code and 8 with rotation. Both paths used
3 simulated adapter calls per turn. The callback parsed the prompt. It did
not run a language model. This measures coverage on one deliberately tied
query. It does not measure better answers or production latency. Private
records are excluded. The five-record test reproduces the mechanism locally.
