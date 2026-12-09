/**
 * SA4E-445 Vòng 6.2 (HM2) — the EARLY STOP + the effective chunk of the fold.
 *
 * THE DEFECTS IT FIXES (measured by the SM on the live run):
 *   - the fold ran ONE EXTRA pass for a short tail (1.932 chars) and the
 *     ratio guard REJECTED it (the reply was 1.781 chars ⇒ 509 tokens, but
 *     the guard compared it with the 552 tokens of the TAIL alone ⇒
 *     509 >= 552 × 0.75 ⇒ the whole fold was thrown away);
 *   - the chunk the fold sent did NOT account for the running summary (the
 *     summary is PART of the prompt ⇒ the prompt could overflow the window).
 *
 * THE RULES:
 *   1. the summary + the pending that already fit ONE chunk ⇒ the fold STOPS
 *      (the assembly merges them — one LLM call is saved);
 *   2. the chunk the fold sends leaves the room of the running summary.
 */
import { estimateTokens } from './worker-compaction-fold-budget.js';

/** The state the early stop + the effective chunk need. */
export interface FoldStopState {
  /** The compressed content of the blocks folded so far. */
  summary: string;
  /** The blocks that are NOT folded yet (the oldest first). */
  pending: string;
  /** The cap of the FINAL text (the digest budget). */
  cap: number;
  /** The tokens ONE fold chunk may carry. */
  chunkTokenLimit: number;
  /** The chars ONE fold chunk may carry. */
  chunkCharLimit: number;
}

/**
 * True when the summary + the pending already fit ONE chunk (no more fold).
 *
 * The check is the REAL one: the joined text must fit the token budget of the
 * chunk AND the cap of the digest (the assembly never exceeds the cap).
 */
export function fitsInOnePass(state: FoldStopState): boolean {
  if (!state.summary || !state.pending) return false;
  const joined = `${state.summary}\n\n${state.pending}`;
  if (estimateTokens(joined) > state.chunkTokenLimit) return false;
  return state.summary.length + 2 + state.pending.length <= state.cap;
}

/** The chars ONE fold chunk may carry (the running summary takes its room). */
export function effectiveChunkChars(state: FoldStopState): number {
  return Math.max(1024, state.chunkCharLimit - state.summary.length);
}
