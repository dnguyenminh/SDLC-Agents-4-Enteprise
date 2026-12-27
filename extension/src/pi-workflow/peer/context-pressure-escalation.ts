/**
 * SA4E-454 — Mid-turn Context-Pressure Escalation.
 *
 * When a `direct` turn compacts repeatedly (default ≥ 2 times on the same user
 * turn), re-consults the LLM `decideStrategy` ONCE with the pressure telemetry
 * so the coordinator can offload remaining work to focused subagents instead
 * of burning 20+ compactions on a single tab.
 *
 * Strictly fail-open: any error returns `{ escalated: false }` and never breaks
 * the active turn. Strictly bounded: at most 1 escalation per user turn.
 */
import type { LlmProvider } from '../../mcp/llm-provider';
import { debugLog } from '../../debug-logger.js';
import { decideStrategy, type DeciderOpts, type StrategyDecision } from './strategy-decider.js';

/** Default number of compactions within one `direct` turn before re-consulting the router. */
export const DEFAULT_ESCALATION_COMPACTION_THRESHOLD = 2;

/** Mutable per-turn tracker for context-pressure escalation. */
export interface ContextPressureState {
  compactionCount: number;
  toolCallCount: number;
  escalatedOnce: boolean;
}

/** Create a fresh per-turn context-pressure tracker. */
export function createContextPressureState(): ContextPressureState {
  return { compactionCount: 0, toolCallCount: 0, escalatedOnce: false };
}

/** Record a compaction event on the active turn. */
export function noteTurnCompaction(state: ContextPressureState): number {
  state.compactionCount += 1;
  return state.compactionCount;
}

/** Record a tool call executed on the active turn. */
export function noteTurnToolCall(state: ContextPressureState, count = 1): number {
  state.toolCallCount += count;
  return state.toolCallCount;
}

/** True when the turn has crossed the compaction threshold and has not escalated yet. */
export function shouldEscalateForContextPressure(
  state: ContextPressureState,
  threshold = DEFAULT_ESCALATION_COMPACTION_THRESHOLD,
): boolean {
  if (state.escalatedOnce) return false;
  return state.compactionCount >= threshold;
}

/** Result of a mid-turn context-pressure escalation check. */
export interface EscalationResult {
  escalated: boolean;
  decision?: StrategyDecision;
}

/** Build the pressure-enriched task prompt passed back to `decideStrategy`. */
function buildEscalationPrompt(task: string, state: ContextPressureState): string {
  return (
    `${task}\n\n` +
    `[Context pressure: compacted ${state.compactionCount} times, ${state.toolCallCount} tool calls so far on the main tab — ` +
    `consider delegating remaining independent scopes to focused subagents to keep the main tab clean.]`
  );
}

/**
 * Re-consult `decideStrategy` ONCE when a `direct` turn crosses the compaction
 * threshold. Always fail-open: errors return `{ escalated: true }` with no
 * decision (never re-tries on subsequent compactions in the same turn).
 */
export async function maybeEscalateForContextPressure(
  state: ContextPressureState,
  provider: LlmProvider,
  task: string,
  workspaceShape: string,
  opts?: DeciderOpts & { threshold?: number },
): Promise<EscalationResult> {
  if (!shouldEscalateForContextPressure(state, opts?.threshold)) {
    return { escalated: false };
  }
  state.escalatedOnce = true;
  const prompt = buildEscalationPrompt(task, state);
  try {
    const decision = await decideStrategy(provider, prompt, workspaceShape, opts);
    debugLog(`[ContextPressure] compactions=${state.compactionCount}, tools=${state.toolCallCount} → strategy=${decision.strategy}, roles=[${decision.roles.join(',')}]`);
    return { escalated: true, decision };
  } catch (err) {
    debugLog(`[ContextPressure] escalation failed (fail-open): ${(err as Error)?.message ?? err}`);
    return { escalated: true };
  }
}

/**
 * Create a live `onCompactionEnd` callback for a `direct` turn. Fires
 * `maybeEscalateForContextPressure` asynchronously (non-blocking, fail-open,
 * max 1× per turn) and notifies the caller when the LLM recommends `delegate`.
 */
export function createCompactionEscalationHook(opts: {
  provider: LlmProvider;
  task: string;
  workspaceShape: string;
  deciderOpts?: DeciderOpts & { threshold?: number };
  onRecommendedDelegate?: (decision: StrategyDecision, state: ContextPressureState) => void;
}): { state: ContextPressureState; onCompactionEnd: () => void } {
  const state = createContextPressureState();
  const onCompactionEnd = (): void => {
    noteTurnCompaction(state);
    if (!shouldEscalateForContextPressure(state, opts.deciderOpts?.threshold)) return;
    void maybeEscalateForContextPressure(state, opts.provider, opts.task, opts.workspaceShape, opts.deciderOpts)
      .then((res) => {
        if (res.decision?.strategy === 'delegate') opts.onRecommendedDelegate?.(res.decision, state);
      })
      .catch(() => { /* fail-open */ });
  };
  return { state, onCompactionEnd };
}
