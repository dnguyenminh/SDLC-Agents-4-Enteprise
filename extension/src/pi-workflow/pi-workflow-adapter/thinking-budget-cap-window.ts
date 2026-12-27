/**
 * SA4E-454 — the WINDOW-SCALED thinking cap (the removal of the 16384 cliff).
 *
 * Split out of `thinking-budget-cap.ts` so that file stays inside the repo
 * standard (≤200 lines/file, ≤20 logical SLOC/function).
 *
 * THE OLD BEHAVIOUR was binary: a window ≤16384 got a 4.000-char ceiling and
 * EVERY bigger window got NO ceiling at all — a 32K local model could
 * monologue 10K–15K tokens. The ceiling now SCALES with the window
 * (16K → 4.000, 32K → 8.000, 64K → 14.000, ≥128K → uncapped) and the user
 * setting `sdlcAgents.harness.thinkingCapChars` overrides it at EVERY tier.
 */
import { getThinkingCapChars } from '../../config/harness-settings.js';
import type { BudgetPolicy } from '../../pi-agent/parametric-budget.js';
import {
  thinkingCapCharsForWindow,
  windowTierLabelForWindow,
} from '../session-host/window-scaling-policy.js';

/** SA4E-445 X5: the thinking ceiling of the 16K tier (1.000 tokens × 4 chars). */
export const SMALL_TIER_MAX_THINKING_TOKENS = 1000;

/** SA4E-445 X5: the thinking ceiling of the 16K tier, in characters. */
export const SMALL_TIER_MAX_THINKING_CHARS = SMALL_TIER_MAX_THINKING_TOKENS * 4;

/** The options that decide the thinking ceiling of ONE turn. */
export interface ThinkingCapOptions {
  nCtx?: number;
  isSmallTier?: boolean;
  maxThinkingTokens?: number;
  maxThinkingChars?: number;
  /** SA4E-454: the user override of the ceiling (0 = auto by the window tier). */
  thinkingCapChars?: number;
  /** Runtime output ceiling & tokenizer density for parametric cap derivation. */
  modelMaxTokens?: number;
  cEff?: number;
  budgetPolicy?: Partial<BudgetPolicy>;
}

/**
 * The user override of the thinking ceiling (0 = auto).
 * Read ONCE per turn by the caller — never inside the per-token loop.
 */
export function harnessThinkingCapOverride(): number {
  return getThinkingCapChars();
}

/** The thinking ceiling (in characters) of the window — `undefined` = no cap. */
export function resolveThinkingCapChars(
  nCtx: number | undefined,
  override?: number,
  runtime?: { maxTokens?: number; cEff?: number; policy?: Partial<BudgetPolicy> },
): number | undefined {
  return thinkingCapCharsForWindow(nCtx, override, runtime);
}

/** The tier label of the real window — re-exported from the single policy source. */
export const thinkingTierLabel = windowTierLabelForWindow;
