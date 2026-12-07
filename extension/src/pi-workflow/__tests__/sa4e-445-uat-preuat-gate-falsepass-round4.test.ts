/**
 * SA4E-445 — the Pre-UAT Gate: round 4 — the coordinator's FINAL continuation
 * must NOT think any more (the reasoning was eating the whole output budget).
 *
 * LIVE EVIDENCE (E2E run `preuat-qwen16k`, 2026-12-06, `qwen-text` 16K — NOT
 * a theory): the coordinator's last continuation (the thinking-cap trip that
 * granted `abortOnCap = false`) kept `thinkingLevel: 'medium'` ⇒ the model
 * burned **8.811** REASONING chars and died `stop=length` with **0 visible
 * text** ⇒ the coordinator produced NO synthesis (the user only received the
 * deterministic fallback report).
 *
 * THE FIX THIS SUITE PINS
 *   P0-E — the coordinator's final continuation runs with the reasoning OFF
 *          (`disableThinking: true` on the attempt options): the model writes
 *          the report DIRECTLY. The tools are NOT locked — the coordinator
 *          keeps `worker_findings_recall`.
 *
 * MUTATION PROOF: revert the rule ⇒ the matching test FAILS.
 */
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { AssistantRepetitionMonitor } from '../assistant-repetition-monitor.js';
import { applyLoopContinuation } from '../pi-workflow-adapter/stream-loop-continuation.js';
import { runOwnTurn } from '../session-host/turn-executor-run.js';
import { createSessionPromptTurn } from '../session-host/turn-executor.js';
import { createTurnState } from '../session-host/turn-executor-state.js';
import { resolveContextBudget } from '../../pi-agent/context-budget-resolver.js';
import { getAgentRuns, resetAgentRuns } from '../peer/agent-runs.js';
import { SMALL_BUDGET } from './helpers/sa4e-445-bb-fixtures.js';
import type { StreamLoopState, TurnSignal } from '../pi-workflow-adapter/stream-loop-turn-state.js';

/** The state of a coordinator turn that starts with 3 continuations. */
function makeState(over: Partial<StreamLoopState<any>> = {}): StreamLoopState<any> {
  return { nodeId: 'pi', turnStart: Date.now(), maxBatches: 3, promptText: 'task', streamId: 'stream-1',
    attemptOpts: {}, continuesLeft: 3, batchIndex: 0, hasSynthesized: false, totalToolCalls: 0,
    continuationPrompts: [], loopKinds: [], lastSawToken: false, lastThinkingChars: 0, totalThinkingCapTrips: 0,
    guard: { isTripped: () => false } as any, ...over };
}

/** The signal of a thinking-cap trip (the REAL 8.811c of the live run). */
const capSignal = (thinkLen = 8811): TurnSignal => ({
  loopKind: 'thinking', loopReason: 'thinking_budget_exceeded', turnThinkingChars: thinkLen,
  sawToken: true, live: true,
});

/** The monitors of ONE turn (the continuation prompt reads the thinking tail). */
const monitors = () => ({ thinking: new AssistantRepetitionMonitor(), answer: new AssistantRepetitionMonitor() });

/** The stream handler of ONE turn (the continuation emits a notice). */
const streamHandler = () => ({
  emitToken: vi.fn(), emitComplete: vi.fn(), emitThinking: vi.fn(),
});

/** Register ONE delegated run ⇒ the session becomes a COORDINATOR. */
function openWorkerRun(parentTabId: string): void {
  getAgentRuns().open({
    runId: 'run-1', tabId: 'worker-tab-1', parentTabId, role: 'qa-agent', scope: 'scope-1',
    title: 'worker', round: 1, attempt: 1, state: 'finished', startedAt: '2026-12-06T05:00:00.000Z',
    filesCovered: [],
  } as never);
}

/** The stream-loop input of ONE coordinator turn. */
function loopInput(sessionId: string, workspaceRoot: string) {
  return {
    sessionId, workspaceRoot, originalTask: 'review', nodeId: 'pi', initialPrompt: 'task',
    firstStreamId: 'stream-1', maxContinues: 3, maxBatchBudgetContinues: 3, timeoutMs: 60000,
    onToolEvent: vi.fn(), abortActiveSession: vi.fn(), promptTurn: vi.fn(), streamHandler: streamHandler() as never,
  };
}

/** The guard factory of ONE turn (the continuation carries a fresh guard). */
const makeGuard = () => ({ isTripped: () => false }) as never;

describe('SA4E-445 — round 4: the coordinator\'s FINAL continuation thinks OFF', () => {
  let ws = '';
  beforeEach(() => { ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-fp4-')); });
  afterEach(() => { resetAgentRuns(); if (ws) fs.rmSync(ws, { recursive: true, force: true }); });

  it('turns the reasoning OFF on the coordinator\'s last (non-abortable) continuation', () => {
    const sessionId = 'coord-final';
    openWorkerRun(sessionId);
    const state = makeState({ totalThinkingCapTrips: 2 });
    const signal = capSignal();
    const out = applyLoopContinuation(state, loopInput(sessionId, ws) as never, { text: '' } as never,
      signal, monitors() as never, makeGuard);
    expect(out).toBe('continue');
    // The coordinator got its final turn (`abortOnCap = false`).
    expect(signal.abortOnCap).toBe(false);
    // THE FIX: the continuation runs WITHOUT the reasoning channel.
    expect((state.attemptOpts as { disableThinking?: boolean }).disableThinking).toBe(true);
  });

  it('does NOT lock the tools (the coordinator keeps worker_findings_recall)', () => {
    const sessionId = 'coord-final-tools';
    openWorkerRun(sessionId);
    const state = makeState({ totalThinkingCapTrips: 2 });
    applyLoopContinuation(state, loopInput(sessionId, ws) as never, { text: '' } as never,
      capSignal(), monitors() as never, makeGuard);
    const opts = state.attemptOpts as { lockAllTools?: boolean; synthesisMode?: boolean };
    expect(opts.lockAllTools).toBeUndefined();
    expect(opts.synthesisMode).toBeUndefined();
  });

  it('leaves a WORKER continuation untouched (the reasoning stays on)', () => {
    // No delegated run ⇒ the session is NOT a coordinator.
    const state = makeState({ totalThinkingCapTrips: 2 });
    applyLoopContinuation(state, loopInput('worker-session', ws) as never, { text: '' } as never,
      capSignal(), monitors() as never, makeGuard);
    expect((state.attemptOpts as { disableThinking?: boolean }).disableThinking).toBeUndefined();
  });
});

describe('SA4E-445 — round 4: the host honours `disableThinking` (and restores the level)', () => {
  /** A fake SDK session that records the thinking-level changes + their order. */
  function fakeSession(over: Record<string, unknown> = {}) {
    const order: string[] = [];
    let level = 'medium';
    return { id: 'pi-fp4', sessionId: 'pi-fp4', subscribe: vi.fn(() => () => undefined),
      prompt: vi.fn(async () => { order.push('prompt'); }), abort: vi.fn(async () => undefined),
      get thinkingLevel(): string { return level; },
      setThinkingLevel: vi.fn((next: string) => { level = next; order.push(`level:${next}`); }), order, ...over };
  }

  /** The turn state of one session host (the fake SDK session inside). */
  const turnStateOf = (session: unknown) => createTurnState({ session, tier: 'small', budget: SMALL_BUDGET, getFile: () => undefined });

  it('turns the reasoning OFF for that turn and restores it afterwards', async () => {
    const session = fakeSession();
    await runOwnTurn(turnStateOf(session), 'write the report', undefined, undefined, undefined,
      { turnOrigin: 'user', disableThinking: true });
    expect(session.order[0]).toBe('level:off');
    expect(session.order[1]).toBe('prompt');
    expect(session.thinkingLevel).toBe('medium');
  });

  it('restores the level even when the turn throws', async () => {
    const session = fakeSession({ prompt: vi.fn(async () => { throw new Error('provider exploded'); }) });
    await expect(runOwnTurn(turnStateOf(session), 'write the report', undefined, undefined, undefined,
      { turnOrigin: 'user', disableThinking: true })).rejects.toThrow('provider exploded');
    expect(session.setThinkingLevel).toHaveBeenCalledWith('off');
    expect(session.thinkingLevel).toBe('medium');
  });

  it('keeps the reasoning ON for a normal turn (the flag is opt-in)', async () => {
    const session = fakeSession();
    await runOwnTurn(turnStateOf(session), 'do the work', undefined, undefined, undefined,
      { turnOrigin: 'user' });
    expect(session.setThinkingLevel).not.toHaveBeenCalled();
  });
});

describe('SA4E-445 — round 4: the seam flag REACHES the provider (the whole chain)', () => {
  it('attemptOpts.disableThinking -> promptTurn(5th arg) -> runOwnTurn -> setThinkingLevel(off)', async () => {
    // The seam test above only proves the FLAG is built; this test proves the
    // flag TRAVELS: `session-turn-stream-loop.ts` passes `state.attemptOpts`
    // as the 5th argument of `promptTurn` ⇒ `turn-executor.ts` ⇒
    // `turn-executor-chain.ts` ⇒ `runOwnTurn` ⇒ `setThinkingLevel('off')`.
    const order: string[] = [];
    let level = 'medium';
    const session = {
      subscribe: vi.fn(() => () => undefined),
      prompt: vi.fn(async () => { order.push('prompt'); }),
      get thinkingLevel(): string { return level; },
      setThinkingLevel: vi.fn((next: string) => { level = next; order.push(`level:${next}`); }),
    };
    const budget = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
    const promptTurn = createSessionPromptTurn(session, 'small', budget, () => undefined);
    await promptTurn('write the report', undefined, undefined, undefined, { disableThinking: true });
    expect(session.setThinkingLevel).toHaveBeenCalledWith('off');
    expect(order[0]).toBe('level:off');
    expect(order[1]).toBe('prompt');
    // The level is restored for the turns that follow.
    expect(session.thinkingLevel).toBe('medium');
  });
});
