/**
 * SA4E-470 AC-D.5 — LLM query rewrite through the shipped LLMClient/LLMService facade (no new
 * provider client). The prompt is the SA4E-462 rewrite prompt; tokens are accounted in the shared
 * TokenBudgetManager and a call that cannot fit the remaining budget is not made.
 */
import pino from 'pino';
import { TokenBudgetManager } from '../../../engine/context/token-budget-manager.js';
import { buildQueryRewritePrompt } from '../generation/PromptBuilder.js';
import type { LLMClient } from '../generation/LLMClient.js';
import { LLM_BUDGETS, estimateTokens } from '../generation/types.js';
const logger = pino({ name: 'kb-crag' });
/** Reserved reply allowance (tokens) when checking the budget before a call. */
const REPLY_ALLOWANCE = 60;
/** Max chars of a rewritten query (same bound as the generation loop). */
const MAX_REWRITE_CHARS = 200;
/** A rewrite result: the new query and the tokens it cost. */
export interface Rewrite { readonly query: string; readonly tokens: number }
/** Rewrites a query that retrieved too little. */
export class QueryRewriter {
  constructor(private readonly llm: LLMClient | null) {}
  /**
   * @returns null when there is no LLM or the budget cannot afford the call; query: '' when the LLM
   *   proposed nothing new. LLM failures propagate (the caller logs and moves to the fallback chain).
   */
  async rewrite(query: string, missing: readonly string[], budget: TokenBudgetManager): Promise<Rewrite | null> {
    if (!this.llm) return null;
    const prompt = buildQueryRewritePrompt(query, missing.join(', '));
    const cost = budget.estimateTokens(prompt) + REPLY_ALLOWANCE;
    if (!budget.canFit(cost)) {
      logger.warn({ remaining: budget.remaining(), needed: cost }, '[kb-crag] rewrite stopped: token budget exhausted');
      return null;
    }
    const reply = await this.llm.complete([{ role: 'user', content: prompt }], LLM_BUDGETS.rewrite);
    const tokens = estimateTokens(prompt) + estimateTokens(reply.content);
    budget.consume(Math.min(tokens, budget.remaining()));
    const next = reply.content.trim().split('\n')[0].slice(0, MAX_REWRITE_CHARS).trim();
    return next && next.toLowerCase() !== query.trim().toLowerCase() ? { query: next, tokens } : { query: '', tokens };
  }
}
