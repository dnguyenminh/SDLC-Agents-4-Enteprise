/**
 * SA4E-445 Vòng 6.2 (TA fix F1 + F2) — the ASSEMBLY of the folded text.
 *
 * Two PURE decisions (no LLM, no clock) of the rolling fold:
 *
 *   1. the FAST PATH — a thinking that already fits the chunk budget of the
 *      REAL window needs NO fold (the budget is measured in TOKENS, never in
 *      chars: a thinking of 20.000 chars is 5.714 tokens, which FITS the
 *      9.738-token chunk budget of a 16.384-token window ⇒ one wasted LLM
 *      call + the risk of the ratio guard rejecting it, for NOTHING);
 *
 *   2. the FINAL TEXT — it NEVER exceeds the digest cap and the summary (the
 *      compressed OLD history) ALWAYS survives it: the summary comes FIRST
 *      (it is the oldest, the most compressed knowledge) and the TAIL of the
 *      pending (the NEWEST raw text) fills the room that is left.
 *
 * (Split out of worker-compaction-rolling-fold.ts — one concern per file.)
 */
import { compactBudget, estimateTokens } from './worker-compaction-fold-budget.js';

/**
 * True when the thinking already fits the chunk budget (the FAST PATH).
 */
export function fitsFastPath(text: string, nCtx?: number): boolean {
  return estimateTokens(text) <= compactBudget(nCtx).chunkTokenLimit;
}

/**
 * The final text of the fold (the SUMMARY first, then the newest raw text).
 *
 *   - no summary ⇒ the pending alone (its TAIL — the newest text);
 *   - `summary.length >= cap` ⇒ the head of the summary alone (the oldest
 *     compressed history is the head of the summary);
 *   - else ⇒ `summary + "\n\n" + pending.slice(-room)` — the room is what is
 *     left of the cap and the TAIL of the pending (the NEWEST raw text) is
 *     what fills it ⇒ the final text is `cap` chars at most.
 */
export function assembleFold(pending: string, summary: string, cap: number): string {
  if (!summary) return pending.slice(-cap);
  if (summary.length >= cap) return summary.slice(0, cap);
  const room = cap - summary.length - 2;
  if (room <= 0) return summary.slice(0, cap);
  return `${summary}\n\n${pending.slice(-room)}`;
}
