/**
 * SA4E-445 K1 — Fallback logic for worker work loop finalization.
 *
 * Extracted from worker-work-loop-finalize.ts to keep functions ≤20 lines body.
 * Contains: needsVerifiedReport, applyVerifiedFindings, applyK1Fallback.
 */
import { isRawThinkingText, verifiedFindingsReport } from './worker-verified-report.js';
import { isIntentOnly } from './worker-intent-filter.js';
import { hasStructuredFinding, hasNegativeConclusion } from './worker-report-shape.js';
import { applyThinkingFallback } from './worker-thinking-fallback.js';
import { incompleteSummaryWithReadFiles } from './worker-work-loop-incomplete-summary.js';
import { acceptedFindings } from './worker-thinking-cap.js';
import type { WorkerLoopState, WorkerLoopSessionContext, WorkerFinalResult } from './worker-work-loop-types.js';

/**
 * True when the worker text needs the Z3 verified findings report.
 *
 * The old gate only accepted a RAW THINKING text, but the report gate
 * (applyThinkingFallback) also accepts an INTENT-ONLY text and a prose
 * without the FINDINGS: <n> sentinel. The two gates disagreed ⇒ the Z3
 * report (verifiedFindingsReport) was skipped and the raw thinking was
 * shipped instead — the quote-matched findings were LOST.
 */
export function needsVerifiedReport(text: string, lastThinking?: string): boolean {
  return isRawThinkingText(text, lastThinking)
    || isIntentOnly(text)
    || (!hasStructuredFinding(text) && !hasNegativeConclusion(text));
}

/**
 * SA4E-445 AA1 — the Z3 report (the HOST-VERIFIED findings) wins over Y3.
 *
 * When the synthesis turn produced no real report (raw monologue, empty
 * text, an intent-only sentence or prose without the sentinel), the report is
 * rebuilt from the submit_finding records — every one of them was checked
 * against the real source on disk.
 *
 * @returns true when the report was replaced.
 */
export function applyVerifiedFindings(state: WorkerLoopState, sessionCtx?: WorkerLoopSessionContext): boolean {
  const text = state.result.text ?? '';
  if (!needsVerifiedReport(text, state.lastThinking)) return false;
  const report = verifiedFindingsReport(acceptedFindings(sessionCtx?.parentTabId, sessionCtx?.workspaceRoot, sessionCtx?.sessionId));
  if (!report) return false;
  state.result = { ...state.result, text: report };
  return true;
}

/**
 * SA4E-445 K1 — the post-loop fallback chain after verified findings.
 *
 * Order (per AC blueprint L4872-4884, AC#3):
 *   1. If report already valid (needsVerifiedReport === false) ⇒ keep as-is.
 *   2. Try applyVerifiedFindings (Z3) — if true ⇒ stop, report valid.
 *   3. Y3 thinking fallback: state.result = applyThinkingFallback(...) — GÁN KẾT QUẢ.
 *   4. K1 incomplete summary — only when no valid report AND verified reads exist.
 *
 * @returns The final WorkerFinalResult after fallback chain.
 */
export function applyK1Fallback(state: WorkerLoopState, sessionCtx: WorkerLoopSessionContext | undefined): WorkerFinalResult {
  const text = state.result.text ?? '';
  if (!needsVerifiedReport(text, state.lastThinking)) return state.result;
  if (applyVerifiedFindings(state, sessionCtx)) return state.result;
  state.result = applyThinkingFallback(state.result, state.lastThinking);
  const summary = incompleteSummaryWithReadFiles(state, sessionCtx);
  if (summary) return { ...state.result, text: summary };
  return state.result;
}

export type { WorkerFinalResult } from './worker-work-loop-types.js';