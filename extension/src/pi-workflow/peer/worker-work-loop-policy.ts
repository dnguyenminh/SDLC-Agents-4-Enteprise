/**
 * SA4E-445 — the continuation POLICY of the worker work loop: WHEN the worker
 * must keep working, WHICH prompt it gets for the reason it stopped, and WHEN
 * the intermediate synthesis turn must be SKIPPED.
 *
 * (Split out of worker-work-loop-run.ts — one concern per file, ≤200 lines per
 * file.)
 */
import { isIntentOnly } from './worker-intent-filter.js';
import { proportionalThinkingCapChars, usableFromNCtx } from '../../pi-agent/proportional-budget.js';
import { CONTEXT_TIER_16K, withinWindowTier } from '../session-host/window-scaling-policy.js';

/**
 * SA4E-454 dot 8.5 Muc 3 — the CONTINUE prompts of the two HIGH-window
 * recovery paths (both keep the TOOLS OPEN — synthesis is the LAST resort):
 *  - A: a successful `session.compact()` shrank the context below 65% of
 *    usable ⇒ resume immediately from the `Next Move` section of the
 *    compaction summary;
 *  - B: an `aborted` (thinking-cap) turn BELOW the 80% high-water ⇒ stop the
 *    monologue, take the next concrete action (no compact, no synthesis).
 */
export const COMPACT_RESUME_PROMPT =
  'Context has been compacted above. Resume immediately from Next Move — complete remaining unread files/checks and submit verified findings before writing your final report.';
export const THINKING_CAP_CONTINUE_PROMPT =
  'Stop prolonged internal monologue now. Take your next concrete tool call (or submit_finding) or output your concise findings.';
/** The maximum number of REAL `session.compact()` cycles per worker run. */
export const MAX_COMPACTION_CYCLES = 2;

/**
 * Nhánh A — TRUE when a HIGH-window headroom stop may compact-and-CONTINUE
 * (`dfbfb54d`: 9/11 workers were locked out at 35–58% with ZERO shrinkage).
 * Requires: a REAL headroom trip, `nCtx > 16384`, cycles left, a host that
 * exposes `compact()`, and the context ABOVE the 80% high-water (below it the
 * turn is the thinking-cap continue path's business, not a compaction).
 */
export function compactResumeEligible(
  state: WorkerLoopState, sessionCtx?: WorkerLoopSessionContext, host?: { compact?: unknown },
): boolean {
  const nCtx = sessionCtx?.nCtx;
  if (typeof nCtx !== 'number' || !withinWindowTier(nCtx, CONTEXT_TIER_16K)) return false;
  if (!host || typeof host.compact !== 'function') return false;
  if ((state.compactionCycles ?? 0) >= MAX_COMPACTION_CYCLES) return false;
  if (!isHeadroomStop(state.result)) return false;
  const used = state.result.usedTokens ?? state.usedTokens;
  return typeof used === 'number' && used >= Math.floor(usableFromNCtx(nCtx) * 0.80);
}

/**
 * Nhánh B — TRUE when an `aborted` (thinking-cap) turn on a HIGH window may
 * continue ONCE with the tools open (context still BELOW the 80% high-water
 * — there is nothing to compact yet; the monologue was the only problem).
 */
export function canContinueAfterThinkingCap(
  state: WorkerLoopState, sessionCtx?: WorkerLoopSessionContext,
): boolean {
  const nCtx = sessionCtx?.nCtx;
  if (typeof nCtx !== 'number' || !withinWindowTier(nCtx, CONTEXT_TIER_16K)) return false;
  if ((state.thinkingCapContinues ?? 0) >= 1) return false;
  if (state.result.stopReason !== 'aborted') return false;
  const used = state.result.usedTokens ?? state.usedTokens;
  if (typeof used !== 'number') return false;
  return used < Math.floor(usableFromNCtx(nCtx) * 0.80);
}
import {
  WORKER_BATCH_CONTINUE_PROMPT,
  WORKER_CONTINUATION_PROMPT,
  WORKER_HEADROOM_CONTINUE_PROMPT,
  WORKER_MORE_EVIDENCE_PROMPT,
  WORKER_VERIFY_FINDINGS_PROMPT,
} from './worker-prompts.js';
import type {
  WorkerLoopSessionContext,
  WorkerLoopState,
  WorkerTurnResult,
} from './worker-work-loop-types.js';

/** A worker that used fewer tools than this has not really worked yet. */
export const MIN_WORKER_TOOL_CALLS = 3;
/** Idle (tool-less) continuations in a row before the loop ends - anti-spin, not a work limit. */
export const MAX_IDLE_CONTINUATIONS = 2;
/** Continuations after an OPT-IN batch checkpoint (production has no batch brakes). */
export const MAX_CHECKPOINT_CONTINUES = 3;

/**
 * True when the worker stopped because the CONTEXT HEADROOM was exhausted.
 *
 * SA4E-445 FIX (UAT 2026-11-29, tab `5b3ef1f3`): the headroom trip was
 * classified as a batch checkpoint, so `shouldContinueWork` returned TRUE and
 * the worker was told to "re-read anything you still need" — it re-read the
 * same 4 files 7.6× and produced ZERO findings. The brake message itself says
 * "STOP exploring and synthesize your final findings now": the headroom is a
 * HARD STOP, the tool budget is the only re-armable checkpoint.
 */
export function isHeadroomStop(result: WorkerTurnResult): boolean {
  return result.stopReason === 'batch-budget-reached' && result.tripReason === 'TOKEN_HEADROOM_REACHED';
}

/**
 * True when the worker must keep working: a batch checkpoint always continues
 * (fresh batch + eviction make room); a normal stop continues only while the
 * worker has used fewer than MIN_WORKER_TOOL_CALLS tools; hard stops never do.
 * SA4E-445: 'length' (output cut mid-generation) goes straight to synthesis —
 * the model must FINALIZE what it has, not explore more.
 * SA4E-445 FIX: the TOKEN HEADROOM is a hard stop too (see `isHeadroomStop`).
 */
export function shouldContinueWork(result: WorkerTurnResult, totalTools: number): boolean {
  const stop = result.stopReason;
  if (stop === 'aborted' || stop === 'circuit-breaker' || stop === 'length') return false;
  if (isHeadroomStop(result)) return false;
  if (stop === 'batch-budget-reached') return true;
  return totalTools < MIN_WORKER_TOOL_CALLS;
}

/** Picks the continuation prompt that matches WHY the worker stopped. */
export function continuationPromptFor(result: WorkerTurnResult): string {
  if (result.stopReason === 'batch-budget-reached') {
    return result.tripReason === 'TOKEN_HEADROOM_REACHED'
      ? WORKER_HEADROOM_CONTINUE_PROMPT
      : WORKER_BATCH_CONTINUE_PROMPT;
  }
  if ((result.toolCalls?.length ?? 0) === 0) {
    return isIntentOnly(result.text) ? WORKER_CONTINUATION_PROMPT : WORKER_VERIFY_FINDINGS_PROMPT;
  }
  return WORKER_MORE_EVIDENCE_PROMPT;
}

/**
 * SA4E-445 KK6 — TRUE when the EXPLORATION turn already hit the thinking cap.
 *
 * The exploration sink (`exploreThinkingSink`) stops a worker at its
 * PROPORTIONAL cap — the turn was CUT there. The signal is the remembered
 * thinking buffer (`state.lastThinking`). SA4E-454 dot 8.4: the threshold is
 * the SAME `proportionalThinkingCapChars` as the sink (no `16384` cliff).
 */
function exploreThinkingHitCap(state: WorkerLoopState, sessionCtx?: WorkerLoopSessionContext): boolean {
  const nCtx = sessionCtx?.nCtx;
  if (typeof nCtx !== 'number' || nCtx <= 0) return false;
  const cap = proportionalThinkingCapChars(usableFromNCtx(nCtx), sessionCtx?.maxOutputTokens, sessionCtx?.isVerifier === true);
  return (state.lastThinking?.length ?? 0) >= cap;
}

/**
 * SA4E-445 KK6 — TRUE when the worker was ALREADY CUT during the EXPLORATION
 * phase, so the intermediate synthesis turn would be a WASTED turn.
 *
 * LIVE EVIDENCE (UAT `6b8fcb54`, round 1): 16/17 workers ran TWO aborted
 * turns — the intermediate synthesis turn was cut for nothing and the forced
 * report turn died with it ⇒ NO report at all. The forced turn is the turn
 * that writes the report (`lockAllTools: true` ⇒ thinking OFF, `abortOnCap:
 * false` ⇒ the cap can NOT kill it) ⇒ the intermediate turn is skipped.
 *
 * THE SIGNALS (all of them are REAL fields of `WorkerLoopState`):
 *   - `stopReason === 'length'` — the output was cut mid-generation;
 *   - `stopReason === 'aborted'` + empty text — the turn was killed;
 *   - `tripReason === 'TOKEN_HEADROOM_REACHED'` / `tripped === true` — the
 *     70% headroom brake stopped the worker;
 *   - `budgetStop !== undefined` — the host budget stopped the loop;
 *   - the exploration thinking hit its cap (small tier only).
 */
export function shouldSkipIntermediateSynthesis(
  state: WorkerLoopState,
  sessionCtx?: WorkerLoopSessionContext,
): boolean {
  if (state.result.stopReason === 'length') return true;
  if (state.result.stopReason === 'aborted' && (state.result.text ?? '').trim().length === 0) return true;
  if (state.result.tripReason === 'TOKEN_HEADROOM_REACHED') return true;
  if (state.result.tripped === true) return true;
  if (state.budgetStop !== undefined) return true;
  return exploreThinkingHitCap(state, sessionCtx);
}
