/**
 * SA4E-445 — output-token budget for short internal LLM calls (strategy
 * decider, findings selector).
 *
 * Root cause (UAT 01:32, tab bde39eaf): the local model (qwen-text via LM
 * Studio) is a REASONING model — `max_tokens` covers its hidden reasoning AND
 * the visible answer. With max_tokens=200 it spent ~170 tokens reasoning, hit
 * finish_reason=length and returned truncated JSON ("…","roles"), so the
 * decider failed open to DIRECT and no worker was ever spawned.
 */

/**
 * Tokens reserved for hidden reasoning on top of the visible answer.
 * Measured: ~120-200 reasoning tokens for the decider prompt; 1024 leaves
 * margin for longer prompts without letting a runaway reply grow unbounded.
 */
export const REASONING_HEADROOM_TOKENS = 1024;

/**
 * max_tokens for a call whose visible answer needs `answerTokens`.
 * @param answerTokens - Tokens the visible answer itself needs
 * @returns answerTokens + reasoning headroom
 */
export function withReasoningHeadroom(answerTokens: number): number {
  return Math.max(1, Math.ceil(answerTokens)) + REASONING_HEADROOM_TOKENS;
}
