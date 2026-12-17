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
import { is429Text } from './spawn-concurrency.js';
import { peer429DelayMs } from './peer-429-retry.js';

export { ROLE_SCOPE_MATCHING_RULE, KNOWN_AGENT_ROLES } from './strategy-decider-constants.js';
export type { StrategyDecision } from './strategy-decider-types.js';

/** Visible-answer tokens of the decision JSON (strategy, reason, ≤4 scopes, ≤4 roles). */
const DECISION_ANSWER_TOKENS = 200;

/**
 * SA4E-454 hotfix (session `01a2843d`, `nvidia/nemotron-3-ultra-550b`): a cloud
 * REASONING model burns the whole `max_tokens` on hidden reasoning
 * (`finish_reason="length"`, `content=null` → reply `""`) and the decider fails
 * open to DIRECT (0 subagents) after 53s. A LARGE window gets a LARGER first-call
 * budget so the reasoning + the JSON both fit; `REASONING_HEADROOM_TOKENS` itself
 * is NEVER touched (it would perturb the 16K compaction budget).
 */
const LARGE_WINDOW_THRESHOLD = 32768;
const LARGE_WINDOW_DECISION_MAX_TOKENS = 4096;

/**
 * The first-call decision budget: a cloud / large window (NVIDIA Nemotron,
 * DeepSeek-R1, …) gets `LARGE_WINDOW_DECISION_MAX_TOKENS`; the small tier and an
 * unknown window keep the reasoning-headroom contract (`strategy-decider-budget`).
 */
function initialDecisionMaxTokens(provider: LlmProvider): number {
  const nCtx = provider.getContextWindow?.() ?? 0;
  if (nCtx > LARGE_WINDOW_THRESHOLD) return LARGE_WINDOW_DECISION_MAX_TOKENS;
  return withReasoningHeadroom(DECISION_ANSWER_TOKENS);
}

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
    const initialBudget = initialDecisionMaxTokens(provider);
    let text = await askDeciderWith429Retry(provider, messages, initialBudget);
    // SA4E-454 hotfix: a REASONING model can spend the ENTIRE budget on hidden reasoning (reply "").
    // Retry ONCE with the large-window budget when EMPTY; a non-empty unparseable reply keeps 1 call.
    if (!text.trim() && initialBudget < LARGE_WINDOW_DECISION_MAX_TOKENS) {
      debugLog('[StrategyDecider] empty reply — retrying with maxTokens=4096');
      text = await askDeciderWith429Retry(provider, messages, LARGE_WINDOW_DECISION_MAX_TOKENS);
    }
    return finalizeDecision(text, direct);
  } catch (err) {
    debugLog(`[StrategyDecider] error — failing open to direct: ${(err as Error)?.message ?? err}`);
    return direct;
  }
}

/**
 * The single decision call — terse output budget for the JSON answer.
 * `disableThinking: true` lets a LOCAL reasoning server (LM Studio `qwen-text`)
 * drop its `<think>` block and answer in ~400ms; a cloud provider ignores the
 * flag safely (`applyDisableThinking` never sends it upstream).
 */
async function askDecider(provider: LlmProvider, messages: LlmMessage[], maxTokens: number): Promise<string> {
  return provider.chat(messages, { temperature: 0, maxTokens, disableThinking: true });
}

/**
 * SA4E-454 dot 8.7.9 — the decision call retries a provider 429 instead of
 * failing open to DIRECT on the first rate-limit hit. Live evidence (session
 * `d1f5e6c7`, 17:49): the decider is the FIRST model call of the turn — a 429
 * there silently killed auto-delegation (0 subagents; the coordinator did the
 * whole review itself). A 429 is TRANSIENT: 2 retries with the peer backoff;
 * a non-429 error still fails open immediately (never block the turn).
 */
const DECIDER_429_RETRIES = 2;

async function askDeciderWith429Retry(
  provider: LlmProvider, messages: LlmMessage[], maxTokens: number,
): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await askDecider(provider, messages, maxTokens);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!is429Text(msg) || attempt >= DECIDER_429_RETRIES) throw err;
      const delayMs = peer429DelayMs(msg, attempt);
      debugLog(`[StrategyDecider] 429 — waiting ${delayMs}ms before retry ${attempt + 1}/${DECIDER_429_RETRIES}`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
