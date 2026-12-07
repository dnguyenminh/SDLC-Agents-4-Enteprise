/**
 * SA4E-445 — the FINALIZATION of ONE worker work loop.
 *
 * Extracted from worker-work-loop-run.ts (the ≤200-line budget). The order is
 * the contract: clean → Z3 verified report → Y3 thinking fallback → K1 incomplete → condense → notes.
 *
 * SA4E-445 AA1: the HOST-VERIFIED findings (`submit_finding` records that were
 * checked against the real source on disk) win over the Y3 fallback. A worker
 * that ran out of output budget must NOT ship its raw monologue as a report.
 *
 * SA4E-445 W1/K1: the post-loop finalization enforces strict priority:
 *   a. applyVerifiedFindings (host-verified findings, Z3) — nếu true ⇒ DỪNG, report hợp lệ.
 *   b. Nếu report **đã hợp lệ** (needsVerifiedReport === false, tức FINDINGS: <n> hoặc negative conclusion) ⇒ TUYỆT ĐỐI không sửa.
 *   c. Nếu **không** có report dùng được:
 *      - nếu có ≥1 verified read (theo verifiedReadFilesWithRanges, nguồn duy nhất P5) ⇒ dựng INCOMPLETE SYNTHESIS deterministic (KHÔNG có FINDINGS: 0, KHÔNG code bịa).
 *      - nếu KHÔNG có verified read ⇒ gán lại kết quả: state.result = applyThinkingFallback(state.result, state.lastThinking). Gọi hàm thật, gán kết quả.
 * Order ensures: FINDINGS: 0 / REFUTED / negative conclusions are NEVER overridden by incomplete synthesis.
 */
import { crossValidateWithTempKb } from '../session-host/temp-kb-validator.js';
import { recoverPeerSendReport, isIntentOnly, stripLeadingIntentChatter } from './worker-intent-filter.js';
import { stripRawToolCallXml } from './worker-raw-tool-call.js';
import { maybeCondenseFindings } from './worker-work-loop-synthesis.js';
import { budgetStopNote } from './worker-work-loop-budget.js';
import { applyVerifiedFindings, applyK1Fallback } from './worker-work-loop-k1-fallback.js';
import { stopped } from './worker-work-loop-state.js';
import type { PeerSessionTurnExecutor } from './types.js';
import type {
  WorkerFinalResult,
  WorkerLoopSessionContext,
  WorkerLoopState,
} from './worker-work-loop-types.js';

/** Strip the intent chatter and recover a report that was sent through peer_send. */
export function cleanReport(result: WorkerFinalResult): WorkerFinalResult {
  const cleaned = stripLeadingIntentChatter(recoverPeerSendReport(result.text, result.toolCalls));
  // SA4E-445 PHẦN 9 (CC3): the raw tool-call XML is never worker content.
  const withoutXml = stripRawToolCallXml(cleaned);
  return withoutXml === result.text ? result : { ...result, text: withoutXml };
}

/** Append the visible note of the budget that stopped the worker. */
export function withBudgetNote(result: WorkerFinalResult, state: WorkerLoopState): WorkerFinalResult {
  if (!state.budgetStop) return result;
  return { ...result, text: `${result.text.trim()}\n\n${budgetStopNote(state.budgetStop)}`.trim() };
}

/**
 * Publish the system-owned Temp-KB cross-validation block AS A TOOL EVENT.
 *
 * SA4E-445 PHẦN 9 — THE REPORT MUST STAY WORKER CONTENT:
 *   the old code APPENDED the `[TEMP-KB CROSS-VALIDATION …]` block to the
 *   worker's final report (UAT 2026-11-30, tab `4072cc67`: the coordinator
 *   received the system metadata as if the worker had written it). The block
 *   is now published as its own event — visible in the transcript, but never
 *   mixed into the report the coordinator parses.
 */
export function publishCrossValidation(
  result: WorkerFinalResult, sessionCtx?: WorkerLoopSessionContext,
  onToolEvent?: (e: import('../pi-event-mapper.js').ToolLiveEvent) => void,
): WorkerFinalResult {
  if (!sessionCtx?.sessionId) return result;
  const validation = crossValidateWithTempKb(sessionCtx.sessionId, result.text, sessionCtx.workspaceRoot);
  if (validation.totalTempKbEntries <= 0 || !validation.validationBlock) return result;
  const id = `temp-kb-cross-validation-${sessionCtx.sessionId}`;
  try {
    onToolEvent?.({ phase: 'start', id, name: 'temp-kb-cross-validation', args: { entries: validation.totalTempKbEntries } });
    onToolEvent?.({ phase: 'end', id, name: 'temp-kb-cross-validation', result: validation.validationBlock });
  } catch { /* the UI event must never break the worker */ }
  return result;
}

/** True when the worker collected something worth keeping. */
export function hasPartialResult(state: WorkerLoopState): boolean {
  return state.totalTools > 0 || (state.result.text ?? '').trim().length > 0;
}

/**
 * SA4E-445 W1/K1 — the post-loop finalization (clean → verified findings → Y3 fallback → K1 incomplete → condense → notes).
 *
 * Strict priority order (per AC blueprint L4872-4884, AC#3):
 *   1. cleanReport (strip intent chatter, tool-call XML)
 *   2. applyK1Fallback (verified findings Z3 → Y3 thinking fallback → K1 incomplete summary)
 *   3. maybeCondenseFindings (if not stopped)
 *   4. withBudgetNote (budget stop note)
 *   5. usedTokens (absolute context counter)
 *   6. publishCrossValidation (Temp-KB cross-validation as tool event)
 */
export async function finalizeResult(
  state: WorkerLoopState, host: PeerSessionTurnExecutor, opts: { turnOrigin: 'peer' },
  onToolEvent?: (e: import('../pi-event-mapper.js').ToolLiveEvent) => void,
  onThinking?: (text: string) => void,
  sessionCtx?: WorkerLoopSessionContext,
): Promise<WorkerFinalResult> {
  state.result = cleanReport(state.result);
  state.result = applyK1Fallback(state, sessionCtx);
  if (!stopped(sessionCtx)) {
    state.result = await maybeCondenseFindings(host, state.result, opts, onToolEvent, onThinking);
  }
  state.result = withBudgetNote(state.result, state);
  state.result = { ...state.result, usedTokens: state.usedTokens ?? state.result.usedTokens };
  return publishCrossValidation(state.result, sessionCtx, onToolEvent);
}

export { applyVerifiedFindings } from './worker-work-loop-k1-fallback.js';