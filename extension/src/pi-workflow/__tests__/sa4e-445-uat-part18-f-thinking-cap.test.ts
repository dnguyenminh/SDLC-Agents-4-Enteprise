/**
 * SA4E-445 JJ29 — coordinator hard-abort at 4000c thinking cap
 * 
 * Tests:
 * 1. Coordinator on last continuation (continuesLeft <= 1) with thinking budget exceeded → allowed to proceed (abortOnCap=false)
 * 2. capped: true is still logged/counted
 * 3. SA4E-445 KK2: the coordinator AT the cap is ALLOWED (one final,
 *    non-abortable turn) — the old inverted guard denied it and the
 *    coordinator died silently (UAT `da53d44b` `[23]`, 4.008c,
 *    `stop=aborted`, 0 final report after 40 minutes)
 * 4. Non-coordinator turns unchanged
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { shouldContinueLoop } from '../pi-workflow-adapter/stream-loop-continuation.js';
import { thinkingContinuationCtx } from '../pi-workflow-adapter/thinking-continuation-ctx.js';
import { getAgentRuns, resetAgentRuns } from '../peer/agent-runs.js';
import type { StreamLoopState, TurnSignal, ThinkingContinuationCtx } from '../pi-workflow-adapter/stream-loop-turn-state.js';
import type { StreamLoopTurnInput } from '../pi-workflow-adapter/session-turn-types.js';
import { MAX_COORDINATOR_THINKING_CAPS } from '../pi-workflow-adapter/stream-loop-continuation.js';

function makeState(overrides: Partial<StreamLoopState<any>> = {}): StreamLoopState<any> {
  return {
    nodeId: 'test',
    turnStart: Date.now(),
    maxBatches: 3,
    promptText: 'test',
    streamId: 'stream-1',
    attemptOpts: {},
    continuesLeft: 2,
    batchIndex: 0,
    hasSynthesized: false,
    totalToolCalls: 0,
    continuationPrompts: [],
    loopKinds: [],
    lastThinkingChars: 0,
    totalThinkingCapTrips: 0,
    guard: { isTripped: () => false } as any,
    ...overrides,
  };
}

function makeSignal(overrides: Partial<TurnSignal> = {}): TurnSignal {
  return {
    loopKind: 'thinking',
    loopReason: 'thinking_budget_exceeded',
    turnThinkingChars: 5000,
    sawToken: true,
    live: true,
    ...overrides,
  };
}

function makeInput(overrides: Partial<StreamLoopTurnInput<any>> = {}): StreamLoopTurnInput<any> {
  return {
    sessionId: 'coordinator-session',
    workspaceRoot: '/tmp',
    originalTask: 'test task',
    initialPrompt: 'test',
    firstStreamId: 'stream-1',
    firstAttemptOpts: {},
    maxBatchBudgetContinues: 3,
    maxContinues: 3,
    timeoutMs: 60000,
    nCtx: 16384,
    abortActiveSession: vi.fn(),
    onToolEvent: vi.fn(),
    promptTurn: vi.fn(),
    streamHandler: { emitToken: vi.fn(), emitComplete: vi.fn() },
    ...overrides,
  };
}

describe('SA4E-445 JJ29 — coordinator thinking cap last continuation', () => {
  beforeEach(() => {
    resetAgentRuns();
  });

  it('coordinator on last continuation (continuesLeft=1) with thinking budget exceeded → allowed (abortOnCap=false)', () => {
    const state = makeState({ continuesLeft: 1, totalThinkingCapTrips: MAX_COORDINATOR_THINKING_CAPS - 1 });
    const signal = makeSignal();
    const ctx: ThinkingContinuationCtx = { isCoordinator: true, recallExhausted: false, groundedFindings: '' };
    
    const result = shouldContinueLoop(state, signal, ctx);
    
    expect(result).toBe(true); // allowed to proceed
    expect(ctx.abortOnCap).toBe(false); // abortOnCap=false set
    expect(state.totalThinkingCapTrips).toBe(MAX_COORDINATOR_THINKING_CAPS); // still counted
  });

  it('coordinator on second-to-last continuation (continuesLeft=2) at the cap → ALLOWED (KK2: the inverted guard killed the coordinator)', () => {
    const state = makeState({ continuesLeft: 2, totalThinkingCapTrips: MAX_COORDINATOR_THINKING_CAPS - 1 });
    const signal = makeSignal();
    const ctx: ThinkingContinuationCtx = { isCoordinator: true, recallExhausted: false, groundedFindings: '' };
    
    const result = shouldContinueLoop(state, signal, ctx);
    
    // SA4E-445 KK2: the coordinator gets ONE final, NON-abortable turn — the
    // old inverted guard (`continuesLeft > 1` ⇒ deny) aborted it at the 2nd
    // cap (UAT `da53d44b` `[23]`, 4.008c, `stop=aborted`, 0 final report).
    expect(result).toBe(true);
    expect(ctx.abortOnCap).toBe(false);
    expect(signal.abortOnCap).toBe(false);
    expect(state.continuesLeft).toBe(0);
    expect(state.totalThinkingCapTrips).toBe(MAX_COORDINATOR_THINKING_CAPS);
  });

  it('coordinator with continuesLeft=0 (no continuations left) → denied', () => {
    const state = makeState({ continuesLeft: 0, totalThinkingCapTrips: MAX_COORDINATOR_THINKING_CAPS - 1 });
    const signal = makeSignal();
    const ctx: ThinkingContinuationCtx = { isCoordinator: true, recallExhausted: false, groundedFindings: '' };
    
    const result = shouldContinueLoop(state, signal, ctx);
    
    expect(result).toBe(false); // denied
  });

  it('coordinator NOT at MAX_COORDINATOR_THINKING_CAPS yet → allowed (normal behavior)', () => {
    const state = makeState({ continuesLeft: 2, totalThinkingCapTrips: 0 });
    const signal = makeSignal();
    const ctx: ThinkingContinuationCtx = { isCoordinator: true, recallExhausted: false, groundedFindings: '' };
    
    const result = shouldContinueLoop(state, signal, ctx);
    
    expect(result).toBe(true); // allowed
    expect(ctx.abortOnCap).toBeUndefined(); // not set
  });

  it('coordinator at MAX_COORDINATOR_THINKING_CAPS with continuations left → ALLOWED (KK2: never a silent abort)', () => {
    const state = makeState({ continuesLeft: 3, totalThinkingCapTrips: MAX_COORDINATOR_THINKING_CAPS });
    const signal = makeSignal();
    const ctx: ThinkingContinuationCtx = { isCoordinator: true, recallExhausted: false, groundedFindings: '' };
    
    const result = shouldContinueLoop(state, signal, ctx);
    
    // SA4E-445 KK2: at the cap the coordinator is NOT denied — it gets ONE
    // final turn that cannot be aborted on the cap, and the continuation
    // budget is exhausted (`continuesLeft = 0`) so the NEXT trip is refused.
    expect(result).toBe(true);
    expect(ctx.abortOnCap).toBe(false);
    expect(signal.abortOnCap).toBe(false);
    expect(state.continuesLeft).toBe(0);
    // The counter is incremented BEFORE the cap test ⇒ this trip is #MAX+1
    // (the fixture already sat at the cap).
    expect(state.totalThinkingCapTrips).toBe(MAX_COORDINATOR_THINKING_CAPS + 1);
  });

  it('non-coordinator turn unchanged (thinking cap only applies to coordinator)', () => {
    const state = makeState({ continuesLeft: 1, totalThinkingCapTrips: MAX_COORDINATOR_THINKING_CAPS });
    const signal = makeSignal();
    const ctx: ThinkingContinuationCtx = { isCoordinator: false, recallExhausted: false, groundedFindings: '' };
    
    const result = shouldContinueLoop(state, signal, ctx);
    
    // Non-coordinator: MAX_COORDINATOR_THINKING_CAPS doesn't apply
    // Only continuesLeft limits it. With continuesLeft=1, one more continuation allowed.
    expect(result).toBe(true);
    expect(ctx.abortOnCap).toBeUndefined();
  });

  it('thinkingContinuationCtx sets isCoordinator correctly for coordinator session', () => {
    const registry = getAgentRuns();
    registry.open({
      runId: 'run-1',
      role: 'qa-agent', scope: 'src', title: 'qa-agent → src', round: 1,
      attempt: 1, state: 'running', startedAt: new Date().toISOString(), filesCovered: [],
      parentTabId: 'coordinator-session', tabId: 'child-1',
    });
    
    const input = makeInput({ sessionId: 'coordinator-session' });
    const ctx = thinkingContinuationCtx(input);
    
    expect(ctx.isCoordinator).toBe(true);
  });

  it('thinkingContinuationCtx sets isCoordinator=false for non-coordinator session', () => {
    const input = makeInput({ sessionId: 'worker-session' });
    const ctx = thinkingContinuationCtx(input);
    
    expect(ctx.isCoordinator).toBe(false);
  });

  it('coordinator with recallExhausted=true still denied even on last continuation (X8 safety)', () => {
    const state = makeState({ continuesLeft: 1, totalThinkingCapTrips: MAX_COORDINATOR_THINKING_CAPS - 1 });
    const signal = makeSignal();
    const ctx: ThinkingContinuationCtx = { isCoordinator: true, recallExhausted: true, groundedFindings: '' };
    
    const result = shouldContinueLoop(state, signal, ctx);
    
    // X8 safety: recall exhausted → stop regardless
    expect(result).toBe(false);
  });
});