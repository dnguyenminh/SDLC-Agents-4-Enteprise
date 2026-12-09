/**
 * SA4E-445 Vòng 6.2.2 (HM6) — the BUDGET of the compaction block.
 *
 * THE DEFECT (measured by the SM on the live run, 33 real blocks):
 *   the block was capped by a HARD-CODED `MAX_COMPACTION_CHARS = 1600`
 *   (median 1.422 chars, max 1.638) ⇒ the block was SQUEEZED ⇒ the depth was
 *   lost even though the context window had room for it.
 *
 * THE FIX (requirement B): the budget is DERIVED from the REAL context window
 * (`nCtx`) — a small window gets a small block, a big window gets the cap —
 * and the cap itself grew from 1.600 to 4.000 chars.
 *
 * THE SHARES (requirement B): every section has a WEIGHT, so the sections
 * that carry the conclusions (Decisions 25 % + Important Context 20 %) get
 * more room than the ones the host already knows (Objective 5 %).
 */
import { COMPACT_CHARS_PER_TOKEN, COMPACT_DEFAULT_N_CTX } from './worker-compaction-fold-budget.js';

/** The hard cap of the compaction block (chars) — it competes with the context it frees. */
export const MAX_COMPACTION_CHARS = 4000;

/** The share of the context window the block may occupy (chars per token × tokens). */
export const COMPACTION_BLOCK_WINDOW_SHARE = 0.15;

/** The chars the block header reserves (the header line + the newline). */
export const COMPACTION_HEADER_RESERVE_CHARS = 120;

/** The weight of every section (the sum is 100). */
export const COMPACTION_SECTION_WEIGHTS: Record<string, number> = {
  Objective: 5,
  Requirements: 9,
  Decisions: 25,
  'Work State': 14,
  'Next Move': 8,
  'Relevant Files': 19,
  'Important Context': 20,
};

/**
 * The budget of the block (chars) — DERIVED from the REAL context window.
 *
 * `nCtx` undefined ⇒ the default window (16.384 tokens) ⇒ 4.000 chars.
 * `nCtx = 4096` ⇒ 2.150 chars; `nCtx = 2048` ⇒ 1.075 chars.
 *
 * @param nCtx - The context window of the worker tab (tokens).
 * @returns The number of chars the whole block may occupy.
 */
export function compactionBlockBudget(nCtx?: number): number {
  const window = typeof nCtx === 'number' && nCtx > 0 ? nCtx : COMPACT_DEFAULT_N_CTX;
  const fromWindow = Math.floor(window * COMPACT_CHARS_PER_TOKEN * COMPACTION_BLOCK_WINDOW_SHARE);
  return Math.max(1, Math.min(MAX_COMPACTION_CHARS, fromWindow));
}

/**
 * The budget of every section (chars) — the weights decide the share.
 *
 * The weight of a section carries its OWN title + newline overhead, so the
 * sum of the shares never exceeds `total` (the block header is reserved
 * separately by the builder).
 *
 * @param total - The budget of the whole block (chars).
 * @returns The budget of each section (the sum is exactly `total`).
 */
export function sectionBudgets(total: number): Record<string, number> {
  const pool = Math.max(0, total);
  const out: Record<string, number> = {};
  let assigned = 0;
  for (const [title, weight] of Object.entries(COMPACTION_SECTION_WEIGHTS)) {
    const share = Math.floor((pool * weight) / 100);
    out[title] = share;
    assigned += share;
  }
  out['Decisions'] = (out['Decisions'] ?? 0) + (pool - assigned);
  return out;
}
