/**
 * Generic size cap of ONE tool result, applied to EVERY tool before the result
 * enters the context (the `find`/`ls` cap in tool-feedback-scope.ts only
 * covered listings).
 *
 * LIVE EVIDENCE (session `19-17-04-973Z`, 2026-12-23, qwen-text 32K): a
 * `sandbox_exec` that printed a per-file line count returned 333 050 chars
 * (~95K tokens, 3× the whole window) — 12 times. Each one forced a deep
 * compaction ("Compaction · 262.8K in") and the session file grew to 10 MB.
 *
 * The cap is PROPORTIONAL to the tier: a quarter of the safe threshold of the
 * session (one result may never take more than ~25% of the usable budget).
 * HEAD + TAIL are kept — a build/test log carries its errors and summary at
 * the end, a listing carries its header at the start.
 */
import { eventText } from './tool-feedback-enoent.js';
import type { FeedbackResultEvent, FeedbackResultPatch } from './models/tool-feedback.js';

/** Share of the safe threshold one tool result may occupy. */
const RESULT_SHARE_OF_BUDGET = 0.25;
/** Chars per token (the chars/4 heuristic of the repo). */
const CHARS_PER_TOKEN = 4;
/** Never cap below this (a short error/summary always survives intact). */
const MIN_CAP_CHARS = 4_000;
/** Cap used when the session does not know its tier (a 32K-safe default). */
const DEFAULT_CAP_CHARS = 16_000;
/** Tools whose results are already budgeted by a dedicated policy (mem-search-budget.ts). */
const OWN_BUDGET_TOOLS: ReadonlySet<string> = new Set(['mem_search']);
/** Share of the kept text given to the tail (errors + summaries live there). */
const TAIL_SHARE = 0.4;

/**
 * The char cap of one result for a session with `safeThresholdTokens`.
 * @param safeThresholdTokens the safe token threshold of the tier (undefined ⇒ default)
 */
export function toolOutputCapChars(safeThresholdTokens?: number): number {
  if (typeof safeThresholdTokens !== 'number' || !(safeThresholdTokens > 0)) return DEFAULT_CAP_CHARS;
  return Math.max(MIN_CAP_CHARS, Math.floor(safeThresholdTokens * RESULT_SHARE_OF_BUDGET * CHARS_PER_TOKEN));
}

/** Keep the head and the tail of `text` within `cap` chars, with an omission note. */
export function headTailTruncate(text: string, cap: number): string {
  const tailLen = Math.floor(cap * TAIL_SHARE);
  const headLen = cap - tailLen;
  const omitted = text.length - headLen - tailLen;
  const note = `\n\n[truncated: ${omitted} of ${text.length} chars omitted from the middle — ` +
    'the output is too large for the context. Narrow the command (filter, limit, or write the result to a file and read only the part you need).]\n\n';
  return text.slice(0, headLen) + note + text.slice(text.length - tailLen);
}

/**
 * Cap an oversized tool result (after every other patch).
 * @param e the tool result event
 * @param prior the patch produced by the earlier rules (its text wins over the raw event)
 * @param safeThresholdTokens the safe token threshold of the tier
 * @returns the capped patch, or `prior` unchanged when the result fits
 */
export function toolOutputCapPatch(
  e: FeedbackResultEvent, prior: FeedbackResultPatch | undefined, safeThresholdTokens?: number,
): FeedbackResultPatch | undefined {
  // `mem_search` has its own budget-aware policy (keep 100% while it fits).
  if (OWN_BUDGET_TOOLS.has(e.toolName)) return prior;
  const text = prior ? prior.content.map((c) => c.text).join('\n') : eventText(e);
  const cap = toolOutputCapChars(safeThresholdTokens);
  if (!text || text.length <= cap) return prior;
  return { ...(prior ?? {}), content: [{ type: 'text', text: headTailTruncate(text, cap) }] };
}
