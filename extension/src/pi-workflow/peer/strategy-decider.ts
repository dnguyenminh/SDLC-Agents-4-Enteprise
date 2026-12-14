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
import type { AutoDelegateMode } from '../../config/harness-settings.js';
import { withReasoningHeadroom } from './llm-output-budget.js';
import { buildStrategyMessages } from './strategy-decider-prompt.js';
import { finalizeDecision } from './strategy-decider-parse.js';
import type { StrategyDecision } from './strategy-decider-types.js';
import { needsDelegationCheck } from './delegation-intent-gate.js';

export { ROLE_SCOPE_MATCHING_RULE, KNOWN_AGENT_ROLES } from './strategy-decider-constants.js';
export type { StrategyDecision } from './strategy-decider-types.js';

/** Visible-answer tokens of the decision JSON (strategy, reason, ≤4 scopes, ≤4 roles). */
const DECISION_ANSWER_TOKENS = 200;

/**
 * Physical guardrails only — no heuristics. A real session on the small tier,
 * a non-trivial message, and no prior delegation this turn are all that is
 * needed before asking the model. Anything else fails open to `direct`.
 *
 * SA4E-454 — the 16384 cliff is GONE. The auto-delegation is no longer
 * switched off above the small tier; it is FILTERED by the deterministic
 * intent gate instead:
 *   - `off`    → never ask (the user disabled the auto-delegation);
 *   - `always` → always ask, at EVERY `nCtx` (the decider decides DIRECT vs
 *     DELEGATE — a ~500-token call);
 *   - `auto`   → below/at the small tier the OLD guardrails apply unchanged;
 *     above it the task must carry a coordination / review / audit /
 *     multi-scope intent (`needsDelegationCheck`, 0 ms, no LLM) — a plain Q&A
 *     goes straight to Direct Mode with ZERO overhead.
 *
 * BACKWARD COMPATIBLE: a call-site that passes neither `autoDelegateMode` nor
 * `task` keeps the OLD behaviour byte-for-byte (no task ⇒ no intent ⇒ false
 * above the small tier).
 */
export function shouldAskStrategy(opts: {
  isRealSession: boolean;
  nCtx: number | undefined;
  smallTierThreshold: number;
  alreadyDelegated: boolean;
  taskLength: number;
  autoDelegateMode?: AutoDelegateMode;
  task?: string;
}): boolean {
  if (!opts.isRealSession) return false;
  if (opts.alreadyDelegated) return false;
  if (opts.taskLength < 5) return false; // "Hi", "ok", "yes" — not a task
  const mode = opts.autoDelegateMode ?? 'auto';
  if (mode === 'off') return false;
  if (mode === 'always') return true;
  // SA4E-454 dogfood: a provider whose nCtx was never probed (undefined) must
  // NOT kill auto-delegation — run the same deterministic intent gate as the
  // above-threshold branch. Empty task ⇒ needsDelegationCheck('') === false,
  // so legacy call-sites without `task` keep the old byte-exact behaviour.
  if (opts.nCtx === undefined) return needsDelegationCheck(opts.task ?? '');
  if (opts.nCtx <= opts.smallTierThreshold) return true;
  return needsDelegationCheck(opts.task ?? '');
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
