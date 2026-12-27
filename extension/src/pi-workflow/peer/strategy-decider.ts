/**
 * SA4E-454 v2.3 — LLM strategy decider for auto-delegation with Self-Learning.
 *
 * Features:
 * 1. Recall routing lessons from KB before deciding strategy
 * 2. Bounded debate (Proposer ↔ Critic) when confidence is low
 * 3. Distill decisions to KB lessons with dedup/supersede
 * 4. Fail-open: KB offline/timeout/parse error never breaks the turn
 */
import type { LlmProvider, LlmMessage } from '../../mcp/llm-provider';
import { debugLog } from '../../debug-logger.js';
import type { AutoDelegateMode } from '../../config/harness-settings.js';
import { withReasoningHeadroom } from './llm-output-budget.js';
import { buildStrategyMessages } from './strategy-decider-prompt.js';
import { finalizeDecision } from './strategy-decider-parse.js';
import type { StrategyDecision } from './strategy-decider-types.js';
import { isTransientText, peer429DelayMs } from './peer-429-retry.js';
import { recallRoutingLessons, type RoutingLesson } from './routing-kb-recall.js';
import { runRoutingDebate } from './routing-debate.js';
import { persistRoutingLesson } from './routing-kb-persist.js';
import { tryWorkerFindingsKb, type WorkerFindingsKbPort } from './worker-findings-kb-port.js';
import { loadAgentCatalog, type AgentCatalogEntry } from './agent-catalog.js';

export { ROLE_SCOPE_MATCHING_RULE, KNOWN_AGENT_ROLES } from './strategy-decider-constants.js';
export type { StrategyDecision } from './strategy-decider-types.js';
export type { AgentCatalogEntry } from './agent-catalog.js';

const DECISION_ANSWER_TOKENS = 200;
const LARGE_WINDOW_THRESHOLD = 32768;
const LARGE_WINDOW_DECISION_MAX_TOKENS = 4096;

function initialDecisionMaxTokens(provider: LlmProvider): number {
  const nCtx = provider.getContextWindow?.() ?? 0;
  if (nCtx > LARGE_WINDOW_THRESHOLD) return LARGE_WINDOW_DECISION_MAX_TOKENS;
  return withReasoningHeadroom(DECISION_ANSWER_TOKENS);
}

export function shouldAskStrategy(opts: {
  isRealSession: boolean;
  nCtx: number | undefined;
  smallTierThreshold: number;
  alreadyDelegated: boolean;
  taskLength: number;
  autoDelegateMode?: AutoDelegateMode;
}): boolean {
  if (!opts.isRealSession) return false;
  if (opts.alreadyDelegated) return false;
  if (opts.taskLength < 5) return false;
  if ((opts.autoDelegateMode ?? 'auto') === 'off') return false;
  return true;
}

export interface DeciderOpts {
  signal?: AbortSignal;
  onProgress?: (label: string) => void;
  history?: ReadonlyArray<{ role: string; content: string }>;
  kb?: WorkerFindingsKbPort;
  enableDebate?: boolean;
  source?: string;
  /** SA4E-454 Part A: dynamic agent catalog from workspace (optional). */
  agentCatalog?: AgentCatalogEntry[];
  /** SA4E-454 Part A: load catalog from this workspace root (when agentCatalog is absent). */
  workspaceRoot?: string;
}

export async function decideStrategy(
  provider: LlmProvider,
  task: string,
  workspaceShape: string,
  opts?: DeciderOpts,
): Promise<StrategyDecision> {
  const direct: StrategyDecision = { strategy: 'direct', reason: 'fail-open', scopes: [], mode: 'blocking', roles: [] };
  try {
    if (!provider) return direct;
    const available = await provider.isAvailable();
    if (!available) return direct;

    const nCtx = provider.getContextWindow?.() ?? 0;
    const budgetTokens = initialDecisionMaxTokens(provider);

    // SA4E-454: Recall routing lessons from KB before deciding. The caller may
    // inject a port (tests / explicit bridge); otherwise use the adapter-
    // registered backend KB (fail-open to undefined when never registered).
    const kbPort: WorkerFindingsKbPort | undefined = opts?.kb ?? tryWorkerFindingsKb();
    const lessons = await recallRoutingLessons(task, opts?.history, budgetTokens, kbPort);
    const lessonsCount = lessons.length;

    // SA4E-454 Part A: Load dynamic agent catalog (explicit or from workspace).
    let catalog: AgentCatalogEntry[] | undefined = opts?.agentCatalog;
    if ((!catalog || catalog.length === 0) && opts?.workspaceRoot) {
      try {
        catalog = loadAgentCatalog(opts.workspaceRoot);
      } catch { /* fail-open: use fallback roles */ }
    }
    const catalogCount = catalog?.length ?? 0;

    const messages = buildStrategyMessages(task, workspaceShape, opts?.history, nCtx, provider?.type, lessons, catalog);
    let text = await askDeciderWithTransientRetry(provider, messages, budgetTokens, opts);

    if (!text.trim() && budgetTokens < LARGE_WINDOW_DECISION_MAX_TOKENS) {
      debugLog('[StrategyDecider] empty reply — retrying with maxTokens=4096');
      text = await askDeciderWithTransientRetry(provider, messages, LARGE_WINDOW_DECISION_MAX_TOKENS, opts);
    }

    let result = finalizeDecision(text, direct);

    // SA4E-454: Run bounded debate ONLY on an explicit low confidence
    const isUncertain = result.confidence === 'low';
    if (isUncertain && opts?.enableDebate !== false) {
      result = await runRoutingDebate(provider, result, task, workspaceShape, opts);
    }

    // SA4E-454: Persist the distilled lesson (fire-and-forget, fail-open) —
    // only when the model distilled one AND a KB port is actually available.
    if (result.lesson?.situation && kbPort && opts?.source) {
      void persistRoutingLesson(result.lesson, opts.source, kbPort);
    }

    debugLog(`[StrategyDecider] decision(historyLen=${opts?.history?.length}, lessons=${lessonsCount}, catalogCount=${catalogCount}, debated=${isUncertain}, strategy=${result.strategy}, accessMode=${result.accessMode}, roles=[${(result.roles ?? []).join(',')}], reason=${result.reason})`);
    return result;
  } catch (err) {
    debugLog(`[StrategyDecider] error — failing open to direct: ${(err as Error)?.message ?? err}`);
    return direct;
  }
}

const DECIDER_429_RETRIES = 10;

async function askDeciderWithTransientRetry(
  provider: LlmProvider, messages: LlmMessage[], maxTokens: number, opts?: DeciderOpts,
): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await provider.chat(messages, { temperature: 0, maxTokens, disableThinking: true, signal: opts?.signal });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!isTransientText(msg) || attempt >= DECIDER_429_RETRIES) throw err;
      if (opts?.signal?.aborted) throw err;
      const delayMs = peer429DelayMs(msg, attempt);
      const progressMsg = `\u23F1 Planning — transient provider error, retrying ${attempt + 1}/${DECIDER_429_RETRIES} in ${Math.round(delayMs / 1000)}s…`;
      opts?.onProgress?.(progressMsg);
      debugLog(`[StrategyDecider] transient error — waiting ${delayMs}ms before retry ${attempt + 1}/${DECIDER_429_RETRIES}`);
      await sleepAbortable(delayMs, opts?.signal);
    }
  }
}

async function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) { await new Promise((resolve) => setTimeout(resolve, ms)); return; }
  let left = ms;
  while (left > 0) {
    if (signal.aborted) throw new Error('Aborted');
    const step = Math.min(250, left);
    await new Promise((resolve) => setTimeout(resolve, step));
    left -= step;
  }
}