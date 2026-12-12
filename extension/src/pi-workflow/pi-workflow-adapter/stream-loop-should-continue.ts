/**
 * SA4E-445 JJ29 — should the loop continue after a thinking-cap trip?
 *
 * Extracted from stream-loop-continuation.ts to keep each function ≤20 lines.
 *
 * JJ29: on the coordinator's LAST continuation (retry budget nearly exhausted),
 * allow the turn to complete instead of hard-aborting — similar to worker's
 * II2 L2 forced turn with abortOnCap: false.
 *
 * SA4E-445 KK2: the "last continuation" test was INVERTED (`continuesLeft > 1`
 * ⇒ deny) — the coordinator died SILENTLY at its 2nd thinking cap (UAT
 * `da53d44b` `[23]` 4.008c, `stop=aborted`, 0 final report after 40 min).
 * The coordinator now gets ONE final, non-abortable turn and the budget is
 * exhausted (`continuesLeft = 0`) so the NEXT trip is refused, not aborted.
 */
import type { StreamLoopState } from './stream-loop-turn-state.js';
import type { TurnSignal } from './stream-loop-turn-callbacks.js';
import type { ThinkingContinuationCtx } from './thinking-budget-cap.js';

export const MAX_COORDINATOR_THINKING_CAPS = 2;

/** No continuations left at all. */
function noContinuesLeft<T extends { text?: string }>(state: StreamLoopState<T>): boolean {
  return state.continuesLeft <= 0;
}

/** X8 safety: Coordinator with exhausted recall budget MUST stop. */
function recallExhaustedStop(ctx: ThinkingContinuationCtx): boolean {
  return ctx.isCoordinator === true && ctx.recallExhausted === true;
}

/**
 * JJ29 / SA4E-445 KK2 — the coordinator at the thinking cap.
 *
 * The INVERTED guard (`if (state.continuesLeft > 1) return { allow: false }`)
 * was the ROOT CAUSE of the silent death of the coordinator in UAT
 * `da53d44b`: it started with `continuesLeft = 3`, the FIRST cap trip
 * (`[8]`, 4.001c) left `continuesLeft = 2` and the SECOND cap trip
 * (`[23]`, 4.008c) hit `continuesLeft (2) > 1` ⇒ the loop returned
 * `{ allow: false }` BEFORE the `abortOnCap = false` lines ⇒ the turn was
 * aborted at the cap and the user got NO final report after 40 minutes.
 *
 * THE FIX: as soon as the coordinator reaches
 * `totalThinkingCapTrips >= MAX_COORDINATOR_THINKING_CAPS` it gets ONE final
 * turn that can NOT be aborted on the cap (`ctx.abortOnCap = false` +
 * `signal.abortOnCap = false` — the signal mirrors the flag because the
 * per-turn ctx object dies with the turn; the stream-loop facade latches it
 * from there), and the continuation budget is EXHAUSTED
 * (`state.continuesLeft = 0` — an assignment, NOT a decrement) so the NEXT
 * trip is REFUSED (`noContinuesLeft`) instead of aborting the turn.
 */
function coordinatorLastContinuation<T extends { text?: string }>(
  state: StreamLoopState<T>,
  signal: TurnSignal,
  ctx: ThinkingContinuationCtx,
): { allow: boolean; done: boolean } {
  if (
    ctx.isCoordinator === true &&
    state.totalThinkingCapTrips >= MAX_COORDINATOR_THINKING_CAPS
  ) {
    ctx.abortOnCap = false;
    signal.abortOnCap = false;
    state.continuesLeft = 0;
    return { allow: true, done: true };
  }
  return { allow: false, done: false };
}

/** Should the loop continue after the LOOP continuation? */
export function shouldContinueLoop<T extends { text?: string }>(
  state: StreamLoopState<T>, signal: TurnSignal, ctx: ThinkingContinuationCtx,
): boolean {
  if (noContinuesLeft(state)) return false;

  if (signal.loopReason === 'thinking_budget_exceeded') {
    state.totalThinkingCapTrips++;

    if (recallExhaustedStop(ctx)) return false;

    const decision = coordinatorLastContinuation(state, signal, ctx);
    if (decision.done) return decision.allow;
  }

  state.continuesLeft--;
  return true;
}