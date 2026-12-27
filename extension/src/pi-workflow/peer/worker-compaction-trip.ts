/**
 * SA4E-445 Vòng 6.2 (HM1) — the COMPACTION TRIP predicates.
 *
 * THE P0 (measured by the SM on the live run): the compaction block + the
 * digest were published ONLY for a `TOKEN_HEADROOM_REACHED` trip, and the
 * publish happened INSIDE the continuation loop — a trip in the FIRST turn
 * never reached it (the loop does not run for a hard stop) ⇒ NO worker ever
 * received a digest. A CUT turn (`aborted` / `length`) carries the SAME
 * eviction risk: its reasoning is about to be evicted and nothing else
 * holds it.
 *
 * THE PREDICATES:
 *   - `isHeadroomTrip` — the 70% context brake (the historical contract);
 *   - `needsCompactionForTurn` — the brake OR a cut turn with thinking;
 *   - `compactionReason` — the canonical reason of the user-facing event;
 *   - `noteHeadroomTrip` — the trip COUNTER (a cut turn counts too, so the
 *     cached digest of the PREVIOUS trip is never reused).
 *
 * (Split out of worker-context-compaction.ts — one concern per file.)
 */
import { usableFromNCtx } from '../../pi-agent/proportional-budget.js';
import { isHeadroomStop } from './worker-work-loop-policy.js';
import { CONTEXT_TIER_16K, exceedsWindowTier } from '../session-host/window-scaling-policy.js';
import type { WorkerLoopState, WorkerTurnResult } from './worker-work-loop-types.js';

/** The canonical reason of a context-brake trip. */
export const HEADROOM_TRIP_REASON = 'TOKEN_HEADROOM_REACHED';
/** The canonical reason of a cut-turn trip (the thinking budget). */
export const THINKING_BUDGET_TRIP_REASON = 'THINKING_BUDGET_COMPACT';

/** True when the turn was stopped by the 70% token-headroom brake. */
export function isHeadroomTrip(result: WorkerTurnResult | undefined): boolean {
  return isHeadroomStop(result ?? {});
}

/**
 * SA4E-445 Vòng 6.2 (HM1) — TRUE when the CURRENT turn must be compacted.
 *
 * TWO causes: the 70% token-headroom brake, or a CUT turn (`aborted` /
 * `length`) that left real thinking behind (the reasoning is about to be
 * evicted — the digest is the only thing that can carry it forward).
 *
 * SA4E-445 Vòng 6.2 (TA fix F6): there is ONE predicate — this function
 * DELEGATES to `isCompactionTripFor` (the old second copy of the rule —
 * `cutTurnWithThinking` — is GONE ⇒ the two can never drift apart).
 */
export function needsCompactionForTurn(
  state: WorkerLoopState, ctx?: { usedTokens?: number; nCtx?: number },
): boolean {
  return isCompactionTripFor(state.result, state.lastThinking, ctx);
}

/** The canonical reason of a compaction trip (the user-facing event). */
export function compactionReason(state: WorkerLoopState): string {
  return isHeadroomTrip(state.result) ? HEADROOM_TRIP_REASON : THINKING_BUDGET_TRIP_REASON;
}

/**
 * True when the turn is a COMPACTION trip (the brake OR a cut turn with thinking).
 *
 * SA4E-454 dot 8.5 Muc 1 — the 80% HIGH-WATER of a HIGH window (`nCtx > 16384`):
 * a CUT turn below 80% usable is NOT a compaction trip — the placeholder digest
 * it produced was pure noise and the loop then LOCKED every tool (live
 * `dfbfb54d`: 9/11 workers aborted at 35–58% with `11.4K / 32.8K` context).
 * The thinking-cap continue path (Muc 3) owns those turns instead. `ctx`
 * undefined or `nCtx <= 16384` keeps the HM1 contract BYTE-EXACT.
 */
export function isCompactionTripFor(
  turn: WorkerTurnResult | undefined, thinking?: string,
  ctx?: { usedTokens?: number; nCtx?: number },
): boolean {
  if (isHeadroomTrip(turn)) return true;
  const stop = turn?.stopReason;
  if (stop !== 'aborted' && stop !== 'length') return false;
  if (!(thinking ?? '').trim().length) return false;
  if (ctx && typeof ctx.nCtx === 'number'
    && exceedsWindowTier(ctx.nCtx, CONTEXT_TIER_16K) && ctx.usedTokens !== undefined) {
    if (ctx.usedTokens < Math.floor(usableFromNCtx(ctx.nCtx) * 0.80)) return false;
  }
  return true;
}

/** True when the turn is a COMPACTION trip (the brake OR a cut turn with thinking). */
function isCompactionTrip(state: WorkerLoopState, turn?: WorkerTurnResult): boolean {
  return isCompactionTripFor(turn, state.lastThinking);
}

/**
 * Count a COMPACTION trip (the compaction block is published ONCE per trip).
 *
 * SA4E-445 Vòng 6.2 (HM1): a CUT turn with thinking is a trip TOO — the
 * digest cache is bound to the trip number (`compactionSummaryTrip`), so a
 * cut turn that did NOT advance the counter would re-inject the digest of
 * the previous trip (a stale summary of another context).
 *
 * The counter never falls behind the published blocks: a state built outside
 * the loop (a test double) may already carry a published block.
 */
export function noteHeadroomTrip(state: WorkerLoopState, turn?: WorkerTurnResult): boolean {
  if (!isCompactionTrip(state, turn)) return false;
  const trips = (state.headroomTrips ?? 0) + 1;
  state.headroomTrips = Math.max(trips, (state.compactedTrip ?? 0) + 1);
  return true;
}
