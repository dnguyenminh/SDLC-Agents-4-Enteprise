/**
 * SA4E-445 BB3 — the DECISION of the interrupted-turn recovery.
 *
 * (Split out of interrupted-turn-summary.ts — one concern per file.)
 *
 * LIVE EVIDENCE (session `75098fd8`, UI #78): the coordinator stopped on the
 * thinking cap with a half sentence ("Those recalled IDs were backend/pega,
 * not the frontend bugs…"). The old recovery returned `null` for a turn that
 * had streamed a token, so the UI NEVER received a final report — the user
 * waited 32 minutes for nothing.
 *
 * THE DECISION:
 *   - `final` — the turn really finished (a complete answer): no recovery;
 *   - `fallback-report` — the coordinator ran out of thinking room: the
 *     DETERMINISTIC report answers (0% fabrication, no extra LLM call);
 *   - `summary` — the turn was interrupted: the evidence summary answers.
 */
import { isTrippedResult, type TripResultLike } from '../turn-trip.js';
import { isIntentOnly } from '../peer/worker-intent-filter.js';
import type { LoopReason } from './thinking-budget-cap.js';
import type { StreamLoopKind } from '../stream-loop-continuation.js';

export interface InterruptedRecoveryState<T> {
  nodeId: string;
  streamId: string;
  turnStart: number;
  totalToolCalls: number;
  batchIndex: number;
  lastSawToken: boolean;
  lastRes?: T;
  lastThinkingChars: number;
  continuationPrompts: string[];
  loopKinds: StreamLoopKind[];
  /** SA4E-445: the turn guard tripped (even if `res` was not marked tripped). */
  guardTripped?: boolean;
  /**
   * SA4E-445 BB3: why the loop stopped. `thinking_budget_exceeded` means the
   * coordinator ran out of thinking room — the turn is NOT a final answer.
   */
  lastLoopReason?: LoopReason;
}

/** What the recovery must do with an interrupted turn. */
export type RecoveryDecision = 'final' | 'fallback-report' | 'summary';

/**
 * SA4E-445 S2/BB3 — a turn that ended UNFINISHED is never a final answer.
 *
 * A tripped turn, a thinking-cap turn and a pure-narration turn are all
 * unfinished: the recovery MUST run (or the deterministic report answers).
 */
export function recoveryDecision<T extends { text?: string }>(state: InterruptedRecoveryState<T>): RecoveryDecision {
  const isTripWarningOnly = isTrippedResult(state.lastRes as TripResultLike | undefined) || state.guardTripped === true;
  const endedUnfinished =
    isTripWarningOnly ||
    state.lastLoopReason === 'thinking_budget_exceeded' ||
    isIntentOnly(state.lastRes?.text);
  if (state.lastSawToken && state.lastRes?.text?.trim() && !endedUnfinished) return 'final';
  if (state.lastLoopReason === 'thinking_budget_exceeded') return 'fallback-report';
  return 'summary';
}
