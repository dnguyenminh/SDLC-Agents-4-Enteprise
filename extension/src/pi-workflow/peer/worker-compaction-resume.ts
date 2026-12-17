/**
 * SA4E-454 dot 8.5 Muc 3 — the Compact → Shrink → CONTINUE decision of the
 * worker work loop (split out of worker-work-loop-run.ts).
 *
 * LIVE EVIDENCE (`dfbfb54d`): 9/11 workers hit `TOKEN_HEADROOM_REACHED` at
 * 35–58% context, the OLD path forced a synthesis turn and LOCKED every tool
 * ⇒ 0/8 Doers submitted a finding. Now a HIGH-window headroom stop calls the
 * REAL `session.compact()`; on a REAL shrink (< 65% usable) the loop CONTINUES
 * from the `Next Move` section with the tools OPEN.
 */
import { usableFromNCtx } from '../../pi-agent/proportional-budget.js';
import { COMPACT_RESUME_PROMPT, compactResumeEligible } from './worker-work-loop-policy.js';
import { reportContext } from './worker-work-loop-state.js';
import { loadLedger } from './evidence-ledger.js';
import { clearCoveredReads } from '../session-host/repetitive-guard-covered-tracker.js';
import { markCompactedReads } from '../session-host/evicted-reads-tracker.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { PeerSessionTurnExecutor } from './types-session.js';
import type { WorkerLoopSessionContext, WorkerLoopState } from './worker-work-loop-types.js';

/** The shape of the host's `compact()` result (the narrowed contract). */
interface HostCompactResult { tokensBefore?: number; tokensAfter?: number; summary?: string }

/** K tokens (1 decimal) for the `Compaction · X in · Y out` header. */
function fmtK(tokens: number | undefined): string {
  const n = Math.max(0, tokens ?? 0);
  return `${Math.round(n / 100) / 10}K`;
}

/**
 * Emit the `context-compaction` UI block of a SUCCESSFUL compact cycle
 * (best-effort — `host.compact()` runs BETWEEN turns, when the turn pump has
 * already unsubscribed, so the user would otherwise never see the 7-section
 * summary that just shrank the context).
 *
 * SA4E-454 dot 8.7 Muc 1 — the SAME `start`/`end` pair as
 * `publishTripCompaction`: without the `start` the webview router drops the
 * block (no matching tool entry to update).
 */
function emitCompactionBlock(
  state: WorkerLoopState, res: HostCompactResult, onToolEvent?: (e: ToolLiveEvent) => void,
): void {
  if (!onToolEvent) return;
  const outTokens = Math.ceil((res.summary ?? '').length / 4);
  const header = `Compaction · ${fmtK(res.tokensBefore ?? state.result.usedTokens)} in · ${fmtK(outTokens)} out`;
  const id = `compaction-resume-${state.compactionCycles ?? 1}`;
  try {
    onToolEvent({
      phase: 'start', id, name: 'context-compaction',
      args: { reason: 'compact-resume', tokensBefore: res.tokensBefore ?? state.result.usedTokens },
    });
    onToolEvent({
      phase: 'end', id, name: 'context-compaction',
      isError: false, result: `${header}\n\n${res.summary ?? ''}`,
    });
  } catch { /* the UI block must never break the loop */ }
}

/**
 * SA4E-454 dot 8.6 Muc 1 — a successful compact between two turns opens a NEW
 * context epoch for the CIRCUIT BREAKER too: the covered-read counter resets
 * and every ledger file-read range earns ONE recovery read (the re-read of a
 * lost range is legitimate, live `01a280f4`).
 */
function markCompactedEpoch(sessionId?: string, workspaceRoot?: string): void {
  if (!sessionId) return;
  clearCoveredReads(sessionId);
  if (!workspaceRoot) return;
  try { markCompactedReads(sessionId, loadLedger(sessionId, workspaceRoot)?.entries ?? []); }
  catch { /* the epoch reset must never break the resume */ }
}

/**
 * TRUE (and mutate `state` for the next turn) when the loop may continue after
 * a REAL compact: eligibility checked, `session.compact()` succeeded and the
 * context dropped below 65% of usable. Any failure → `false` (the loop falls
 * back to the synthesis turn).
 */
export async function compactAndResume(
  host: PeerSessionTurnExecutor, state: WorkerLoopState, sessionCtx?: WorkerLoopSessionContext,
  onToolEvent?: (e: ToolLiveEvent) => void,
): Promise<boolean> {
  if (!compactResumeEligible(state, sessionCtx, host)) return false;
  const nCtx = sessionCtx!.nCtx!;
  let res: HostCompactResult | undefined;
  try { res = await host.compact?.(); } catch { return false; }
  const after = res?.tokensAfter;
  if (typeof after !== 'number' || after <= 0) return false;
  if (after >= Math.floor(usableFromNCtx(nCtx) * 0.65)) return false;
  state.compactionCycles = (state.compactionCycles ?? 0) + 1;
  state.usedTokens = after;
  state.result.usedTokens = after;
  state.continuePrompt = COMPACT_RESUME_PROMPT;
  markCompactedEpoch(sessionCtx!.sessionId, sessionCtx!.workspaceRoot);
  reportContext(state, sessionCtx);
  emitCompactionBlock(state, res ?? {}, onToolEvent);
  return true;
}

/** The resume prompt of a successful cycle (re-exported for the loop). */
export { COMPACT_RESUME_PROMPT };