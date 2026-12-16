/**
 * SA4E-445 — the worker WORK LOOP: an auto-spawned sub-agent behaves like a
 * NORMAL agent (keep using tools until the task is done) instead of reporting
 * after one tool call. Small 16K models stop early for three reasons, each
 * needing a different continuation: intent-only stop, batch checkpoint
 * (TOOL_BUDGET 25 / TOKEN_HEADROOM 70% → CONTINUE with a fresh batch), and a
 * premature "final report" after 1–2 tool calls.
 *
 * The loop continues until the worker did real work (MIN_WORKER_TOOL_CALLS) and
 * stops on its own, or hits a hard stop (abort / circuit breaker). SA4E-445
 * v2.7: NO round cap — a worker works until done; only auto-spawned workers run
 * it. Fix #9: the time / file / finding budgets are enforced HERE (host-side):
 * a budget stop runs the SYNTHESIS turn; the finding budget condenses (fail-safe).
 */
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import { logger } from '../../logger.js';
import { isIntentOnly } from './worker-intent-filter.js';
import { budgetStop } from './worker-work-loop-budget.js';
import {
  MAX_CHECKPOINT_CONTINUES,
  MIN_WORKER_TOOL_CALLS,
  continuationPromptFor,
  shouldContinueWork,
} from './worker-work-loop-policy.js';
import {
  applyTurn, continuationOptions, initialState, reportContext, stopped,
} from './worker-work-loop-state.js';
import { createThinkingAccumulator, captureThinking, exploreThinkingSink } from './worker-thinking-fallback.js';
import { hasRawToolCallXml } from './worker-raw-tool-call.js';
import { maybeCompactForHeadroom, publishTripCompaction } from './worker-context-compaction.js';
import { runSynthesisTurn } from './worker-synthesis-turn.js';
import { finalizeResult, hasPartialResult } from './worker-work-loop-finalize.js';
import type { PeerSessionTurnExecutor } from './types.js';
import type {
  WorkerFinalResult,
  WorkerLoopSessionContext,
  WorkerLoopState,
} from './worker-work-loop-types.js';

/**
 * JJ12 AC#3 — the thinking sink of ONE exploration turn.
 *
 * A fresh cap per turn (each turn owns its own output budget): a small-tier
 * worker ruminating past 8,000 chars is STOPPED instead of dying
 * `stop = length` with an empty report.
 */
function exploreThinking(
  host: PeerSessionTurnExecutor, onThinking?: (t: string) => void, sessionCtx?: WorkerLoopSessionContext,
): ((t: string) => void) | undefined {
  return exploreThinkingSink(
    () => host.abort?.(), onThinking, sessionCtx?.nCtx, sessionCtx?.maxOutputTokens, sessionCtx?.isVerifier,
  ) ?? onThinking;
}

/** Run the continuation turns until the worker stops, a hard stop happens or a budget is hit. */
async function continueWorkerWork(
  host: PeerSessionTurnExecutor, state: WorkerLoopState, opts: { turnOrigin: 'peer' },
  onToolEvent?: (e: ToolLiveEvent) => void, onThinking?: (text: string) => void,
  sessionCtx?: WorkerLoopSessionContext, resetThinking?: () => void,
): Promise<void> {
  while (shouldContinueWork(state.result, state.totalTools)) {
    if (stopped(sessionCtx)) break;
    if (state.result.stopReason === 'batch-budget-reached' && ++state.checkpoints > MAX_CHECKPOINT_CONTINUES) break;
    const stop = budgetStop(state.startedAt, state.result, sessionCtx);
    if (stop) { state.budgetStop = stop; break; }
    // SA4E-445 JJ12: resetTurn between turns — thinking of turn N+1 must never
    // be concatenated onto the tail of turn N's thinking.
    resetThinking?.();
    const prompt = await maybeCompactForHeadroom(state, continuationPromptFor(state.result), sessionCtx, onToolEvent);
    const next = await host.promptTurn(
      prompt, continuationOptions(opts, state), onToolEvent, exploreThinking(host, onThinking, sessionCtx),
    );
    const alive = applyTurn(state, next);
    // SA4E-445 FIX (UAT 2026-11-30): the compaction block is published the
    // moment the trip is OBSERVED — NOT at the next prompt build. A trip in
    // the LAST turn has no next prompt, so the checkpoint had no block.
    await publishTripCompaction(state, sessionCtx, onToolEvent, true);
    if (!alive) break;
    reportContext(state, sessionCtx);
  }
}

/**
 * True when the worker stopped without a report — the synthesis turn must run.
 *
 * SA4E-445 Vòng 6.1 (A2): an ABORTED worker MUST synthesize — the turn was
 * cut mid-flight, so its text is a narration, never a report. Without this
 * rule the worker died silently and the coordinator got the pre-tool
 * scratchpad (live run `preuat-qwen16k-r6`: 2/6 aborted workers never
 * reached the forced report turn).
 *
 * SA4E-445 PHẦN 9 (CC3): a reply made of RAW TOOL-CALL XML is not a report —
 * the model had no schema to call and wrote the call as text (UAT
 * 2026-11-30, tab `4072cc67`).
 */
function needsSynthesis(state: WorkerLoopState): boolean {
  // fix #9: a budget stop ALWAYS ends with a synthesis turn — the worker must
  // report what it verified instead of going silent.
  if (state.budgetStop) return true;
  const finalText = (state.result.text ?? '').trim();
  const trippedAfterWork =
    (state.result.stopReason === 'circuit-breaker' || state.result.tripped === true) &&
    state.totalTools >= MIN_WORKER_TOOL_CALLS;
  return (
    state.result.stopReason === 'batch-budget-reached' ||
    state.result.stopReason === 'length' ||
    state.result.stopReason === 'aborted' ||
    trippedAfterWork ||
    finalText.length === 0 ||
    isIntentOnly(finalText) ||
    hasRawToolCallXml(finalText)
  );
}

/** Run the synthesis turn (the worker must FINALIZE what it verified). */
async function maybeSynthesize(
  host: PeerSessionTurnExecutor, state: WorkerLoopState, opts: { turnOrigin: 'peer' },
  onToolEvent?: (e: ToolLiveEvent) => void, onThinking?: (text: string) => void,
  sessionCtx?: WorkerLoopSessionContext, resetThinking?: () => void,
): Promise<void> {
  if (stopped(sessionCtx)) return;
  if (!needsSynthesis(state)) return;
  // SA4E-445 AA1: the synthesis turn is capped (the thinking budget) and a cut
  // turn is followed by EXACTLY ONE forced report-only turn.
  await runSynthesisTurn(host, state, opts, onToolEvent, onThinking, sessionCtx, resetThinking);
}

/**
 * SA4E-445 A2: the continuation + synthesis phases.
 *
 * A worker that was CUT (watchdog / abort) in iteration 2+ or during the
 * synthesis turn must NOT lose everything it already verified: the error is
 * swallowed ONLY when a partial report exists. A worker that never produced
 * anything still fails.
 */
async function runLoopPhases(
  host: PeerSessionTurnExecutor, state: WorkerLoopState, opts: { turnOrigin: 'peer' },
  onToolEvent?: (e: ToolLiveEvent) => void, onThinking?: (text: string) => void,
  sessionCtx?: WorkerLoopSessionContext, resetThinking?: () => void,
): Promise<void> {
  try {
    await continueWorkerWork(host, state, opts, onToolEvent, onThinking, sessionCtx, resetThinking);
    // JJ12 AC#2: the synthesis + forced turns reset the accumulator too — the
    // forced turn must not glue onto the synthesis turn's tail (the L25+L27
    // seam of `58954f4f`).
    await maybeSynthesize(host, state, opts, onToolEvent, onThinking, sessionCtx, resetThinking);
  } catch (err) {
    if (!hasPartialResult(state)) throw err;
    logger.warn('[WorkerWorkLoop] worker was cut — keeping the partial report', { error: String(err) });
  }
}

/**
 * Runs the bounded continuation loop for ONE auto-spawned worker turn.
 * `first` is the result of the initial task prompt; the returned result's
 * `text` is the worker's FINAL report and `toolCalls` the cumulative calls.
 */
export async function runWorkerWorkLoop(
  host: PeerSessionTurnExecutor,
  first: WorkerFinalResult,
  opts: { turnOrigin: 'peer' },
  onToolEvent?: (e: ToolLiveEvent) => void,
  onThinking?: (text: string) => void,
  sessionCtx?: WorkerLoopSessionContext,
): Promise<WorkerFinalResult> {
  const state = initialState(first, sessionCtx?.initialThinking);
  // SA4E-445 FIX: report the FIRST turn's context too (the worker tab gauge).
  reportContext(state, sessionCtx);
  // SA4E-445 JJ12: one accumulator for the whole worker loop — resetTurn()
  // between continuation turns keeps thinking blocks separate.
  const acc = createThinkingAccumulator(state, onThinking);
  await runLoopPhases(host, state, opts, onToolEvent, acc.onThinking, sessionCtx, acc.resetTurn);
  return await finalizeResult(state, host, opts, onToolEvent, onThinking, sessionCtx);
}
