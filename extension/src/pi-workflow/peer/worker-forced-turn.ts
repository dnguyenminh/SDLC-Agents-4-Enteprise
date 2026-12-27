/**
 * SA4E-445 — the FORCED report turn of ONE worker (the turn that WRITES the
 * report) + the shared helpers of the synthesis turns.
 *
 * (Split out of worker-synthesis-turn.ts — the file grew past the 200-line repo
 * standard when the KK6 pivot added the "skip the intermediate synthesis turn"
 * branch. One concern per file.)
 *
 * THE FORCED TURN (`lockAllTools: true`):
 *   - every tool is locked at the SDK layer (`submit_finding` is NOT available);
 *   - the host turns the thinking OFF (KK1) ⇒ the model writes the report
 *     instead of ruminating;
 *   - the thinking cap is COUNTED but NEVER aborts the turn (`abortOnCap:
 *     false`) — an aborted turn always ends with `textLen = 0` ⇒ a forced turn
 *     that is aborted can NEVER write the report it was born to write
 *     (UAT 2026-12-01: the synthesis turn died at 2.402 thinking chars and the
 *     forced turn at 4.805 — both `textLen = 0`, no report at all);
 *   - the prompt carries the SCOPE + the files the worker really read (BB1) —
 *     it can never invent a path outside the repository.
 */
import { maybeCompactForHeadroom, noteHeadroomTrip, publishTripCompaction } from './worker-context-compaction.js';
import { mergeTurns, verifiedReadFiles } from './worker-work-loop-merge.js';
import { reportContext } from './worker-work-loop-state.js';
import { debugLog } from '../../debug-logger.js';
import {
  acceptedFindings, forcedSynthesisPrompt, withWorkerThinkingCap, WORKER_FORCED_THINKING_CHARS,
} from './worker-thinking-cap.js';
import { runFormatRepair } from './worker-format-repair.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { PeerSessionTurnExecutor } from './types.js';
import type { WorkerFinalResult, WorkerLoopSessionContext, WorkerLoopState } from './worker-work-loop-types.js';

export {
  formatRepairOptions,
  formatRepairPrompt,
  needsFormatRepair,
  runFormatRepair,
} from './worker-format-repair.js';

/** The options shared by the synthesis turns. */
export interface SynthesisTurnOptions {
  turnOrigin: 'peer';
}

/**
 * SA4E-445 BB2 — the options of a synthesis turn.
 *
 * `synthesisMode` locks every tool at the SDK layer and disables the
 * exploration headroom brake: the turn writes the report, it never explores.
 * `lockAllTools` = true empties the active set completely (forced turn —
 * `submit_finding` is NOT available).
 */
export function synthesisOptions(
  opts: SynthesisTurnOptions,
  lockAllTools = false,
): SynthesisTurnOptions & { synthesisMode: true; lockAllTools?: boolean } {
  return { ...opts, synthesisMode: true, ...(lockAllTools ? { lockAllTools: true } : {}) };
}

/** Merge ONE synthesis turn into the state + publish its compaction block. */
export async function absorbTurn(
  state: WorkerLoopState,
  sessionCtx: WorkerLoopSessionContext | undefined,
  turn: WorkerFinalResult,
  onToolEvent?: (e: ToolLiveEvent) => void,
): Promise<void> {
  state.result = mergeTurns(state.result, turn);
  noteHeadroomTrip(state, turn);
  await publishTripCompaction(state, sessionCtx, onToolEvent, true);
  state.usedTokens = turn.usedTokens ?? state.usedTokens;
  reportContext(state, sessionCtx);
}

/** SA4E-445 PHẦN 17: the cap state was counted but never READ — log it. */
function logForcedCap(cap: { capped: boolean; chars: number }): void {
  if (!cap.capped) return;
  debugLog(`[WorkerSynthesis] the forced report turn crossed the thinking cap (${cap.chars} chars, not aborted)`);
}

/** The forced prompt: the report-only directive + the scope + the accepted ids. */
function forcedPromptOf(state: WorkerLoopState, sessionCtx?: WorkerLoopSessionContext): string {
  const findings = acceptedFindings(sessionCtx?.parentTabId, sessionCtx?.workspaceRoot, sessionCtx?.sessionId);
  
  // SA4E-445 fix #6: infer taskType from worker role for appropriate report protocol
  const role = sessionCtx?.role ?? '';
  let taskType: 'audit' | 'measurement' | 'synthesis' = 'audit';
  if (role === 'ba-agent' || role === 'ta-agent' || role === 'ui-agent') taskType = 'synthesis';
  // dev/security/qa/sa-agent workers are the REVIEW workers of the delegation (file:line
  // findings + `FINDINGS: <n>`): they keep the 'audit' protocol. A role can not tell a
  // measurement task, so 'measurement' is never inferred from the role alone.
  
  return forcedSynthesisPrompt({
    scope: sessionCtx?.scope,
    verifiedFiles: verifiedReadFiles(state.result, sessionCtx?.workspaceRoot, sessionCtx),
    acceptedFindings: acceptedFindings(sessionCtx?.parentTabId, sessionCtx?.workspaceRoot, sessionCtx?.sessionId),
    result: state.result,
    sessionCtx,
    taskType,
  });
}

/**
 * Run the ONE forced synthesis turn (the report-only directive).
 *
 * SA4E-445 KK6: this is the turn a worker that was ALREADY CUT during the
 * exploration runs INSTEAD of the intermediate synthesis turn (UAT `6b8fcb54`:
 * 16/17 workers ran TWO aborted turns — the intermediate one was cut for
 * nothing, ≈50 s of the wall-clock per worker).
 *
 * SA4E-445 Vòng 6 — TRỤ CỘT 4: after the FIRST forced turn, the ONE-SHOT
 * format repair runs (see `runFormatRepair`) — it is ADDITIVE, no guard moves.
 */
export async function runForcedTurn(
  host: PeerSessionTurnExecutor,
  state: WorkerLoopState,
  opts: SynthesisTurnOptions,
  onToolEvent: ((e: ToolLiveEvent) => void) | undefined,
  onThinking: ((text: string) => void) | undefined,
  sessionCtx: WorkerLoopSessionContext | undefined,
): Promise<void> {
  // SA4E-445 PHẦN 16 (`II2` L2) — the forced turn is NOT killed by the cap.
  const cap = withWorkerThinkingCap({
    cap: WORKER_FORCED_THINKING_CHARS, abort: () => host.abort?.(), onThinking, abortOnCap: false,
  });
  // SA4E-445 BB1: the forced prompt carries the SCOPE + the files the worker
  // really read — it can never invent a path outside the repository.
  const prompt = forcedPromptOf(state, sessionCtx);
  // SA4E-445 Vòng 6.2 (HM1) — THE COMPACTION + THE DIGEST COME FIRST:
  //   they used to be published only INSIDE the continuation loop, so a
  //   worker that was CUT in its first turn NEVER received a digest — the
  //   reasoning that the eviction destroys was lost with nothing to carry
  //   it into the forced report turn. The digest is now built (and injected)
  //   BEFORE the forced turn runs.
  const promptWithDigest = await maybeCompactForHeadroom(state, prompt, sessionCtx, onToolEvent, true);
  // SA4E-445 JJ11: forced turn locks 100% of tools — submit_finding is NOT available.
  const forced = await host.promptTurn(promptWithDigest, synthesisOptions(opts, true), onToolEvent, cap.onThinking);
  logForcedCap(cap);
  await absorbTurn(state, sessionCtx, forced, onToolEvent);
  // SA4E-445 Vòng 6 — TRỤ CỘT 4: the ONE-SHOT format repair (additive).
  await runFormatRepair(host, state, opts, onToolEvent, sessionCtx);
}

/**
 * SA4E-445 Vòng 6 — TRỤ CỘT 4 — the ONE-SHOT Format-Repair turn.
 *
 * The repair turn itself lives in `worker-format-repair.ts` (it carries the
 * evidence block + the inlined source excerpt as of SA4E-445 r25/F2, and the
 * file budget of this one is spent on the FORCED turn). It is re-exported
 * here so every existing import of `worker-forced-turn.js` keeps working.
 */
