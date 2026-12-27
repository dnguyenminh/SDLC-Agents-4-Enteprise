/**
 * SA4E-454 — Bounded Routing Debate module.
 * Proposer ↔ Critic debate when the strategy decision is EXPLICITLY uncertain
 * (confidence "low"). Maximum 2 rounds. Fail-open: returns the original
 * decision on error/abort/timeout.
 *
 * SA4E-454 review fixes: the consensus is validated through the SAME
 * `parseDecision` pipeline as the initial reply (balanced JSON extraction +
 * StrategyDecisionSchema + role/scope/lesson sanitisation) — the old ad-hoc
 * non-greedy regex truncated nested `lesson:{...}` objects and returned raw
 * unsanitised roles/scopes. The parent-signal abort listener is now removed in
 * `finally` (no leak) and the debate call is bounded by a real timeout.
 */
import type { LlmProvider, LlmMessage } from '../../mcp/llm-provider';
import { debugLog } from '../../debug-logger.js';
import { parseDecision } from './strategy-decider-parse.js';
import type { StrategyDecision } from './strategy-decider-types.js';

const MAX_DEBATE_ROUNDS = 2;
const DEBATE_TIMEOUT_MS = 10_000;
const DEBATE_ANSWER_TOKENS = 500;

/**
 * Run the bounded debate when the decision is uncertain.
 * @param provider - LLM provider
 * @param originalDecision - the initial low-confidence decision (fallback)
 * @param task - the user task
 * @param workspaceShape - current workspace structure
 * @param opts - optional parent abort signal
 * @returns sanitised consensus, or the original decision on fail-open
 */
export async function runRoutingDebate(
  provider: LlmProvider,
  originalDecision: StrategyDecision,
  task: string,
  workspaceShape: string,
  opts?: { signal?: AbortSignal; onProgress?: (label: string) => void },
): Promise<StrategyDecision> {
  // Only debate when the decider reported genuine uncertainty.
  if (originalDecision.confidence !== 'low') return originalDecision;
  if (opts?.signal?.aborted) return originalDecision;

  const parent = opts?.signal;
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  parent?.addEventListener('abort', onAbort);
  try {
    const messages = buildDebateMessages(originalDecision, task, workspaceShape);
    let consensusText = '';
    for (let round = 0; round < MAX_DEBATE_ROUNDS; round++) {
      if (controller.signal.aborted) break;
      const reply = await withTimeout(
        provider.chat(messages, {
          temperature: 0,
          maxTokens: DEBATE_ANSWER_TOKENS,
          disableThinking: true,
          signal: controller.signal,
        }),
        DEBATE_TIMEOUT_MS,
      );
      consensusText = reply.trim();
      if (consensusText) break;
    }
    const consensus = parseDebateConsensus(consensusText, originalDecision);
    debugLog(`[RoutingDebate] rounds=${consensusText ? 1 : 0}, strategy=${consensus.strategy}, confidence=${consensus.confidence}`);
    return consensus;
  } catch (err) {
    debugLog(`[RoutingDebate] error — returning original decision: ${(err as Error)?.message ?? err}`);
    return originalDecision;
  } finally {
    parent?.removeEventListener('abort', onAbort);
  }
}

/** Race a promise against a real timeout (timer always cleared). */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`debate timeout after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Build the debate prompt messages (single system+user pair). */
function buildDebateMessages(decision: StrategyDecision, task: string, workspaceShape: string): LlmMessage[] {
  const proposal = JSON.stringify(decision, null, 2);
  const system = 'You are a routing debate moderator. Decide: direct or delegate.';
  const user = (
    'DEBATE FORMAT: You are Proposer and Critic debating a routing decision.\n' +
    'PROPOSER: Defend the initial strategy choice.\n' +
    'CRITIC: Challenge with an alternative approach.\n' +
    'JUDGE: Evaluate the evidence and issue the consensus JSON.\n\n' +
    'Return ONLY valid JSON:\n' +
    '{"strategy":"direct"|"delegate","reason":"<one line>","scopes":["<dir>",...],"mode":"blocking"|"async","roles":["<role>",...],"confidence":"high"|"low","lesson":{"situation":"...","wrongApproach":"...","betterApproach":"...","evidence":"...","confidence":"high"|"medium"|"low"}}\n' +
    '(scopes+roles required when delegate, from the real persona list; include "lesson" ONLY when the debate actually corrected a wrong routing choice.)\n\n' +
    `Task: ${task}\nWorkspace shape:\n${workspaceShape}\n\nInitial decision:\n${proposal}\n\nDebate:`
  );
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/**
 * Parse the debate consensus through the SAME pipeline as the initial reply:
 * balanced JSON extraction + StrategyDecisionSchema + sanitisation (unknown
 * roles dropped, scopes capped at 4, delegate-without-scopes/roles downgraded
 * to direct, lesson shape validated). Unparseable → the original decision.
 */
function parseDebateConsensus(text: string, fallback: StrategyDecision): StrategyDecision {
  const parsed = parseDecision(text);
  return parsed ?? fallback;
}
