/**
 * SA4E-454 Đợt 1 — 1D-1: the Pi SDK auto-retry lifecycle drives the working
 * status (spinner stays up during a retry cooldown, clears only on final
 * failure).
 *
 * Seam (turn-executor-run.ts is Milestone-2-locked, so the sink rides on the
 * pump): createSessionPromptTurn(..., onWorkingStatus) → createTurnState →
 * pumpCtx → pumpSessionPrompt merges it into the turn hooks →
 * subscribeTurnEvents forwards auto_retry_start / auto_retry_end BEFORE the
 * trip gate, so even a tripped turn reports its retry lifecycle.
 */
import { describe, it, expect, vi } from 'vitest';
import { createSessionPromptTurn } from '../session-host/turn-executor.js';
import { resolveContextBudget } from '../../pi-agent/context-budget-resolver.js';

const autoRetryStart = (attempt: number, maxAttempts: number, delayMs: number): unknown =>
  ({ type: 'auto_retry_start', attempt, maxAttempts, delayMs, errorMessage: 'HTTP 429' });
const autoRetryEnd = (success: boolean, attempt: number): unknown =>
  ({ type: 'auto_retry_end', success, attempt, finalError: success ? undefined : 'HTTP 429' });
const textDelta = (delta: string): unknown =>
  ({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta } });

function tripEvent(i: number): { start: unknown; end: unknown } {
  return {
    start: { type: 'tool_execution_start', toolCallId: `call-${i}`, toolName: 'read', args: { path: 'c:/missing.ts' } },
    end: { type: 'tool_execution_end', toolCallId: `call-${i}`, toolName: 'read', args: { path: 'c:/missing.ts' }, isError: true, result: 'ENOENT' },
  };
}

function scriptedSession(onPrompt: (emit: (e: unknown) => void) => void | Promise<void>) {
  let subscriber: ((e: unknown) => void) | undefined;
  return {
    subscribe: (fn: (e: unknown) => void) => { subscriber = fn; return () => { subscriber = undefined; }; },
    prompt: vi.fn(async () => { await onPrompt((e) => subscriber?.(e)); }),
    abort: vi.fn(async () => {}),
  };
}

function makeTurn(session: unknown, onWorkingStatus: (w: boolean, label: string) => void) {
  const budget = resolveContextBudget({ modelId: 'test-model', nCtxDetected: 16384 });
  // The 10th parameter is the SA4E-454 1D-1 working-status sink.
  return createSessionPromptTurn(
    session, 'small', budget, () => undefined,
    undefined, undefined, undefined, 'tab-1', undefined, onWorkingStatus,
  );
}

describe('SA4E-454 1D-1 — auto_retry_start/end → onWorkingStatus', () => {
  it('start sends working:true with attempt/maxAttempts/delayMs; success end keeps working:true', async () => {
    const calls: Array<[boolean, string]> = [];
    const session = scriptedSession((emit) => {
      emit(autoRetryStart(1, 3, 2000));
      emit(textDelta('partial answer '));
      emit(autoRetryEnd(true, 1));
      emit(textDelta('final answer'));
    });
    const promptTurn = makeTurn(session, (w, l) => { calls.push([w, l]); });

    const res = await promptTurn('do the task', vi.fn());

    expect(calls).toEqual([
      [true, 'Retry 1/3 — waiting 2s…'],
      [true, 'Retry 1 succeeded — continuing…'],
    ]);
    expect(res.text).toContain('final answer');
  });

  it('only a FAILED retry end sends working:false', async () => {
    const calls: Array<[boolean, string]> = [];
    const session = scriptedSession((emit) => {
      emit(autoRetryStart(2, 3, 4000));
      emit(autoRetryEnd(false, 3));
    });
    const promptTurn = makeTurn(session, (w, l) => { calls.push([w, l]); });

    await promptTurn('do the task');

    expect(calls).toEqual([
      [true, 'Retry 2/3 — waiting 4s…'],
      [false, 'Retry failed after 3 attempt(s)'],
    ]);
  });

  it('forwards the retry events even AFTER the trip gate fired (before the guards)', async () => {
    const calls: Array<[boolean, string]> = [];
    const session = scriptedSession((emit) => {
      for (let i = 1; i <= 3; i++) { const e = tripEvent(i); emit(e.start); emit(e.end); }
      // The circuit breaker is tripped — but the retry lifecycle must still
      // reach the working-status sink (forwarded before the trip gate).
      emit(autoRetryStart(1, 2, 1000));
      emit(autoRetryEnd(false, 1));
    });
    const promptTurn = makeTurn(session, (w, l) => { calls.push([w, l]); });

    await promptTurn('do the task');

    expect(calls).toContainEqual([true, 'Retry 1/2 — waiting 1s…']);
    expect(calls).toContainEqual([false, 'Retry failed after 1 attempt(s)']);
  });

  it('a turn without retry events never touches the sink', async () => {
    const onWorkingStatus = vi.fn();
    const session = scriptedSession((emit) => { emit(textDelta('plain answer')); });
    const promptTurn = makeTurn(session, onWorkingStatus);

    await promptTurn('hi');

    expect(onWorkingStatus).not.toHaveBeenCalled();
  });
});
