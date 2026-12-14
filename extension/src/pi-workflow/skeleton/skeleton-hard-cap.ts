/**
 * SA4E-454 1D-4a — the HARD cap of the skeleton per context window.
 *
 * The static 70%-of-staticBudget cap (`skeletonCap`) scales with the RESERVED
 * budget, not with the real window: on a 32K/64K/128K model the reserved
 * static budget can exceed what the skeleton should ever eat. This module
 * maps the REAL nCtx to a hard cap (in CHARS, converted with the wire
 * estimator chars/4):
 *
 *   nCtx ≤ 16384        → undefined (the staticBudget cap rules, byte-exact)
 *   16385 .. 32768      → 24_000 chars  →  6_000 tokens
 *   32769 .. 65536      → 36_000 chars  →  9_000 tokens
 *   ≥ 65537             → 48_000 chars  → 12_000 tokens (cắt workspace-skeleton
 *                         198K chars xuống 48K chars — spec RFC dòng 80/141
 *                         đơn vị là CHARS, không phải tokens)
 *
 * The provider applies `Math.min(cap, Math.floor(hardCapChars / 4))`.
 */
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../pi-agent/model-router.js';

/** The hard-cap tiers (chars), first tier whose maxNCtx covers nCtx wins. */
const HARD_CAP_CHARS_BY_TIER: ReadonlyArray<{ maxNCtx: number; chars: number }> = [
  { maxNCtx: 32_768, chars: 24_000 },
  { maxNCtx: 65_536, chars: 36_000 },
  { maxNCtx: Number.MAX_SAFE_INTEGER, chars: 48_000 },
];

/**
 * The hard skeleton cap in CHARS for a context window.
 * Returns undefined at nCtx ≤ 16384 / unknown — the staticBudget cap applies.
 */
export function skeletonHardCapChars(nCtx: number | undefined): number | undefined {
  if (typeof nCtx !== 'number' || !Number.isFinite(nCtx) || nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD) {
    return undefined;
  }
  return HARD_CAP_CHARS_BY_TIER.find((tier) => nCtx <= tier.maxNCtx)?.chars;
}

/** The hard skeleton cap in TOKENS (chars/4), or undefined at ≤16K / unknown. */
export function skeletonHardCapTokens(nCtx: number | undefined): number | undefined {
  const chars = skeletonHardCapChars(nCtx);
  return chars === undefined ? undefined : Math.floor(chars / 4);
}

/**
 * SA4E-454 1D-4a — the effective skeleton cap in TOKENS:
 * `min(staticBudget cap, hard cap)`; the hard cap is undefined at nCtx ≤ 16K
 * / unknown ⇒ the staticBudget cap alone (byte-exact old behaviour).
 */
export function effectiveSkeletonCap(baseTokens: number, nCtx: number | undefined): number {
  const hardChars = skeletonHardCapChars(nCtx);
  return hardChars === undefined ? baseTokens : Math.min(baseTokens, Math.floor(hardChars / 4));
}
