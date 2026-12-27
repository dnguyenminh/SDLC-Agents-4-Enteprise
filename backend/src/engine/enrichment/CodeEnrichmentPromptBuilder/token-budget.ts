/**
 * Token budgeting helpers for enrichment prompts.
 * Extracted from CodeEnrichmentPromptBuilder (BR-18) — pure functions, no behavior change.
 * SA4E-387: capTotalPrompt accepts dynamic budget instead of hardcoded PROMPT_TOKEN_CAP.
 */

import type { LLMMessage } from '../../../modules/memory/llm/types.js';

/**
 * Approx characters per token (~3) — matches TokenBudgetManager.estimateTokens
 * and `token-estimator.ts` (`CONSERVATIVE_CHARS_PER_TOKEN`).
 * SA4E-468: the ratio moved from 4 to 3.0. The old `char/4` heuristic
 * UNDER-estimated the dense Pega prompts by at least 6.7 % and let 14,886
 * prompts exceed the provider's 32,768-token context window (TDD §5.1).
 * Word-count was unreliable for dense code/JSON (a single space-free field could be
 * tens of thousands of tokens yet count as one "word"), which caused prompts to blow
 * past the model context window (exceed_context_size_error).
 */
export const CHARS_PER_TOKEN = 3.0;

/** Maximum token estimate for body text sent to LLM (fallback when no inputBudget). */
export const MAX_BODY_TOKENS = 4000;

/**
 * Hard cap on the TOTAL prompt (system + user) in tokens, as a last-resort guard
 * against accumulation (body + existing pseudo code + schema + signature). Sized well
 * under a typical model input window (e.g. 65536), leaving headroom for the model's
 * completion (`maxTokens`). Override via LLM_ENRICH_PROMPT_TOKEN_CAP.
 * SA4E-387: This is now a FALLBACK only. Dynamic inputBudget takes precedence.
 */
export const PROMPT_TOKEN_CAP = (() => {
  const parsed = parseInt(process.env.LLM_ENRICH_PROMPT_TOKEN_CAP || '', 10);
  return Number.isFinite(parsed) && parsed > 500 ? parsed : 24000;
})();

/** Estimate token count (~3 chars/token), consistent with TokenBudgetManager. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/**
 * Truncate text to an estimated token budget. Char-based (not word-based): a single
 * space-free blob (e.g. minified JSON or inline Java) is a few "words" but many
 * tokens, so word-count let huge bodies through — the root cause of context overflow.
 * @param text Content to bound.
 * @param maxTokens Max estimated tokens to keep.
 * @returns The text if it fits, else a char-truncated prefix with an ellipsis marker.
 */
export function truncateToTokens(text: string, maxTokens: number): string {
  if (estimateTokens(text) <= maxTokens) return text;
  const maxChars = Math.max(0, maxTokens * CHARS_PER_TOKEN);
  return text.slice(0, maxChars) + '...';
}

/**
 * Enforce prompt token budget across system + user messages. The system prompt is
 * fixed instructions and kept intact; only the user message (which carries the
 * variable, untrusted content) is truncated to fit the remaining budget. Truncation
 * is char-based so dense/space-free content is also cut.
 * SA4E-387: Accepts optional `budget` parameter. Falls back to PROMPT_TOKEN_CAP if not provided.
 * @param messages Array of LLM messages
 * @param budget Optional dynamic token budget (inputBudget from BudgetGuard). If not provided, uses PROMPT_TOKEN_CAP.
 */
export function capTotalPrompt(messages: LLMMessage[], budget?: number): LLMMessage[] {
  const effectiveBudget = budget ?? PROMPT_TOKEN_CAP;
  const total = messages.reduce((sum, m) => sum + estimateTokens(m.content), 0);
  if (total <= effectiveBudget) return messages;

  const systemTokens = messages
    .filter((m) => m.role === 'system')
    .reduce((sum, m) => sum + estimateTokens(m.content), 0);
  // Reserve the system budget; give the rest to the (single) user message.
  const userBudget = Math.max(200, effectiveBudget - systemTokens);
  return messages.map((m) =>
    m.role === 'user'
      ? { ...m, content: truncateToTokens(m.content, userBudget) }
      : m,
  );
}