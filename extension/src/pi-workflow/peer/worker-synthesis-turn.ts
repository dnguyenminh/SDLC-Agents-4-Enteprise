/**
 * SA4E-445 AA1/BB1/BB2 — the SYNTHESIS turn of ONE worker.
 *
 * LIVE EVIDENCE (session `67fda168`): 5/6 workers ended their synthesis turn
 * with `stop = length` and `textLen = 0` — the whole 4.096-token output budget
 * went into `<think>` and the raw monologue was shipped as the "report".
 *
 * LIVE EVIDENCE (session `75098fd8`): 8/16 workers died with
 * `stop=error err=This operation was aborted` because the 70% headroom brake
 * killed the synthesis turn (the carried counter was already at the brake),
 * and the forced report turn carried NO scope — the worker forgot its task
 * and invented paths outside the repo.
 *
 * THE FIX (host-side):
 *   1. the thinking of the synthesis turn is CAPPED — the turn is cut the
 *      moment the cap is crossed, so the output budget survives;
 *   2. the synthesis turn is REPORT-ONLY (`synthesisMode`): all tools are
 *      locked and the exploration brake is disabled — it can never be killed;
 *   3. a cut (or an output-starved) turn is followed by EXACTLY ONE forced
 *      turn with the report-only directive + the scope + the accepted ids.
 *
 * SA4E-445 KK6 (Vòng 2): a worker that was ALREADY CUT during the exploration
 * SKIPS the intermediate synthesis turn — it runs the ONE forced report turn
 * (see `worker-forced-turn.ts`).
 */
import { maybeCompactForHeadroom } from './worker-context-compaction.js';
import { synthesisPromptFor } from './worker-work-loop-merge.js';
import { shouldSkipIntermediateSynthesis } from './worker-work-loop-policy.js';
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../pi-agent/model-router.js';
import { withWorkerThinkingCap, WORKER_SYNTHESIS_MAX_THINKING_CHARS } from './worker-thinking-cap.js';
import { absorbTurn, runForcedTurn, synthesisOptions, type SynthesisTurnOptions } from './worker-forced-turn.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { PeerSessionTurnExecutor } from './types.js';
import type { WorkerFinalResult, WorkerLoopSessionContext, WorkerLoopState } from './worker-work-loop-types.js';

/** The synthesis turn produced NO report at all. */
function producedNoReport(result: WorkerFinalResult): boolean {
  return (result.text ?? '').trim().length === 0;
}

/**
 * SA4E-445 KK1 — the thinking cap of the SYNTHESIS turn of ONE worker.
 *
 * A SMALL-TIER worker (`nCtx <= 16.384` — the measured UAT population) gets
 * the RAISED cap (3.600 chars): the model is NOT cut while it switches over
 * to writing the report. A bigger model keeps the shared default.
 */
function synthesisCap(sessionCtx: WorkerLoopSessionContext | undefined): number {
  const nCtx = sessionCtx?.nCtx;
  if (typeof nCtx === 'number' && nCtx > 0 && nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD) {
    return WORKER_SYNTHESIS_THINKING_CHARS;
  }
  return WORKER_SYNTHESIS_MAX_THINKING_CHARS;
}

/**
 * SA4E-445 KK1 — the thinking cap of the synthesis turn (chars).
 *
 * LIVE EVIDENCE (UAT `da53d44b`, 16K `qwen-text`): 12/13 workers were cut at
 * the 2.400-char cap EXACTLY while the model was switching over to the
 * report — the cut wasted the synthesis turn and pushed the worker into the
 * forced turn (the forced turn is where `thinkingLevel: 'medium'` +
 * `abortOnCap: false` burned the whole output budget on `<think>` ⇒
 * `stop=length`, `textLen = 0`).
 *
 * The cap is raised 2.400 → 3.600 so a synthesis turn that is about to write
 * the report is NOT cut oan.
 *
 * SCOPE: the raise applies to the SMALL-TIER workers (`nCtx <= 16.384`) — the
 * whole measured UAT population. The shared default
 * (`WORKER_SYNTHESIS_MAX_THINKING_CHARS` in `worker-thinking-cap.ts`) stays
 * the cap of the bigger models.
 */
export const WORKER_SYNTHESIS_THINKING_CHARS = 3600;

/** The synthesis turn must be RE-RUN (the cap cut it, or the output ran out). */
function needsForcedTurn(capped: boolean, result: WorkerFinalResult): boolean {
  if (capped) return true;
  return result.stopReason === 'length' && producedNoReport(result);
}

/**
 * Run the INTERMEDIATE synthesis turn (the worker must FINALIZE what it
 * verified) — the turn that a worker that was NOT cut still runs.
 *
 * SA4E-445 JJ12 AC#2: `resetTurn` clears the thinking accumulator before the
 * synthesis turn, so a truncated report-turn monologue never glues onto the
 * tail of the previous turn (the `L25 + L27` seam of session `58954f4f`).
 *
 * SA4E-445 KK1: the cap of the synthesis turn is 3.600 chars for the small-tier
 * workers (was 2.400) — the model is NOT cut while it switches over to writing
 * the report.
 *
 * SA4E-445 fix #2: when the synthesis turn is terminated due to consecutive
 * blocked tool calls (3 consecutive blocked calls in synthesis mode), force a
 * forced turn to ensure a structured report is produced from the evidence store.
 *
 * @returns true when the turn was cut and the FORCED turn must follow.
 */
async function runIntermediateSynthesis(
  host: PeerSessionTurnExecutor,
  state: WorkerLoopState,
  opts: SynthesisTurnOptions,
  onToolEvent: ((e: ToolLiveEvent) => void) | undefined,
  onThinking: ((text: string) => void) | undefined,
  sessionCtx: WorkerLoopSessionContext | undefined,
  resetTurn?: () => void,
): Promise<boolean> {
  // JJ12 AC#2: a SEPARATE turn starts on a clean thinking buffer.
  resetTurn?.();
  const prompt = await maybeCompactForHeadroom(state, synthesisPromptFor(state.result, sessionCtx), sessionCtx, onToolEvent, true);
  const cap = withWorkerThinkingCap({ cap: synthesisCap(sessionCtx), abort: () => host.abort?.(), onThinking });
  const synth = await host.promptTurn(prompt, synthesisOptions(opts), onToolEvent, cap.onThinking);
  await absorbTurn(state, sessionCtx, synth, onToolEvent);
  
  // SA4E-445 fix #2: detect when synthesis turn was terminated due to
  // consecutive blocked tool calls (3 consecutive blocked calls in synthesis mode)
  // and force a forced turn to ensure a structured report from evidence store.
  const terminatedByConsecutiveBlocks = 
    (synth.stopReason === 'aborted' || synth.stopReason === 'terminated') && 
    (synth.toolCalls ?? []).some(tc => {
      const raw = tc as { name?: unknown; error?: unknown; isError?: unknown };
      return raw?.error && String(raw.error).includes('consecutive') && String(raw.error).includes('blocked');
    });
  
  const needsForced = needsForcedTurn(cap.capped, synth) || terminatedByConsecutiveBlocks;
  return needsForced;
}

/**
 * Run the synthesis turn (the worker must FINALIZE what it verified).
 *
 * SA4E-445 JJ12 AC#2: `resetTurn` clears the thinking accumulator before the
 * synthesis turn AND before the forced turn, so a truncated report-turn
 * monologue never glues onto the tail of the previous turn (the `L25 + L27`
 * seam of session `58954f4f`).
 *
 * SA4E-445 KK6: when the worker was ALREADY CUT during the exploration phase,
 * the intermediate synthesis turn is SKIPPED — the ONE forced report turn runs
 * instead (`lockAllTools: true` ⇒ thinking OFF, `abortOnCap: false` ⇒ the cap
 * can NOT kill it). UAT `6b8fcb54` r1: 16/17 workers ran TWO aborted turns.
 *
 * @returns true when a forced turn was run (the first one was cut or skipped).
 */
export async function runSynthesisTurn(
  host: PeerSessionTurnExecutor,
  state: WorkerLoopState,
  opts: SynthesisTurnOptions,
  onToolEvent?: (e: ToolLiveEvent) => void,
  onThinking?: (text: string) => void,
  sessionCtx?: WorkerLoopSessionContext,
  resetTurn?: () => void,
): Promise<boolean> {
  // SA4E-445 KK6: the worker was cut in the exploration phase — the
  // intermediate synthesis turn would burn the output budget for nothing.
  if (shouldSkipIntermediateSynthesis(state, sessionCtx)) {
    resetTurn?.();
    await runForcedTurn(host, state, opts, onToolEvent, onThinking, sessionCtx);
    return true;
  }
  const cut = await runIntermediateSynthesis(host, state, opts, onToolEvent, onThinking, sessionCtx, resetTurn);
  if (!cut) return false;
  // JJ12 AC#2: the forced turn is its OWN turn — reset before it so its
  // thinking never continues the synthesis turn's buffer.
  resetTurn?.();
  await runForcedTurn(host, state, opts, onToolEvent, onThinking, sessionCtx);
  return true;
}
