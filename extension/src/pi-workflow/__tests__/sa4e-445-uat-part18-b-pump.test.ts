import { describe, expect, it, vi } from 'vitest';
import { pumpSessionPrompt } from '../session-host/turn-pump.js';
import { ToolEventTracker, type EventCollector } from '../pi-event-mapper.js';

function sessionEmitting(events: unknown[]) {
  let subscriber: ((event: unknown) => void) | undefined;
  return {
    subscribe: (fn: (event: unknown) => void) => {
      subscriber = fn;
      return () => { subscriber = undefined; };
    },
    prompt: vi.fn(async () => { for (const event of events) subscriber?.(event); }),
    abort: vi.fn(async () => undefined),
  };
}

function delta(kind: 'thinking_delta' | 'text_delta', value: string): unknown {
  return { type: 'message_update', assistantMessageEvent: { type: kind, delta: value } };
}

async function pump(events: unknown[]) {
  const collector: EventCollector = { chunks: [], toolCalls: [], text: '', thinking: '' };
  const hooks = { onToken: vi.fn(), onThinking: vi.fn() };
  await pumpSessionPrompt(
    { session: sessionEmitting(events) }, 'review', collector, new ToolEventTracker(), hooks,
  );
  return hooks;
}

describe('SA4E-445 JJ9 — live deltas are forwarded once', () => {
  it('does not repeat the final thinking chunk on non-delta events', async () => {
    const hooks = await pump([
      delta('thinking_delta', ' much'),
      { type: 'message_update', assistantMessageEvent: { type: 'thinking_end' } },
      { type: 'message_end', message: { role: 'assistant' } },
      { type: 'turn_end' }, { type: 'agent_end' },
    ]);
    expect(hooks.onThinking.mock.calls).toEqual([[' much']]);
  });

  it('does not repeat the final text chunk on non-delta events', async () => {
    const hooks = await pump([
      delta('text_delta', 'ok'),
      { type: 'message_update', assistantMessageEvent: { type: 'text_end' } },
      { type: 'message_end', message: { role: 'assistant' } }, { type: 'turn_end' },
    ]);
    expect(hooks.onToken.mock.calls).toEqual([['ok']]);
  });
});
