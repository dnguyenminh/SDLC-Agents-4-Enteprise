/**
 * SA4E-445 v2.2 — LLM strategy decider for auto-delegation.
 *
 * UAT lesson (17:10 "Hi" export + 19:28 "phối hợp team review" export):
 *   - Old heuristic `isTaskTooBig` (token-estimate) + `decomposeScopes`
 *     (alphabetical 8 items) spawned 4 workers for a greeting → false-positive.
 *   - P3.5 "IN PARALLEL" directive made the main agent work its own scope
 *     BEFORE spawning workers → token filled → circuit-breaker → no spawn.
 *
 * Fix: let the SAME model (qwen-text, ~500 token call, ~5s) decide:
 *   DIRECT   — the model answers / does the work itself (0 workers)
 *   DELEGATE — spawn workers on SPECIFIC scopes named by the model
 *
 * The decider ALSO picks the delegation MODE:
 *   blocking — main waits for workers (coordination-only, for team reviews)
 *   async    — main works its own scope in parallel with workers (P3.5)
 *
 * Physical guardrails (small tier only, once per turn, tiny messages,
 * fail-open on any error) live in adapter-session-turns.maybeAutoDelegate;
 * this module only decides strategy + mode.
 */
import type { LlmProvider, LlmMessage } from '../../mcp/llm-provider';
import { debugLog } from '../../debug-logger.js';
import { withReasoningHeadroom } from './llm-output-budget.js';
import { buildStrategyMessages } from './strategy-decider-prompt.js';
import { finalizeDecision } from './strategy-decider-parse.js';
import type { StrategyDecision } from './strategy-decider-types.js';

export { ROLE_SCOPE_MATCHING_RULE, KNOWN_AGENT_ROLES } from './strategy-decider-constants.js';
export type { StrategyDecision } from './strategy-decider-types.js';

/** Visible-answer tokens of the decision JSON (strategy, reason, ≤4 scopes, ≤4 roles). */
const DECISION_ANSWER_TOKENS = 200;

/**
 * Physical guardrails only — no heuristics. A real session on the small tier,
 * a non-trivial message, and no prior delegation this turn are all that is
 * needed before asking the model. Anything else fails open to `direct`.
 */
export function shouldAskStrategy(opts: {
  isRealSession: boolean;
  nCtx: number | undefined;
  smallTierThreshold: number;
  alreadyDelegated: boolean;
  taskLength: number;
}): boolean {
  if (!opts.isRealSession) return false;
  if (opts.nCtx === undefined || opts.nCtx > opts.smallTierThreshold) return false;
  if (opts.alreadyDelegated) return false;
  if (opts.taskLength < 5) return false; // "Hi", "ok", "yes" — not a task
  return true;
}

/**
 * Ask the running model (same LlmProvider) to pick a delegation strategy.
 * Fail-open: any error/timeout/invalid JSON → DIRECT (never block the turn).
 *
 * Budget: ~300 token system + ~100 task + ~50 workspace shape, ~150 output.
 * Keep the prompt terse — the model is on a small window and every token
 * costs context.
 */
export async function decideStrategy(
  provider: LlmProvider,
  task: string,
  workspaceShape: string,
): Promise<StrategyDecision> {
  const direct: StrategyDecision = { strategy: 'direct', reason: 'fail-open', scopes: [], mode: 'blocking', roles: [] };
  try {
    if (!provider) return direct;
    const available = await provider.isAvailable();
    if (!available) return direct;
    const messages = buildStrategyMessages(task, workspaceShape);
    const text = await askDecider(provider, messages);
    return finalizeDecision(text, direct);
  } catch (err) {
    debugLog(`[StrategyDecider] error — failing open to direct: ${(err as Error)?.message ?? err}`);
    return direct;
  }
}

/** The single decision call — terse output budget for the JSON answer. */
async function askDecider(provider: LlmProvider, messages: LlmMessage[]): Promise<string> {
  return provider.chat(messages, {
    temperature: 0,
    // The JSON answer needs ~200 tokens; reasoning models spend more first.
    maxTokens: withReasoningHeadroom(DECISION_ANSWER_TOKENS),
  });
}
