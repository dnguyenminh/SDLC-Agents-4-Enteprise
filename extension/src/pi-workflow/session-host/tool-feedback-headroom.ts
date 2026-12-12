/**
 * SA4E-445 vá 4 (P1) — the HEADROOM of the live context.
 *
 * THE MEASURED DEFECT: the compaction decision compared the CHAT (the
 * transcript WITHOUT the mem payloads) with the threshold of the tier. Two
 * `mem_search` calls in ONE turn (consecutive or parallel) therefore measured
 * the SAME chat: the first payload (kept 100% because it fitted) was invisible
 * to the second one ⇒ the second payload was kept raw as well ⇒ the context
 * grew to 8.500 tokens on a 5.500-token tier and the turn died with
 * `TOKEN_HEADROOM_REACHED` before the transcript compaction could run.
 *
 * THE FIX (two numbers, one place):
 *   - `lastContextTokens` — the tokens of the WHOLE transcript at the last
 *     `context` event (the chat + the mem payloads that are already in it);
 *   - `inTurnAddedTokens` — the tokens the results ACCEPTED in this turn added
 *     to the context (the POST-PATCH size — a compacted payload costs its
 *     compacted size, never its raw size).
 *
 * The threshold check is then
 * `lastContextTokens + inTurnAddedTokens + resultTokens <= safe`.
 *
 * WHY A SEPARATE MODULE: the tool-feedback extension (the patch that reaches
 * the transcript) owns the wiring; the ACCOUNTING lives here (one concern per
 * file — the repo standard).
 */
import { transcriptTokensOfMessages } from './mem-search-chat-tokens.js';
import { textTokens } from './mem-search-budget.js';

/** The text parts of a tool result (the text joined). */
function textOf(parts: ReadonlyArray<{ type: string; text?: string }>): string {
  return parts.map((c) => c.text ?? '').join('\n');
}

/**
 * The tokens a result occupies in the context AFTER the patch.
 *
 * @param e - The raw tool result
 * @param patch - The patch that replaces it (undefined = the raw stays)
 */
export function resultTokensOf(
  e: { content: ReadonlyArray<{ type: string; text?: string }> },
  patch?: { content: ReadonlyArray<{ type: string; text?: string }> },
): number {
  return textTokens(textOf(patch ? patch.content : e.content));
}

/** The headroom of the live context (the transcript + the results of this turn). */
export class ContextHeadroom {
  /** The tokens of the whole transcript at the last `context` event. */
  private lastContextTokens = 0;
  /** The tokens the results accepted in THIS turn added to the context. */
  private inTurnAddedTokens = 0;

  /** A new context event: the transcript is the truth again. */
  observeContext(messages: ReadonlyArray<unknown>): void {
    this.lastContextTokens = transcriptTokensOfMessages(messages);
    this.inTurnAddedTokens = 0;
  }

  /** A new turn: the results of the previous turn are in the transcript. */
  reset(): void {
    this.inTurnAddedTokens = 0;
  }

  /** The tokens the context holds BEFORE the next result enters it. */
  usedTokens(): number {
    return this.lastContextTokens + this.inTurnAddedTokens;
  }

  /** The tokens of a result that entered the context (post-patch). */
  addAccepted(tokens: number): void {
    this.inTurnAddedTokens += tokens;
  }
}
