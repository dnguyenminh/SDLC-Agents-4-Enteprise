/**
 * SA4E-445 Bug #4 — after a circuit breaker trips, tokens the model keeps
 * emitting must be blocked AT THE SOURCE: never recorded into the reply
 * collector and never forwarded to onToken/onThinking (the UAT transcript had
 * a `thinking: " but it it it it it it"` row AFTER the peer failure row).
 */
import { describe, it, expect, vi } from 'vitest';
import { createSessionPromptTurn } from '../session-host/turn-executor.js';
import { resolveContextBudget } from '../../pi-agent/context-budget-resolver.js';

/** The garbage the model kept emitting after the turn was already aborted. */
const LATE_THINKING = ' but it it it it it it';
const LATE_TEXT = ' but it it it';

/** 3 identical failing reads trip the repetitive-tool circuit breaker. */
function tripEvent(i: number): { start: unknown; end: unknown } {
  return {
    start: { type: 'tool_execution_start', toolCallId: `call-${i}`, toolName: 'read', args: { path: 'c:/projects/missing.ts' } },
    end: {
      type: 'tool_execution_end', toolCallId: `call-${i}`, toolName: 'read', args: { path: 'c:/projects/missing.ts' },
      isError: true, result: 'ENOENT: no such file or directory',
    },
  };
}

const thinkingDelta = (delta: string): unknown =>
  ({ type: 'message_update', assistantMessageEvent: { type: 'thinking_delta', delta } });
const textDelta = (delta: string): unknown =>
  ({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta } });

function scriptedSession(onPrompt: (emit: (e: unknown) => void) => void | Promise<void>) {
  let subscriber: ((e: unknown) => void) | undefined;
  let abortCalled = false;
  const session = {
    subscribe: (fn: (e: unknown) => void) => { subscriber = fn; return () => { subscriber = undefined; }; },
    prompt: vi.fn(async () => {
      await onPrompt((e) => subscriber?.(e));
      if (abortCalled) {
        const err = new Error('This operation was aborted');
        err.name = 'AbortError';
        throw err;
      }
    }),
    abort: vi.fn(async () => { abortCalled = true; }),
  };
  return session;
}

describe('post-trip token gate (Bug #4)', () => {
  it('forwards thinking BEFORE the trip but blocks every delta emitted after it', async () => {
    const session = scriptedSession((emit) => {
      emit(thinkingDelta('considering the module ')); // legitimate, pre-trip
      for (let i = 1; i <= 3; i++) {
        const e = tripEvent(i);
        emit(e.start);
        emit(e.end);              // the 3rd one trips the circuit breaker
      }
      emit(thinkingDelta(LATE_THINKING)); // model keeps generating — blocked
      emit(textDelta(LATE_TEXT));         // …as text too — blocked
    });
    const budget = resolveContextBudget({ modelId: 'test-model', nCtxDetected: 16384 });
    const promptTurn = createSessionPromptTurn(session, 'small', budget, () => undefined);
    const onToken = vi.fn();
    const onThinking = vi.fn();

    const res = await promptTurn('review this file', onToken, undefined, onThinking);

    expect(session.abort).toHaveBeenCalledTimes(1);
    expect(res.stopReason).toBe('circuit-breaker');
    // Only the pre-trip delta was forwarded (exactly once, verbatim).
    expect(onThinking.mock.calls.map((c) => c[0])).toEqual(['considering the module ']);
    expect(onToken).not.toHaveBeenCalled();
    // The garbage never reaches the reply either (collector gated too).
    expect(res.text).not.toContain('but it it');
    expect(res.text).toContain('⚠️');
  });

  it('a turn without a trip forwards deltas normally (the gate is not a blanket block)', async () => {
    const session = scriptedSession((emit) => emit(thinkingDelta('still thinking ')));
    const budget = resolveContextBudget({ modelId: 'test-model', nCtxDetected: 16384 });
    const promptTurn = createSessionPromptTurn(session, 'small', budget, () => undefined);
    const onThinking = vi.fn();

    const res = await promptTurn('review this file', undefined, undefined, onThinking);

    expect(onThinking.mock.calls.map((c) => c[0])).toEqual(['still thinking ']);
    expect(session.abort).not.toHaveBeenCalled();
    expect(res.stopReason).toBeUndefined();
  });
});
