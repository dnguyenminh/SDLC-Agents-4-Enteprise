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
import { hasRawToolCallXml, stripRawToolCallXml } from './worker-raw-tool-call.js';
import { needsVerifiedReport } from './worker-work-loop-k1-fallback.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { PeerSessionTurnExecutor } from './types.js';
import type { WorkerFinalResult, WorkerLoopSessionContext, WorkerLoopState } from './worker-work-loop-types.js';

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
  return forcedSynthesisPrompt({
    scope: sessionCtx?.scope,
    verifiedFiles: verifiedReadFiles(state.result, sessionCtx?.workspaceRoot, sessionCtx),
    acceptedFindings: findings, result: state.result, sessionCtx,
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
 * LIVE EVIDENCE (E2E run `preuat-qwen16k-r3`): 5/5 workers (`682589f6`,
 * `81b91496`, `4f6cb231`, `5c1357b3`, `0fc8eadb`) ended their FORCED report
 * turn with `stop=stop, thk=0` — but the "report" was raw text:
 *
 *     <tool_call>
 *     <function=read_code_block>…</function>
 *     </tool_call>
 *
 * Raw tool-call XML carries no citation ⇒ the report is invalid ⇒ every one
 * of those workers fell back to `[INCOMPLETE SYNTHESIS]` (an honest, known
 * degradation — the report is LOST, never faked).
 *
 * THE RESCUE (ADDITIVE — NO guard is relaxed): the FIRST forced turn is NOT
 * changed (it still runs, it still locks the tools, it still counts the cap).
 * ONLY when that turn shipped raw tool-call XML AND the stripped text is
 * still NOT a report, ONE extra turn runs — the FORMAT REPAIR: report-only
 * (`lockAllTools: true`) + reasoning-off (`disableThinking: true`), a THREE
 * line prompt, and the files the worker already read as its ONLY source. The
 * repair NEVER invents a finding (its text must pass the SAME
 * `needsVerifiedReport` gate; an EMPTY repair is NEVER valid) and, when it is
 * still invalid, the OLD path is kept — the `[INCOMPLETE SYNTHESIS]` fallback
 * is NOT weakened. AT MOST ONE repair turn per forced turn — NO repair loop.
 */

/** The THREE lines of the format-repair prompt (the files are the ONLY source). */
export function formatRepairPrompt(files: readonly string[]): string {
  const list = files.length > 0 ? files.join(', ') : '(none)';
  return [
    'FORMAT REPAIR: your previous reply was raw tool-call XML, not a report.',
    'Reply with PLAIN MARKDOWN TEXT ONLY — no <tool_call>, no XML tags, no tool calls.',
    `Report ONLY what you verified in these already-read files (or "FINDINGS: 0" if none): ${list}`,
  ].join('\n');
}

/** True when the forced turn shipped raw XML AND the stripped text is NOT a report. */
export function needsFormatRepair(text: string | undefined): boolean {
  const t = text ?? '';
  if (!hasRawToolCallXml(t)) return false;
  return needsVerifiedReport(stripRawToolCallXml(t));
}

/** The options of the format-repair turn (report-only + the reasoning OFF). */
export function formatRepairOptions(
  opts: SynthesisTurnOptions,
): SynthesisTurnOptions & { synthesisMode: true; lockAllTools: true; disableThinking: true } {
  return { ...opts, synthesisMode: true, lockAllTools: true, disableThinking: true };
}

/** Adopt the repair text — ONLY when it is a VALID (non-empty) report. */
function adoptRepairText(state: WorkerLoopState, raw: string, usedTokens?: number): boolean {
  const plain = stripRawToolCallXml(raw);
  if (!plain || needsVerifiedReport(plain)) return false;
  state.result = { ...state.result, text: plain, usedTokens: usedTokens ?? state.result.usedTokens };
  state.usedTokens = usedTokens ?? state.usedTokens;
  debugLog('[WorkerFormatRepair] the repair turn rescued the report (plain text)');
  return true;
}

/** Run the ONE format-repair turn (the additive rescue of the raw XML report). */
export async function runFormatRepair(
  host: PeerSessionTurnExecutor,
  state: WorkerLoopState,
  opts: SynthesisTurnOptions,
  onToolEvent: ((e: ToolLiveEvent) => void) | undefined,
  sessionCtx: WorkerLoopSessionContext | undefined,
): Promise<boolean> {
  if (!needsFormatRepair(state.result.text)) return false;
  const files = verifiedReadFiles(state.result, sessionCtx?.workspaceRoot, sessionCtx);
  const repair = await host.promptTurn(formatRepairPrompt(files), formatRepairOptions(opts), onToolEvent, undefined);
  return adoptRepairText(state, repair.text ?? '', repair.usedTokens);
}
