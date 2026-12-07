/** A4: thinking forwarder coalescing, flush and failure handling. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createThinkingForwarder } from '../thinking-forwarder.js';

describe('createThinkingForwarder', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('coalesces deltas within the window into one event', () => {
    vi.useFakeTimers();
    const emit = vi.fn();
    const f = createThinkingForwarder(emit, 't1', { flushMs: 80, maxChars: 240 });
    f.push('a'); f.push('b'); f.push('c');
    expect(emit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(80);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith({ tabId: 't1', text: 'abc' });
  });

  it('flushes immediately when the buffer reaches maxChars', () => {
    const emit = vi.fn();
    const f = createThinkingForwarder(emit, 't1', { maxChars: 5 });
    f.push('12345');
    expect(emit).toHaveBeenCalledWith({ tabId: 't1', text: '12345' });
    f.dispose();
  });

  it('flush() emits pending text before a tool event and is a no-op when empty', () => {
    const emit = vi.fn();
    const f = createThinkingForwarder(emit, 't1');
    f.push('why');
    f.flush();
    f.flush();
    expect(emit).toHaveBeenCalledTimes(1);
    f.dispose();
  });

  it('dispose() flushes the remainder and cancels the timer', () => {
    vi.useFakeTimers();
    const emit = vi.fn();
    const f = createThinkingForwarder(emit, 't1');
    f.push('tail');
    f.dispose();
    vi.advanceTimersByTime(500);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('an emit failure never throws into the turn', () => {
    const emit = vi.fn(() => { throw new Error('webview dead'); });
    const f = createThinkingForwarder(emit, 't1', { maxChars: 1 });
    expect(() => f.push('x')).not.toThrow();
  });

  // SA4E-445 Bug #4: dispose() happens in dispatch's `finally` — a delta that
  // arrives afterwards (model still streaming after the abort) must not leak
  // a late " but it it it" row into the transcript.
  it('after dispose(), every push()/flush() is a no-op', () => {
    vi.useFakeTimers();
    const emit = vi.fn();
    const f = createThinkingForwarder(emit, 't1', { maxChars: 5 });
    f.push('part');
    f.dispose();
    expect(emit).toHaveBeenCalledTimes(1); // only the pre-dispose flush

    f.push(' but it it it');       // buffered path → must not emit
    f.flush();                     // explicit flush → must not emit
    f.push('12345');               // maxChars path → must not emit
    vi.advanceTimersByTime(500);   // pending timer path → must not emit
    expect(emit).toHaveBeenCalledTimes(1);
    f.dispose();                   // idempotent
    expect(emit).toHaveBeenCalledTimes(1);
  });
});
