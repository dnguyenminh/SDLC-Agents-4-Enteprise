/**
 * SA4E-445 FIX (UAT 2026-11-30) + PHẦN 9 (CC4) — the COMPACTION TRIP publisher.
 *
 * THE LIVE DEFECT (tab `e42bc83f-9160`, "verify backend src"): the neutral
 * `✓ context-checkpoint` block is published by the guard at TRIP time, but the
 * `context-compaction` block used to be published by the worker work loop at
 * the NEXT PROMPT BUILD (`maybeCompactForHeadroom`). When the 70% brake
 * tripped in the LAST turn (the synthesis turn) there was no next prompt to
 * build — so the user saw a checkpoint with NOTHING after it.
 *
 * THE CONTRACT:
 *   - the compaction block is a CONSEQUENCE of a headroom trip: it is published
 *     the moment the loop OBSERVES the trip (ONE block per trip), never "at
 *     the next prompt";
 *   - the prompt injection stays a SEPARATE concern (the digest must reach
 *     the next prompt even when the block was already published);
 *   - the trip metadata must survive an EMPTY turn (a brake often produces no
 *     output at all — dropping it hid the trip from the publisher).
 *
 * SA4E-445 PHẦN 9 (CC4) — THE DIGEST IS LLM-BASED: computed ONCE per trip
 * (LLM, then the heuristic fail-open) and cached on the state.
 *
 * SA4E-445 fix #8: injects ROLE BOUNDARIES (hard constraints from agent persona
 * digest) into the compaction digest to preserve CANNOT do / MUST / NEVER
 * across compaction cycles.
 *
 * (The block BUILDER lives in worker-context-compaction-block.ts.)
 *
 * Main entry point — re-exports from sub-modules.
 */
export {
  MAX_COMPACTION_CHARS, buildWorkerCompactionBlock, compactionHeader, offloadThinkingToTempKb,
} from './worker-context-compaction-block.js';

export {
  compactionReason, isCompactionTripFor, isHeadroomTrip, needsCompactionForTurn, noteHeadroomTrip,
} from './worker-compaction-trip.js';

export {
  compactionContext, tripsOf,
} from './worker-context-compaction-context.js';

export {
  digestFor, digestOf,
} from './worker-context-compaction-digest.js';

export {
  countersOf, deltaOf, writeTripMetrics,
} from './worker-context-compaction-metrics.js';

export {
  publishTripCompaction, maybeCompactForHeadroom,
} from './worker-context-compaction-publish.js';