/**
 * SA4E-445 VÒNG 6.1 (nhóm B) — the reasoning-off seams of the recovery.
 *
 * LIVE EVIDENCE (E2E run `preuat-qwen16k-r6`): the coordinator's recovery
 * summary and its batch continuations kept `thinkingLevel: 'medium'` ⇒ the
 * model burned the output budget on the monologue and died `stop=length`
 * with **0 visible text** ⇒ the user got no report at all.
 *
 * THE TWO SEAMS THIS SUITE PINS
 *   B1 — the interrupted-turn recovery summary calls `promptTurn` with the
 *        5th argument `{ disableThinking: true }` (the reasoning is OFF for
 *        that turn). The tools are NOT locked — the summary may still read
 *        the evidence.
 *   B2 — the BATCH continuation keeps the reasoning-off flag of the previous
 *        attempt (`disableThinking: true` survives the rebuild of the
 *        attempt options).
 *
 * THE NEGATIVE (the guard is NOT relaxed): a NORMAL turn (no cap trip) keeps
 * the reasoning ON — the flag is opt-in, never self-enabled.
 *
 * MUTATION PROOF: revert B1 / B2 ⇒ this suite FAILS
 * (`documents/SA4E-445/evidence/tier1/mutation-proof-preuat-vong61.mjs`).
 */
import { describe, it, expect, vi } from 'vitest';
import { attemptInterruptedTurnSummary } from '../pi-workflow-adapter/interrupted-turn-summary.js';
import { applyBatchContinuation } from '../pi-workflow-adapter/stream-loop-continuation.js';
import { runOwnTurn } from '../session-host/turn-executor-run.js';
import { createTurnState } from '../session-host/turn-executor-state.js';
import { SMALL_BUDGET } from './helpers/sa4e-445-bb-fixtures.js';
import type { LoopPromptTurnFn } from '../pi-workflow-adapter/session-turn-types.js';
import type { StreamLoopState } from '../pi-workflow-adapter/stream-loop-turn-state.js';

/** The stream-loop state of ONE coordinator turn (the batch continuation owns it). */
function makeState(over: Partial<StreamLoopState<{ text: string }>> = {}): StreamLoopState<{ text: string }> {
  return { nodeId: 'pi', turnStart: Date.now(), maxBatches: 3, promptText: 'task', streamId: 'stream-1',
    attemptOpts: {}, continuesLeft: 3, batchIndex: 0, hasSynthesized: false, totalToolCalls: 0,
    continuationPrompts: [], loopKinds: [], lastSawToken: false, lastThinkingChars: 0, totalThinkingCapTrips: 0,
    guard: { isTripped: () => false } as never, ...over };
}

/** The stream-loop input of ONE coordinator turn. */
function loopInput() {
  return { sessionId: 'coord-b2', workspaceRoot: 'C:/tmp/sa4e445-b2', originalTask: 'review', nodeId: 'pi',
    initialPrompt: 'task', firstStreamId: 'stream-1', maxContinues: 3, maxBatchBudgetContinues: 3, timeoutMs: 60000,
    onToolEvent: vi.fn(), abortActiveSession: vi.fn(), promptTurn: vi.fn(),
    streamHandler: { emitToken: vi.fn(), emitComplete: vi.fn(), emitThinking: vi.fn() } as never };
}

/** The guard factory of ONE turn (the continuation carries the guard forward). */
const makeGuard = () => ({ isTripped: () => false }) as never;

/** The fake stream handler of the recovery (the tokens are not inspected). */
const fakeHandler = () => ({ emitToken: vi.fn(), emitThinking: vi.fn(), emitComplete: vi.fn() }) as never;

/** The stream-loop input of the interrupted-turn recovery. */
function summaryInput(promptTurn: LoopPromptTurnFn) {
  return { promptTurn, streamHandler: fakeHandler(), initialPrompt: 'q', firstStreamId: 's-1',
    maxContinues: 1, timeoutMs: 0, onToolEvent: () => undefined, abortActiveSession: () => undefined };
}

/** Run the recovery summary and return the recorded promptTurn calls. */
async function runSummary(promptTurn: ReturnType<typeof vi.fn>): Promise<unknown[][]> {
  await attemptInterruptedTurnSummary(summaryInput(promptTurn as never) as never, {
    nodeId: 'pi', streamId: 's-1', turnStart: Date.now(), totalToolCalls: 3,
  });
  return promptTurn.mock.calls;
}

describe('SA4E-445 Vòng 6.1 (B1) — the recovery summary thinks OFF', () => {
  it('(d1) the summary call passes { disableThinking: true } as the 5th argument', async () => {
    const promptTurn = vi.fn(async () => ({ text: 'SUMMARY' }));
    const calls = await runSummary(promptTurn);
    expect(calls[0]?.[4]).toEqual({ disableThinking: true });
  });

  it('(d2) the recovery summary does NOT lock the tools', async () => {
    const promptTurn = vi.fn(async () => ({ text: 'SUMMARY' }));
    const calls = await runSummary(promptTurn);
    const opts = calls[0]?.[4] as { lockAllTools?: boolean; synthesisMode?: boolean };
    expect(opts.lockAllTools).toBeUndefined();
    expect(opts.synthesisMode).toBeUndefined();
  });

  it('(d3) the summary still runs ONE model call (the recovery is not skipped)', async () => {
    const promptTurn = vi.fn(async () => ({ text: 'SUMMARY' }));
    const calls = await runSummary(promptTurn);
    expect(calls).toHaveLength(1);
  });
});

describe('SA4E-445 Vòng 6.1 (B2) — the batch continuation keeps the reasoning OFF', () => {
  it('(e1) the rebuilt attempt options KEEP disableThinking', () => {
    const state = makeState({ attemptOpts: { disableThinking: true } });
    const advanced = applyBatchContinuation(state, loopInput() as never,
      { text: '', stopReason: 'batch-budget-reached' } as never, makeGuard);
    expect(advanced).toBe(true);
    expect((state.attemptOpts as { disableThinking?: boolean }).disableThinking).toBe(true);
  });

  it('(e2) the batch continuation still carries the guard forward', () => {
    const state = makeState({ attemptOpts: { disableThinking: true } });
    applyBatchContinuation(state, loopInput() as never,
      { text: '', stopReason: 'batch-budget-reached' } as never, makeGuard);
    expect((state.attemptOpts as { repetitiveGuard?: unknown }).repetitiveGuard).toBe(state.guard);
  });

  it('(e3) a batch continuation NEVER self-enables the reasoning-off flag', () => {
    const state = makeState({ attemptOpts: {} });
    applyBatchContinuation(state, loopInput() as never,
      { text: '', stopReason: 'batch-budget-reached' } as never, makeGuard);
    expect((state.attemptOpts as { disableThinking?: boolean }).disableThinking).toBeUndefined();
  });
});

describe('SA4E-445 Vòng 6.1 (negative) — a NORMAL turn keeps the reasoning ON', () => {
  /** A fake SDK session that records the thinking-level changes. */
  function fakeSession() {
    let level = 'medium';
    return { id: 'pi-b2', sessionId: 'pi-b2', subscribe: vi.fn(() => () => undefined),
      prompt: vi.fn(async () => undefined), abort: vi.fn(async () => undefined),
      get thinkingLevel(): string { return level; },
      setThinkingLevel: vi.fn((next: string) => { level = next; }), };
  }

  /** The turn state of one session host (the fake SDK session inside). */
  const turnStateOf = (session: unknown) =>
    createTurnState({ session, tier: 'small', budget: SMALL_BUDGET, getFile: () => undefined });

  it('(f1) a normal turn (no cap trip) does NOT turn the reasoning off', async () => {
    const session = fakeSession();
    await runOwnTurn(turnStateOf(session), 'do the work', undefined, undefined, undefined, { turnOrigin: 'user' });
    expect(session.setThinkingLevel).not.toHaveBeenCalled();
  });

  it('(f2) a normal turn keeps the reasoning level untouched', async () => {
    const session = fakeSession();
    await runOwnTurn(turnStateOf(session), 'do the work', undefined, undefined, undefined, { turnOrigin: 'user' });
    expect(session.thinkingLevel).toBe('medium');
  });
});
