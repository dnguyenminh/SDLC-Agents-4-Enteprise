/**
 * SA4E-454 m3 Bug #5 — realtime live-context usage from the Pi SDK.
 *
 * UAT: the gauge only updated AFTER a whole turn (and read 0 on worker
 * tabs). `message_end` carries the assistant message's REAL `usage`, so the
 * pump forwards it after EVERY LLM/tool step via `onContextUsage`.
 */
import { describe, it, expect, vi } from 'vitest';
import { forwardContextUsage, withContextUsage, messageEndLiveTokens } from '../turn-context-usage.js';
import type { SessionTurnHooks } from '../turn-guards.js';

/** A hooks object capturing the onContextUsage sink. */
function hooksOf(): { hooks: SessionTurnHooks; onContextUsage: ReturnType<typeof vi.fn> } {
  const onContextUsage = vi.fn();
  return { hooks: { onContextUsage } as SessionTurnHooks, onContextUsage };
}

describe('SA4E-454 m3 Bug #5 — messageEndLiveTokens', () => {
  it('reads totalTokens of an assistant message_end (the UAT 31,714 case)', () => {
    const e = { type: 'message_end', message: { role: 'assistant', usage: { totalTokens: 31714, input: 30000, output: 1714 } } };
    expect(messageEndLiveTokens(e)).toBe(31714);
  });

  it('falls back to input + cacheRead + output when totalTokens is absent', () => {
    const e = { type: 'message_end', message: { role: 'assistant', usage: { input: 1000, cacheRead: 200, output: 50 } } };
    expect(messageEndLiveTokens(e)).toBe(1250);
  });

  it('ignores user messages, non message_end events, and zero usage', () => {
    expect(messageEndLiveTokens({ type: 'message_end', message: { role: 'user', usage: { totalTokens: 500 } } })).toBeUndefined();
    expect(messageEndLiveTokens({ type: 'turn_end', message: { role: 'assistant', usage: { totalTokens: 500 } } })).toBeUndefined();
    expect(messageEndLiveTokens({ type: 'message_end', message: { role: 'assistant', usage: { totalTokens: 0 } } })).toBeUndefined();
    expect(messageEndLiveTokens(null)).toBeUndefined();
  });
});

describe('SA4E-454 m3 Bug #5 — forwardContextUsage / withContextUsage', () => {
  it('forwards the live total with the session window on every assistant message_end', () => {
    const { hooks, onContextUsage } = hooksOf();
    forwardContextUsage(
      { type: 'message_end', message: { role: 'assistant', usage: { totalTokens: 31714 } } },
      hooks, 128000,
    );
    expect(onContextUsage).toHaveBeenCalledTimes(1);
    expect(onContextUsage).toHaveBeenCalledWith(31714, 128000);
  });

  it('does NOT fire for tool events mid-turn', () => {
    const { hooks, onContextUsage } = hooksOf();
    forwardContextUsage({ type: 'tool_execution_end', isError: false }, hooks, 128000);
    expect(onContextUsage).not.toHaveBeenCalled();
  });

  it('withContextUsage merges the pump-level sink into the turn hooks', () => {
    const sink = vi.fn();
    const merged = withContextUsage({ onContextUsage: sink }, {});
    merged.onContextUsage?.(42, 16384);
    expect(sink).toHaveBeenCalledWith(42, 16384);
    // An existing hook wins (never overwritten).
    const own = vi.fn();
    const kept = withContextUsage({ onContextUsage: sink }, { onContextUsage: own });
    expect(kept.onContextUsage).toBe(own);
  });
});
