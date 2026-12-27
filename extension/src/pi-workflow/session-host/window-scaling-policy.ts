/**
 * SA4E-454 — the CONTINUOUS window-scaling policy (the removal of the 16384 cliff).
 *
 * THE ROOT CAUSE: `SMALL_CONTEXT_WINDOW_THRESHOLD = 16384` was a BINARY switch
 * in a dozen production files. One token above it the whole harness flipped
 * (auto-delegation off, the thinking cap gone, the scope split gone, the loadout
 * wide open, the persona uncompressed) — the 32K/64K/128K models were punished
 * for being BIGGER than the 16K ones.
 *
 * THE FIX: `nCtx` only SCALES the continuous parameters (the width of a scope,
 * the reasoning budget, the eviction cap, the tool loadout) — it NEVER turns a
 * mechanism (Doer → Checker) on or off. This module is the SINGLE SOURCE OF
 * TRUTH for that table (RFC §3.2) and every tier keeps its old byte-exact
 * value below (or at) 16384 ⇒ zero regression on the 16K tier.
 *
 * `leanMediumMode` (user setting, default `true`): when `true`, the tool loadout
 * stays at **lean-12** for the 32K and 64K tiers; `standard`/`full` are only
 * used at ≥128K. When `false`, the loadout scales normally.
 *
 * | parameter            | ≤16384 | 16385..32768 | 32769..65536 | ≥65537 |
 * |----------------------|--------|--------------|---------------|--------|
 * | workerMaxFiles       | 10     | 17           | 31            | 40     |
 * | scopeSplitThreshold  | 30     | 35           | 60            | 80     |
 * | thinkingCapChars     | 4000   | 8000         | 14000         | none   |
 * | chatEvictionCap      | min(h, 8500) | min(h, floor(nCtx×0.52)) | h | h |
 * | toolLoadoutProfile   | compact-5 | lean-12   | standard*     | full*  |
 *
 * * = only when `leanMediumMode === false` (when `true` ⇒ lean-12 for both)
 */

/** The tool-loadout profile of a context tier. */
export type ToolLoadoutProfile = 'compact-5' | 'lean-12' | 'standard' | 'full';

/** The human-readable label of a context-window tier. */
export type WindowTierLabel =
  | '16K tier'
  | '32K tier'
  | '64K tier'
  | '128K+ tier'
  | 'unknown tier';

/**
 * SA4E-445 Wave 2 — the CANONICAL context-window tier bounds (single source of
 * truth). Every scattered `16384 / 32768 / 65536 / 128000` comparison routes
 * through these constants and the predicates below — never raw literals.
 */
export const CONTEXT_TIER_16K = 16384;
export const CONTEXT_TIER_32K = 32768;
export const CONTEXT_TIER_64K = 65536;
export const CONTEXT_TIER_128K = 128000;

/** One of the canonical tier bounds. */
export type ContextTierBound =
  | typeof CONTEXT_TIER_16K | typeof CONTEXT_TIER_32K
  | typeof CONTEXT_TIER_64K | typeof CONTEXT_TIER_128K;

/** True when a usable window is ≤ `bound` (undefined/NaN ⇒ false, like `nCtx <= bound`). */
export function withinWindowTier(nCtx: number | undefined, bound: ContextTierBound): boolean {
  return typeof nCtx === 'number' && Number.isFinite(nCtx) && nCtx <= bound;
}

/** True when a usable window is > `bound` (undefined/NaN ⇒ false, like `nCtx > bound`). */
export function exceedsWindowTier(nCtx: number | undefined, bound: ContextTierBound): boolean {
  return typeof nCtx === 'number' && Number.isFinite(nCtx) && nCtx > bound;
}

/** The inclusive UPPER bound of the 16K tier (legacy local aliases). */
const TIER_16K = CONTEXT_TIER_16K;
/** The inclusive UPPER bound of the 32K tier. */
const TIER_32K = CONTEXT_TIER_32K;
/** The inclusive UPPER bound of the 64K tier. */
const TIER_64K = CONTEXT_TIER_64K;

/** The chat-eviction cap of the 16K tier (the old WORKER_16K_CHAT_BUDGET_CAP). */
const CHAT_CAP_16K = 8500;

/** The share of the window the chat may keep at the 32K tier. */
const CHAT_SHARE_32K = 0.52;

/** A usable context window (finite and positive) — else `undefined`. */
function usableWindow(nCtx: number | undefined): number | undefined {
  if (typeof nCtx !== 'number' || !Number.isFinite(nCtx) || nCtx <= 0) return undefined;
  return nCtx;
}

/** The human-readable label of the window tier (never guesses a missing size). */
export function windowTierLabelForWindow(nCtx: number | undefined): WindowTierLabel {
  const n = usableWindow(nCtx);
  if (n === undefined) return 'unknown tier';
  if (n <= TIER_16K) return '16K tier';
  if (n <= TIER_32K) return '32K tier';
  if (n <= TIER_64K) return '64K tier';
  return '128K+ tier';
}

/** The max files ONE worker may inspect (10 / 17 / 31 / 40). */
export function workerMaxFilesForWindow(nCtx: number | undefined): number {
  const n = usableWindow(nCtx);
  if (n === undefined || n <= TIER_16K) return 10;
  if (n <= TIER_32K) return 17;
  if (n <= TIER_64K) return 31;
  return 40;
}

/** The file count above which a scope is split (30 / 35 / 60 / 80). */
export function scopeSplitThresholdForWindow(nCtx: number | undefined): number {
  const n = usableWindow(nCtx);
  if (n === undefined || n <= TIER_16K) return 30;
  if (n <= TIER_32K) return 35;
  if (n <= TIER_64K) return 60;
  return 80;
}

import { deriveBudgetSnapshot, type BudgetPolicy } from '../../pi-agent/parametric-budget.js';

/**
 * The thinking ceiling (in characters) of ONE turn.
 * A positive `override` (the user setting) wins at EVERY tier; `0`/undefined
 * means "auto". When runtime `maxTokens` or `policy` is supplied, the ceiling
 * comes from `deriveBudgetSnapshot` (`floor(cEff * (1 - emitReserveRatio) * rOut)`),
 * eliminating hardcoded tier cliffs. Without runtime output ceiling, the tier
 * table stays backward-compatible for legacy callers.
 */
export function thinkingCapCharsForWindow(
  nCtx: number | undefined,
  override?: number,
  runtime?: { maxTokens?: number; cEff?: number; policy?: Partial<BudgetPolicy> },
): number | undefined {
  if (typeof override === 'number' && Number.isFinite(override) && override > 0) return override;
  const n = usableWindow(nCtx);
  if (n !== undefined && runtime && (runtime.maxTokens || runtime.cEff || runtime.policy)) {
    return deriveBudgetSnapshot({
      nCtx: n,
      maxTokens: runtime.maxTokens,
      cEff: runtime.cEff,
      policy: runtime.policy,
    }).thinkingCapChars;
  }
  if (n === undefined || n <= TIER_16K) return 4000;
  if (n <= TIER_32K) return 8000;
  if (n <= TIER_64K) return 14000;
  return undefined;
}

/** The cap of the CHAT eviction budget (the history budget at the big tiers). */
export function chatEvictionCapForWindow(nCtx: number | undefined, historyBudget: number): number {
  const n = usableWindow(nCtx);
  if (n === undefined || n <= TIER_16K) return Math.min(historyBudget, CHAT_CAP_16K);
  if (n <= TIER_32K) return Math.min(historyBudget, Math.floor(n * CHAT_SHARE_32K));
  return historyBudget;
}

/** The tool-loadout profile of the window (compact-5 / lean-12 / standard / full). */
export function toolLoadoutProfileForWindow(nCtx: number | undefined, leanMediumMode?: boolean): ToolLoadoutProfile {
  const n = usableWindow(nCtx);
  const useLean = leanMediumMode ?? true; // default true per spec
  if (n === undefined || n <= TIER_16K) return 'compact-5';
  if (n <= TIER_32K) return useLean ? 'lean-12' : 'standard';
  if (n <= TIER_64K) return useLean ? 'lean-12' : 'standard';
  return 'full';
}
