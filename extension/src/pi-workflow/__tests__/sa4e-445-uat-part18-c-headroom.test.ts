/**
 * SA4E-445 Part 18C - JJ2: Token headroom calibration from message_end usage.
 *
 * Tests that observeMessageEnd() calibrates liveContextTokens from message usage,
 * cutting cumulative drift that usedTokens alone accumulates.
 * Also tests R5: liveContextTokens vs usedTokens gauge context.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GuardState } from '../session-host/repetitive-guard-state.js';
import { createGuardState } from '../session-host/repetitive-guard-state.js';
import { observeMessageEnd } from '../session-host/repetitive-guard-events.js';

describe('SA4E-445 Part 18C - JJ2 Headroom Calibration', () => {
  let ws: string;
  beforeEach(() => { ws = typeof globalThis !== 'undefined' && (globalThis as any).process?.cwd ? globalThis.process.cwd() : '.'; });
  afterEach(() => {});

  it('JJ2: observeMessageEnd calibrates liveContextTokens from message usage', () => {
    const state = createGuardState(1000);
    const event = {
      assistantMessageEvent: { role: 'assistant' },
      usage: { input: 1000, cacheRead: 500, output: 300 }
    };
    observeMessageEnd({ state, hooks: {} } as any, event);
    expect(state.liveContextTokens).toBe(1800); // 1000 + 500 + 300
    expect(state.usedTokens).toBe(1000); // unchanged - only liveContextTokens updated
  });

  it('JJ2: liveContextTokens updates when usage changes', () => {
    const state = createGuardState(1000);
    let event = {
      assistantMessageEvent: { role: 'assistant' },
      usage: { input: 100, cacheRead: 50, output: 20 }
    };
    observeMessageEnd({ state, hooks: {} } as any, event);
    expect(state.liveContextTokens).toBe(170);

    event = {
      assistantMessageEvent: { role: 'assistant' },
      usage: { input: 200, cacheRead: 100, output: 50 }
    };
    observeMessageEnd({ state, hooks: {} } as any, event);
    expect(state.liveContextTokens).toBe(350);
    // usedTokens should remain 1000 (initial)
    expect(state.usedTokens).toBe(1000);
  });

  it('JJ2: usedTokens unchanged when message_end not available (backward compat)', () => {
    const state = createGuardState(1000);
    const event = {
      assistantMessageEvent: { role: 'user' }, // not assistant → returns early
      usage: undefined
    };
    observeMessageEnd({ state, hooks: {} } as any, event);
    expect(state.liveContextTokens).toBe(0);
    expect(state.usedTokens).toBe(1000); // unchanged
  });

  it('JJ2: usedTokens is initial + turnDelta (getTurnUsedTokens invariant)', () => {
    const state = createGuardState(500);
    // Simulate turn delta accumulation
    state.usedTokens += 200; // turnDelta
    expect(state.usedTokens).toBe(700);
    // observeMessageEnd should not break this
    const event = {
      assistantMessageEvent: { role: 'assistant' },
      usage: { input: 100, cacheRead: 50, output: 30 }
    };
    observeMessageEnd({ state, hooks: {} } as any, event);
    // liveContextTokens set, but usedTokens still 700 (initial 500 + turnDelta 200)
    expect(state.usedTokens).toBe(700);
    expect(state.liveContextTokens).toBe(180);
  });
});