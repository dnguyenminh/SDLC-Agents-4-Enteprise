/**
 * SA4E-445 Vòng 6.2 (HM2) — the BUDGET of the rolling fold.
 *
 * The fold must NEVER overflow the context window of the worker: the chunk
 * it sends to the LLM is derived from the REAL window (`nCtx`), never from a
 * hard-coded guess. The budget keeps a reserve for the prompt shell, for the
 * answer and for the overflow of the session itself.
 *
 * (Split out of worker-compaction-rolling-fold.ts — one concern per file.)
 */

/** The cap of the thinking the digest prompt carries (chars) — the FINAL cap. */
export const COMPACT_DIGEST_CHAR_LIMIT = 12_000;
/** The rough chars-per-token ratio of the local models (the budget maths). */
export const COMPACT_CHARS_PER_TOKEN = 3.5;
/** The tokens the fold prompt shell costs (the instructions + the file list). */
export const COMPACT_PROMPT_OVERHEAD = 500;
/** The tokens reserved for the answer of a fold call. */
export const COMPACT_OUTPUT_RESERVE = 2400;
/** The share of the context window kept free (the overflow reserve). */
export const COMPACT_CONTEXT_RESERVE_RATIO = 0.08;
/** The context window assumed when the worker has no detected one. */
export const COMPACT_DEFAULT_N_CTX = 16384;

/** The overflow-safe budget of ONE fold call. */
export interface CompactBudget {
  /** The context window the budget was derived from. */
  nCtx: number;
  /** The tokens the fold may spend on its INPUT. */
  safeInputTokens: number;
  /** The tokens of ONE fold chunk. */
  chunkTokenLimit: number;
  /** The chars of ONE fold chunk. */
  chunkCharLimit: number;
}

/** The rough token count of a text (the budget maths — never exact). */
export function estimateTokens(text: string): number {
  return Math.ceil((text ?? '').length / COMPACT_CHARS_PER_TOKEN);
}

/** The overflow-safe budget of the fold (derived from the REAL context window). */
export function compactBudget(nCtx?: number): CompactBudget {
  const window = typeof nCtx === 'number' && nCtx > 0 ? nCtx : COMPACT_DEFAULT_N_CTX;
  const safeInputTokens = Math.max(1, Math.floor(window * (1 - COMPACT_CONTEXT_RESERVE_RATIO))
    - COMPACT_PROMPT_OVERHEAD - COMPACT_OUTPUT_RESERVE);
  const chunkTokenLimit = Math.max(1024, Math.floor(Math.min(window * 0.60, safeInputTokens * 0.80)));
  return {
    nCtx: window, safeInputTokens, chunkTokenLimit,
    chunkCharLimit: Math.floor(chunkTokenLimit * COMPACT_CHARS_PER_TOKEN),
  };
}

/**
 * The cap of the thinking the digest prompt carries (chars) — DERIVED from the
 * budget of the REAL context window (SA4E-445 Vòng 6.2 — TA fix F2).
 *
 * WHY: the cap used to be a hard-coded 12.000 chars while the FAST PATH was
 * measured in CHARS too ⇒ a thinking of 20.000 chars (5.714 tokens — it DOES
 * fit the chunk budget of a 16.384-token window) was folded for nothing (one
 * wasted LLM call + the risk of the ratio guard rejecting it).
 *
 * THE PROOF that the fast path is never cut: the chunk budget satisfies
 * `chunkCharLimit <= cap` and `chunkTokenLimit >= 1024` ⇒ a text whose token
 * count fits the chunk budget ALWAYS fits the cap ⇒ the `slice()` of the
 * digest prompt is a NO-OP on the fast path (nothing is ever lost).
 */
export function digestCapChars(nCtx?: number): number {
  return Math.max(COMPACT_DIGEST_CHAR_LIMIT, compactBudget(nCtx).chunkCharLimit);
}

/** The two halves of a split text. */
export interface SentenceSplit {
  /** The oldest part (never empty when the input is not empty). */
  head: string;
  /** The rest of the text. */
  tail: string;
}

/** The index AFTER the last complete sentence of a window (0 = none). */
function lastSentenceBoundary(window: string): number {
  let best = 0;
  for (const mark of ['\n\n', '\n', '. ', '! ', '? ']) {
    const at = window.lastIndexOf(mark);
    if (at < 0) continue;
    best = Math.max(best, at + mark.length);
  }
  return Math.max(best, terminalMarkEnd(window));
}

/**
 * The index AFTER a terminal `.` / `!` / `?` — ONLY when the window ENDS
 * with it (nothing follows ⇒ it IS the end of a sentence).
 *
 * SA4E-445 Vòng 6.2 (HM2): the bare `.` used to be searched ANYWHERE ⇒ the
 * last dot of `ExpressionAstBuilder.ts:126` split the CITATION in two
 * (`...ExpressionAstBuilder.` + `ts:126 ...`). A terminal mark keeps the old
 * behaviour (the window ends with a complete sentence ⇒ it is cut there).
 */
function terminalMarkEnd(window: string): number {
  const last = window.slice(-1);
  if (last !== '.' && last !== '!' && last !== '?') return 0;
  return window.length;
}

/**
 * Split a text at its LAST complete sentence inside `maxChars`.
 *
 * The head is NEVER empty (a chunk without a sentence boundary still yields
 * at least one char) ⇒ the fold always makes progress.
 */
export function splitAtLastCompleteSentence(text: string, maxChars: number): SentenceSplit {
  const src = text ?? '';
  if (!src) return { head: '', tail: '' };
  if (src.length <= maxChars) return { head: src, tail: '' };
  const window = src.slice(0, Math.max(1, maxChars));
  const cut = Math.max(1, Math.min(window.length, lastSentenceBoundary(window) || Math.max(1, maxChars)));
  return { head: src.slice(0, cut), tail: src.slice(cut) };
}
