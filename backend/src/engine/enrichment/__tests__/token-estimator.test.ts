/**
 * SA4E-468 — the conservative token estimator + the budget guard (TDD §5).
 *
 * Traces: TDD §5.1 (the measured under-estimate), TDD §5.2 (the measured
 * prompt overhead wins over the estimate), TDD §5.3 (the 15 % safety margin
 * is applied EXACTLY ONCE — in the guard), TDD §8.2 step 1 (the deployed-fix
 * marker).
 */
import { describe, it, expect } from 'vitest';
import {
  CONSERVATIVE_CHARS_PER_TOKEN,
  ConservativeTokenEstimator,
  SAFETY_MARGIN,
  TOKEN_ESTIMATOR_VERSION,
  defaultTokenEstimator,
  isOverflowFixDeployed,
} from '../token-estimator.js';
import { BudgetGuard } from '../budget-guard.js';

/** The 32,768-token window of the active provider. */
const WINDOW = { contextWindow: 32_768, reservedOutputTokens: 800 } as never;

describe('ConservativeTokenEstimator — the conservative ratio', () => {
  it('uses 3.0 chars/token (NOT 4.0)', () => {
    expect(CONSERVATIVE_CHARS_PER_TOKEN).toBe(3.0);
    expect(defaultTokenEstimator.charsPerToken).toBe(3.0);
  });

  it('never UNDER-estimates the token count of a dense prompt', () => {
    const text = 'x'.repeat(9_000);
    // The old heuristic said 2,250 tokens; the provider measured 3,000+.
    expect(defaultTokenEstimator.estimate(text)).toBe(3_000);
    expect(defaultTokenEstimator.estimate(text)).toBeGreaterThan(Math.ceil(text.length / 4));
  });

  it('rounds UP — a partial token still counts', () => {
    expect(defaultTokenEstimator.estimate('a')).toBe(1);
    expect(defaultTokenEstimator.estimate('abc')).toBe(1);
    expect(defaultTokenEstimator.estimate('abcd')).toBe(2);
  });

  it('handles an empty text', () => {
    expect(defaultTokenEstimator.estimate('')).toBe(0);
  });

  it('uses the exact tokenizer when one is available', () => {
    const estimator = new ConservativeTokenEstimator({ encode: () => [1, 2, 3] });
    expect(estimator.estimate('anything')).toBe(3);
  });
});

describe('ConservativeTokenEstimator.applyMargin — the 15 % safety margin', () => {
  it('multiplies the budget by 0.85', () => {
    expect(SAFETY_MARGIN).toBe(0.85);
    expect(defaultTokenEstimator.applyMargin(29_968)).toBe(25_472);
  });

  it('returns 0 for a non-finite budget', () => {
    expect(defaultTokenEstimator.applyMargin(Number.NaN)).toBe(0);
    expect(defaultTokenEstimator.applyMargin(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('BudgetGuard.check — the authoritative input budget', () => {
  it('computes the TDD §5.3 budget: 32768 − 800 − 2000 = 29968, then × 0.85', () => {
    const decision = BudgetGuard.check({
      digest: 'x'.repeat(1_000), window: WINDOW, promptOverheadTokens: 2_000,
    });
    expect(decision.inputBudget).toBe(25_472);
    expect(decision.estimatedTokens).toBe(334);
    expect(decision.withinBudget).toBe(true);
  });

  it('applies the margin EXACTLY ONCE — never twice', () => {
    const raw = BudgetGuard.computeInputBudget(WINDOW, 2_000);
    expect(raw).toBe(29_968);
    const decision = BudgetGuard.check({
      digest: '', window: WINDOW, promptOverheadTokens: 2_000,
    });
    // 0.85 x 0.85 would be 21,651 — the guard must not produce that.
    expect(decision.inputBudget).toBe(Math.floor(raw * SAFETY_MARGIN));
    expect(decision.inputBudget).not.toBe(Math.floor(raw * SAFETY_MARGIN * SAFETY_MARGIN));
  });

  it('uses the MEASURED prompt overhead when it is provided', () => {
    const decision = BudgetGuard.check({
      digest: '', window: WINDOW, promptOverheadTokens: 2_000, measuredPromptOverheadTokens: 1_000,
    });
    expect(decision.inputBudget).toBe(Math.floor((32_768 - 800 - 1_000) * SAFETY_MARGIN));
  });

  it('flags a payload that does NOT fit — the regression of the 14,886 failures', () => {
    // The payload that the old estimator accepted: 31,968 "estimated" tokens.
    const digest = 'x'.repeat(95_904); // 31,968 tokens at 3 chars/token
    const decision = BudgetGuard.check({
      digest, window: WINDOW, promptOverheadTokens: 2_000,
    });
    expect(decision.estimatedTokens).toBe(31_968);
    expect(decision.withinBudget).toBe(false);
    expect(decision.overBudgetReason).toBe('utilization_gt_1');
  });

  it('warns when the utilization reaches 80 % of the budget', () => {
    const decision = BudgetGuard.check({
      digest: 'x'.repeat(25_472 * 3), window: WINDOW, promptOverheadTokens: 2_000,
    });
    expect(decision.budgetUtilization).toBeGreaterThanOrEqual(0.8);
    expect(decision.warnContextFraction).toBe(true);
    expect(BudgetGuard.warnLine(decision)).toContain('budget utilization');
  });
});

describe('the deployed-fix marker (TDD §8.2 step 1)', () => {
  it('is present in this build', () => {
    expect(TOKEN_ESTIMATOR_VERSION).toBe('sa4e-468/3.0/0.85');
    expect(isOverflowFixDeployed(TOKEN_ESTIMATOR_VERSION)).toBe(true);
  });

  it('refuses an old checkout', () => {
    expect(isOverflowFixDeployed('sa4e-467/4.0/1.0')).toBe(false);
    expect(isOverflowFixDeployed(undefined)).toBe(false);
    expect(isOverflowFixDeployed(null)).toBe(false);
  });
});
