/**
 * DEFECT-CHAT16K-09 (split out of chat16k-max-tokens-and-length.test.ts — the
 * repo size gate keeps every test function <= 20 logical SLOC):
 * `stopReason === 'length'` with an EMPTY response surfaces as
 * `SessionPromptError` (`PI_OUTPUT_TRUNCATED_EMPTY`); a partial non-empty
 * response does NOT throw.
 */
import { describe, it, expect } from 'vitest';
import { resolveContextBudget } from '../../../pi-agent/context-budget-resolver.js';
import { createSessionPromptTurn } from '../turn-executor.js';
import { OUTPUT_TRUNCATED_EMPTY_MESSAGE, SessionPromptError } from '../prompt-error.js';

/** A scripted session that emits ONE assistant message then completes. */
function scriptedSession(emit: (notify: (e: unknown) => void) => Promise<void>) {
  const listeners: Array<(e: unknown) => void> = [];
  return {
    messages: [] as unknown[],
    subscribe: (fn: (e: unknown) => void) => { listeners.push(fn); return () => {}; },
    prompt: async () => emit((e) => { for (const fn of listeners) fn(e); }),
  };
}

function promptTurnOf(session: ReturnType<typeof scriptedSession>) {
  const budget16k = resolveContextBudget({ modelId: 'qwen-text', nCtxDetected: 16384 });
  return createSessionPromptTurn(session, 'small', budget16k, () => undefined);
}

describe('DEFECT-CHAT16K-09 — Surface stopReason === "length" with empty response as SessionPromptError', () => {
  it('throws SessionPromptError (PI_OUTPUT_TRUNCATED_EMPTY) when stopReason=length and only 1-token thinking was produced', async () => {
    const session = scriptedSession(async (notify) => {
      const msg = { role: 'assistant', content: [{ type: 'thinking', thinking: 'Let' }], stopReason: 'length' };
      session.messages.push(msg);
      notify({ type: 'message_update', assistantMessageEvent: { type: 'thinking_delta', delta: 'Let' } });
      notify({ type: 'message_end', message: msg });
    });
    const turn = promptTurnOf(session);
    await expect(turn('Explain routes')).rejects.toThrow(SessionPromptError);
    await expect(turn('Explain routes')).rejects.toThrow(OUTPUT_TRUNCATED_EMPTY_MESSAGE);
  });

  it('does NOT throw when stopReason=length still produced non-empty response text', async () => {
    const session = scriptedSession(async (notify) => {
      notify({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta: 'Partial answer here' } });
      notify({ type: 'message_end', message: { role: 'assistant', content: [{ type: 'text', text: 'Partial answer here' }], stopReason: 'length' } });
    });
    const turn = promptTurnOf(session);
    await expect(turn('Explain routes')).resolves.toMatchObject({ text: 'Partial answer here', stopReason: 'length' });
  });
});