/**
 * SA4E-445 — the worker WORK LOOP: an auto-spawned sub-agent behaves like a
 * NORMAL agent (keep using tools until the task is done) instead of reporting
 * after one tool call. Continuations: intent-only stop, batch checkpoint
 * (TOOL_BUDGET / TOKEN_HEADROOM), a premature "final report", and — dot 8.5 —
 * a REAL `session.compact()` cycle that SHRINKS the context and CONTINUES.
 * Budgets (time/file/finding) are enforced HERE host-side (fail-safe).
 */
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import { logger } from '../../logger.js';
import { isIntentOnly } from './worker-intent-filter.js';
import { budgetStop } from './worker-work-loop-budget.js';
import {
  MAX_CHECKPOINT_CONTINUES,
  MIN_WORKER_TOOL_CALLS,
  THINKING_CAP_CONTINUE_PROMPT,
  canContinueAfterThinkingCap,
  continuationPromptFor,
  shouldContinueWork,
} from './worker-work-loop-policy.js';
import { compactAndResume } from './worker-compaction-resume.js';
import { withBudgetStatus } from './worker-stop-rules.js';
import {
  applyTurn, continuationOptions, initialState, reportContext, stopped,
} from './worker-work-loop-state.js';
import { createThinkingAccumulator, captureThinking, exploreThinkingSink } from './worker-thinking-fallback.js';
import { toolEventWithStepReset } from './worker-thinking-step-reset.js';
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

/** JJ12 AC#3 — the thinking sink of ONE exploration turn (a fresh cap per turn). */
function exploreThinking(
  host: PeerSessionTurnExecutor, onThinking?: (t: string) => void, sessionCtx?: WorkerLoopSessionContext,
  onToolEvent?: (e: ToolLiveEvent) => void,
): { sink: ((t: string) => void) | undefined; toolEvents?: (e: ToolLiveEvent) => void } {
  const sink = exploreThinkingSink(
    () => host.abort?.(), onThinking, sessionCtx?.nCtx, sessionCtx?.maxOutputTokens, sessionCtx?.isVerifier,
  ) ?? onThinking;
  const toolEvents = toolEventWithStepReset(sink as never, onToolEvent);
  return { sink, toolEvents };
}

/**
 * The budget gate of ONE continuation turn (true = blocked).
 *
 * SA4E-454 dot 8.5.2 — `recovered === true` (the dot 8.5 Nhánh A/B just armed
 * a resume prompt): the turn was a HARD STOP (`TOKEN_HEADROOM_REACHED` /
 * `aborted`) that the recovery path OWNS — `shouldContinueWork` would return
 * `false` for both and break the loop BEFORE the resume prompt ever ran
 * (the dot 8.5 bug). Still enforce `stopped` + `budgetStop`; still count the
 * batch checkpoint for NORMAL batch stops only.
 */
function continuationBlocked(
  state: WorkerLoopState, sessionCtx?: WorkerLoopSessionContext, recovered?: boolean,
): boolean {
  if (stopped(sessionCtx)) return true;
  if (recovered === true) {
    const stop = budgetStop(state.startedAt, state.result, sessionCtx);
    if (stop) { state.budgetStop = stop; return true; }
    return false;
  }
  if (state.result.stopReason === 'batch-budget-reached' && ++state.checkpoints > MAX_CHECKPOINT_CONTINUES) return true;
  const stop = budgetStop(state.startedAt, state.result, sessionCtx);
  if (stop) { state.budgetStop = stop; return true; }
  return !shouldContinueWork(state.result, state.totalTools);
}

/** The dot 8.5 recovery arms (Nhánh A: compact; Nhánh B: one thinking-cap continue). */
async function armDot85Recovery(
  host: PeerSessionTurnExecutor, state: WorkerLoopState, sessionCtx?: WorkerLoopSessionContext,
  onToolEvent?: (e: ToolLiveEvent) => void,
): Promise<boolean> {
  if (await compactAndResume(host, state, sessionCtx, onToolEvent)) return true;
  if (canContinueAfterThinkingCap(state, sessionCtx)) {
    state.thinkingCapContinues = (state.thinkingCapContinues ?? 0) + 1;
    state.continuePrompt = THINKING_CAP_CONTINUE_PROMPT;
    return true;
  }
  return false;
}

/** The prompt of ONE continuation turn (the dot 8.5 override wins). */
async function continuationPromptOf(
  state: WorkerLoopState, sessionCtx?: WorkerLoopSessionContext, onToolEvent?: (e: ToolLiveEvent) => void,
): Promise<string> {
  if (state.continuePrompt) {
    const p = state.continuePrompt;
    state.continuePrompt = undefined;
    return p;
  }
  return await maybeCompactForHeadroom(state, continuationPromptFor(state.result), sessionCtx, onToolEvent);
}

/** Run the continuation turns until the worker stops, a hard stop happens or a budget is hit. */
async function continueWorkerWork(
  host: PeerSessionTurnExecutor, state: WorkerLoopState, opts: { turnOrigin: 'peer' },
  onToolEvent?: (e: ToolLiveEvent) => void, onThinking?: (text: string) => void,
  sessionCtx?: WorkerLoopSessionContext, resetThinking?: () => void,
): Promise<void> {
  const exploration = exploreThinking(host, onThinking, sessionCtx, onToolEvent);
  while (true) {
    // A cut/stale turn must not start a compaction (minutes long, not abortable)
    // — the live zombie compacted + resumed AFTER its watchdog cut.
    if (stopped(sessionCtx)) break;
    const recovered = await armDot85Recovery(host, state, sessionCtx, onToolEvent);
    if (continuationBlocked(state, sessionCtx, recovered)) break;
    // SA4E-445 JJ12: resetTurn between turns — thinking of turn N+1 must never
    // be concatenated onto the tail of turn N's thinking.
    resetThinking?.();
    const prompt = withBudgetStatus(await continuationPromptOf(state, sessionCtx, onToolEvent), state, sessionCtx);
    const next = await host.promptTurn(
      prompt, continuationOptions(opts, state), exploration.toolEvents ?? onToolEvent, exploration.sink,
    );
    const alive = applyTurn(state, next);
    // SA4E-445: the compaction block publishes the moment the trip is OBSERVED.
    await publishTripCompaction(state, sessionCtx, onToolEvent, true);
    if (!alive) break;
    reportContext(state, sessionCtx);
  }
}

/**
 * True when the worker stopped without a report — the synthesis turn must run
 * (an ABORTED worker MUST synthesize: the cut text is narration, not a report;
 * a RAW TOOL-CALL XML reply is not a report either — PHẦN 9 CC3).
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

/** SA4E-445 A2: the continuation + synthesis phases (a partial report survives a cut). */
async function runLoopPhases(
  host: PeerSessionTurnExecutor, state: WorkerLoopState, opts: { turnOrigin: 'peer' },
  onToolEvent?: (e: ToolLiveEvent) => void, onThinking?: (text: string) => void,
  sessionCtx?: WorkerLoopSessionContext, resetThinking?: () => void,
): Promise<void> {
  try {
    await continueWorkerWork(host, state, opts, onToolEvent, onThinking, sessionCtx, resetThinking);
    // JJ12 AC#2: the synthesis + forced turns reset the accumulator too.
    await maybeSynthesize(host, state, opts, onToolEvent, onThinking, sessionCtx, resetThinking);
  } catch (err) {
    if (!hasPartialResult(state)) throw err;
    logger.warn('[WorkerWorkLoop] worker was cut — keeping the partial report', { error: String(err) });
  }
}

/** Runs the bounded continuation loop for ONE auto-spawned worker turn. */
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
