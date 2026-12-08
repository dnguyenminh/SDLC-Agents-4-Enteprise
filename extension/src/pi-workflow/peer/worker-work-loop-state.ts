/**
 * SA4E-445 FIX — the STATE helpers of the worker work loop.
 *
 * (Split out of worker-work-loop-run.ts — the repo standard keeps every file
 * inside 200 lines and every function inside 20.)
 *
 * The state owns the ONE counter that decides whether the worker still has
 * context left: `usedTokens` — the ABSOLUTE context estimate of the session
 * (the same counter the 70% headroom brake measures). It REPLACES the value
 * of the previous turn instead of accumulating a delta, so the budget of the
 * WHOLE worker run travels with the worker.
 */
import { mergeTurns } from './worker-work-loop-merge.js';
import { MAX_IDLE_CONTINUATIONS } from './worker-work-loop-policy.js';
import { isCompactionTripFor, noteHeadroomTrip } from './worker-context-compaction.js';
import type {
  WorkerFinalResult,
  WorkerLoopSessionContext,
  WorkerLoopState,
  WorkerTurnResult,
} from './worker-work-loop-types.js';

/**
 * The state of ONE worker work loop.
 *
 * SA4E-445 Vòng 6.2 (HM1): `initialThinking` is the thinking of the FIRST
 * turn (the host captured it before the loop took over). It decides whether
 * the first turn is a COMPACTION trip (a cut turn with thinking) — the
 * digest of that turn must be built, not the digest of the previous one.
 */
export function initialState(first: WorkerFinalResult, initialThinking?: string): WorkerLoopState {
  return {
    result: first,
    totalTools: first.toolCalls?.length ?? 0,
    idle: 0,
    checkpoints: 0,
    startedAt: Date.now(),
    usedTokens: first.usedTokens ?? 0,
    lastThinking: initialThinking,
    // SA4E-445 FIX: the FIRST turn can already be a headroom trip (the brake
    // fired before the work loop took over) — its compaction block is owed.
    // SA4E-445 Vòng 6.2 (HM1): a CUT first turn with thinking is a trip too.
    headroomTrips: isCompactionTripFor(first, initialThinking) ? 1 : 0,
  };
}

/** True when the tab was stopped (watchdog timeout / user cancel). */
export function stopped(sessionCtx?: WorkerLoopSessionContext): boolean {
  return sessionCtx?.shouldStop?.() === true;
}

/** Merge one continuation turn into the state (false = the turn produced nothing). */
export function applyTurn(state: WorkerLoopState, next: WorkerTurnResult): boolean {
  const nextTools = next.toolCalls?.length ?? 0;
  const hasText = (next.text ?? '').trim().length > 0;
  // SA4E-445 FIX (UAT 2026-11-30): the turn is merged FIRST — a guard trip
  // often produces NO output at all, and dropping it hid the headroom stop
  // from the compaction publisher (the checkpoint had no block after it).
  state.result = mergeTurns(state.result, next);
  noteHeadroomTrip(state, next);
  state.usedTokens = next.usedTokens ?? state.usedTokens ?? 0;
  if (nextTools === 0 && !hasText) return false;
  state.idle = nextTools === 0 ? state.idle + 1 : 0;
  state.totalTools += nextTools;
  return state.idle < MAX_IDLE_CONTINUATIONS;
}

/** The turn options of a continuation (the token budget travels with them). */
export function continuationOptions(
  opts: { turnOrigin: 'peer' }, state: WorkerLoopState,
): { turnOrigin: 'peer'; priorUsedTokens: number } {
  return { ...opts, priorUsedTokens: state.usedTokens ?? 0 };
}

/** SA4E-445 FIX: report the context counter of the worker (the tab gauge). */
export function reportContext(state: WorkerLoopState, sessionCtx?: WorkerLoopSessionContext): void {
  const used = state.usedTokens ?? 0;
  if (used <= 0 || !sessionCtx?.onContext) return;
  try { sessionCtx.onContext(used); } catch { /* the gauge must never break the worker */ }
}
