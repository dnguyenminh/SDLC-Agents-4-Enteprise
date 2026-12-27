/**
 * Budget guard — the authoritative input budget of one enrichment call.
 *
 * SA4E-468 (TDD §5.3): the guard uses the SAME conservative estimator as the
 * prompt builder, so the two can never disagree (defect B), and the 15 %
 * safety margin is applied EXACTLY ONCE — here. The guard computes the
 * authoritative budget and hands it to the builder, so applying the margin in
 * both places (0.85 x 0.85 = 0.72) is impossible by construction.
 */
import type { WindowInfo } from '../../modules/memory/llm/context-window.js';
import { defaultTokenEstimator, type TokenEstimator } from './token-estimator.js';

export interface BudgetInput {
  digest: string;
  window: WindowInfo;
  promptOverheadTokens: number;
  /** The MEASURED system-prompt overhead — it wins over the estimate (TDD §5.2 B-2). */
  measuredPromptOverheadTokens?: number;
}

export interface BudgetDecision {
  inputBudget: number;
  estimatedTokens: number;
  budgetUtilization: number;
  withinBudget: boolean;
  warnContextFraction: boolean;
  overBudgetReason?: 'utilization_gt_1' | 'non_positive_budget';
}

export class BudgetGuard {
  static readonly CONTEXT_FRACTION_WARN = 0.80;

  /**
   * The budget decision of one call.
   *
   * @param input The digest, the provider window and the prompt overhead.
   * @param estimator The conservative estimator (default: the shared one).
   */
  static check(input: BudgetInput, estimator: TokenEstimator = defaultTokenEstimator): BudgetDecision {
    const overhead = input.measuredPromptOverheadTokens ?? input.promptOverheadTokens;
    const rawBudget = BudgetGuard.computeInputBudget(input.window, overhead);
    // The margin is applied ONCE — here (TDD §5.3).
    const inputBudget = estimator.applyMargin(rawBudget);
    const estimatedTokens = estimator.estimate(input.digest);
    const withinBudget = inputBudget > 0 && estimatedTokens <= inputBudget;
    const budgetUtilization = inputBudget > 0 ? estimatedTokens / inputBudget : Infinity;
    const warnContextFraction = budgetUtilization >= BudgetGuard.CONTEXT_FRACTION_WARN;
    let overBudgetReason: BudgetDecision['overBudgetReason'] = undefined;
    if (inputBudget <= 0) overBudgetReason = 'non_positive_budget';
    else if (!withinBudget) overBudgetReason = 'utilization_gt_1';
    return {
      inputBudget,
      estimatedTokens,
      budgetUtilization,
      withinBudget,
      warnContextFraction,
      overBudgetReason,
    };
  }

  /** The RAW budget — the margin is NOT applied here (the guard applies it once). */
  static computeInputBudget(window: WindowInfo, promptOverhead: number): number {
    return window.contextWindow - window.reservedOutputTokens - promptOverhead;
  }

  static warnLine(d: BudgetDecision): string {
    const pct = Math.round(d.budgetUtilization * 100);
    return `budget utilization ${pct}% (${d.estimatedTokens}/${d.inputBudget}) — approaching context limit`;
  }
}
