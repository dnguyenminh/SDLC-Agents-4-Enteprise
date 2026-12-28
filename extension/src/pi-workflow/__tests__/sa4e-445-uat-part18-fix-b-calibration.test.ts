/**
 * SA4E-445 Part 18 FIX-B (JJ2 + M2/R5) — the live-context calibration must RUN
 * in the runtime, not stay dead code.
 *
 * JJ2: `observe()` dispatches `message_end` → `observeMessageEnd`, which reads
 * the SDK shape (`e.message.usage` — see `economizer/cost-ledger-extension.ts`)
 * and calibrates `liveContextTokens`.
 * M2/R5: the gauge (`getUsedTokens`, `getContextUsageRatio`) and the 70%
 * headroom brake measure the CALIBRATED live context, while `getTurnUsedTokens()`
 * keeps the pure per-turn delta. No `message_end` ⇒ the old accumulation
 * (fail-open for providers without usage).
 */
import { describe, it, expect } from 'vitest';
import { createRepetitiveToolCallGuard } from '../session-host/repetitive-tool-call-guard.js';
import type { SessionTurnHooks } from '../session-host/turn-guards.js';
import { observeMessageEnd } from '../session-host/repetitive-guard-events.js';
import { createGuardState } from '../session-host/repetitive-guard-state.js';
import { ToolEventTracker, type ToolLiveEvent } from '../pi-event-mapper.js';
import { pumpSessionPrompt, type TurnPumpContext } from '../session-host/turn-pump-session.js';
import type { EventCollector } from '../pi-event-mapper.js';

const USABLE = 13073; // the 16K leaf-worker budget from the JJ2 UAT evidence

function makeHooks(): { events: ToolLiveEvent[]; hooks: SessionTurnHooks } {
  const events: ToolLiveEvent[] = [];
  return { events, hooks: { onToolEvent: (e) => events.push(e) } };
}

function newCollector(): EventCollector {
  return { chunks: [], toolCalls: [], text: '', thinking: '' };
}

/** A session whose prompt emits the scripted events, then aborts like the SDK. */
function makeAbortSession(script: Array<Record<string, unknown>>): {
  subscribe: (l: (e: unknown) => void) => () => void;
  prompt: () => Promise<void>;
} {
  let listener: ((e: unknown) => void) | undefined;
  return {
    subscribe: (l: (e: unknown) => void) => { listener = l; return () => { listener = undefined; }; },
    prompt: async () => {
      for (const event of script) listener?.(event);
      const err = new Error('This operation was aborted');
      err.name = 'AbortError';
      throw err;
    },
  };
}

describe('SA4E-445 FIX-B — JJ2 live-context calibration (gauge + brake)', () => {
  it('JJ2 AC1: message_end(e.message.usage) calibrates getUsedTokens to 4972 and the ratio to 4972/13073', () => {
    const { hooks } = makeHooks();
    const guard = createRepetitiveToolCallGuard(undefined, hooks, {
      usableTokens: USABLE, enforceTurnBudgets: true, initialTokens: 1000,
    });
    // Turn delta accumulates from tool activity (40-char args + 80-char result).
    guard.observe({ type: 'tool_execution_start', toolName: 'read_code_block', toolCallId: 'a', args: 'x'.repeat(40) });
    guard.observe({ type: 'tool_execution_end', toolName: 'read_code_block', toolCallId: 'a', result: 'y'.repeat(80) });
    expect(guard.getTurnUsedTokens?.()).toBe(32); // parametric cEff=3.75: ceil(40/3.75)+ceil(80/3.75)
    // The provider reports the REAL context (JJ2 UAT L20: 2920 + 1804 + 248).
    guard.observe({ type: 'message_end', message: { role: 'assistant', usage: { input: 2920, cacheRead: 1804, output: 248 } } });
    expect(guard.getUsedTokens?.()).toBe(4972); // calibrated — NOT the drifted 1030
    expect(guard.getUsedTokens?.()).not.toBe(1030);
    expect(guard.getContextUsageRatio?.()).toBeCloseTo(4972 / USABLE, 6);
    // M2: the turn counter stays the pure delta (never mixed with the gauge).
    expect(guard.getTurnUsedTokens?.()).toBe(32);
  });

  it('JJ2 AC1: after calibration a tool call does NOT trip TOKEN_HEADROOM (live 4972 < 70% of 13073)', () => {
    const { hooks } = makeHooks();
    const guard = createRepetitiveToolCallGuard(undefined, hooks, {
      usableTokens: USABLE, enforceTurnBudgets: true,
    });
    guard.observe({
      type: 'message_end',
      message: { role: 'assistant', usage: { input: 2920, cacheRead: 1804, output: 248 } },
    });
    guard.observe({ type: 'tool_execution_start', toolName: 'read_code_block', toolCallId: 'x' });
    expect(guard.isTripped()).toBe(false);
    expect(guard.getTripMessage()).toBeUndefined();
  });

  it('JJ2: drift past the 70% line is harmless once the live context is calibrated (UAT L20 false positive)', () => {
    const { hooks } = makeHooks();
    const guard = createRepetitiveToolCallGuard(undefined, hooks, {
      usableTokens: USABLE, enforceTurnBudgets: true,
    });
    guard.observe({
      type: 'message_end',
      message: { role: 'assistant', usage: { input: 2920, cacheRead: 1804, output: 248 } },
    });
    // Inflate the cumulative counter past the 70% line (9151) — the old brake read usedTokens.
    guard.observe({ type: 'tool_execution_start', toolName: 'read_code_block', toolCallId: 'a', args: 'x'.repeat(8000) });
    guard.observe({ type: 'tool_execution_end', toolName: 'read_code_block', toolCallId: 'a', result: 'y'.repeat(36000) });
    guard.observe({ type: 'tool_execution_start', toolName: 'read_code_block', toolCallId: 'b' });
    expect(guard.getUsedTokens?.()).toBe(4972); // the brake still measures the live context
    expect(guard.isTripped()).toBe(false);
  });

  it('JJ2 AC2: live >= 70% of usableBudget ⇒ the next tool call still trips TOKEN_HEADROOM_REACHED', () => {
    const { events, hooks } = makeHooks();
    const guard = createRepetitiveToolCallGuard(undefined, hooks, {
      usableTokens: USABLE, enforceTurnBudgets: true,
    });
    guard.observe({
      type: 'message_end',
      message: { role: 'assistant', usage: { input: 9000, cacheRead: 500, output: 20 } }, // 9520 ≥ 9151
    });
    guard.observe({ type: 'tool_execution_start', toolName: 'read_code_block', toolCallId: 'y' });
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain('TOKEN_HEADROOM_REACHED');
    expect(guard.getContextUsageRatio?.()).toBeCloseTo(9520 / USABLE, 6);
    // The in-flight call is closed with the brake reason (no dangling).
    const closed = events.find((e) => e.phase === 'end' && e.id === 'y');
    expect(closed?.result).toContain('TOKEN_HEADROOM_REACHED');
  });

  it('JJ2 AC3: without message_end the old accumulation behavior is unchanged (fail-open)', () => {
    const { hooks } = makeHooks();
    const guard = createRepetitiveToolCallGuard(undefined, hooks, {
      usableTokens: 100, enforceTurnBudgets: true,
    });
    guard.observe({ type: 'tool_execution_start', toolName: 'read_code_block', toolCallId: 'a', args: 'x'.repeat(120) });
    guard.observe({ type: 'tool_execution_end', toolName: 'read_code_block', toolCallId: 'a', result: 'y'.repeat(200) });
    // 30 + 50 = 80 tokens of 100 ⇒ 80% ≥ 70% ⇒ the accumulated counter still trips.
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain('TOKEN_HEADROOM_REACHED');
  });

  it('JJ2: message_end without message (or with a non-assistant message) never throws and never calibrates', () => {
    const { hooks } = makeHooks();
    const guard = createRepetitiveToolCallGuard(undefined, hooks, {
      usableTokens: USABLE, enforceTurnBudgets: true,
    });
    expect(() => guard.observe({ type: 'message_end' })).not.toThrow();
    expect(() => guard.observe({ type: 'message_end', usage: { input: 10 } })).not.toThrow();
    expect(() => guard.observe({ type: 'message_end', message: { role: 'user', usage: { input: 5 } } })).not.toThrow();
    expect(() => guard.observe({ type: 'message_end', message: { role: 'assistant' } })).not.toThrow();
    expect(guard.getUsedTokens?.()).toBe(0);
  });

  it('JJ2: a degenerate zero usage never wipes a good calibration', () => {
    const { hooks } = makeHooks();
    const guard = createRepetitiveToolCallGuard(undefined, hooks, {
      usableTokens: USABLE, enforceTurnBudgets: true,
    });
    guard.observe({ type: 'message_end', message: { role: 'assistant', usage: { input: 100 } } });
    expect(guard.getUsedTokens?.()).toBe(100);
    guard.observe({ type: 'message_end', message: { role: 'assistant', usage: { input: 0, cacheRead: 0, output: 0 } } });
    expect(guard.getUsedTokens?.()).toBe(100); // kept — calibration only on liveTokens > 0
  });

  it('JJ2: observeMessageEnd reads e.message.usage (the runtime SDK shape) at state level', () => {
    const state = createGuardState(0);
    observeMessageEnd(
      { state } as unknown as Parameters<typeof observeMessageEnd>[0],
      { message: { role: 'assistant', usage: { input: 2920, cacheRead: 1804, output: 248 } } },
    );
    expect(state.liveContextTokens).toBe(4972);
    expect(state.usedTokens).toBe(0); // never overwritten (M2)
    expect(state.pendingTextChars).toBe(0);
  });

  it('JJ2 (runtime wiring): a pump turn whose live context reaches 70% calibrates and trips on the real path', async () => {
    const { events, hooks } = makeHooks();
    const session = makeAbortSession([
      { type: 'message_end', message: { role: 'assistant', usage: { input: 90, cacheRead: 5, output: 0 } } }, // 95/100
      { type: 'tool_execution_start', toolName: 'read_code_block', toolCallId: 't1' },
    ]);
    const guard = createRepetitiveToolCallGuard(session, hooks, {
      usableTokens: 100, enforceTurnBudgets: true,
    });
    const ctx: TurnPumpContext = { session, repetitiveGuard: guard };
    await pumpSessionPrompt(ctx, 'work', newCollector(), new ToolEventTracker(), hooks);
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain('TOKEN_HEADROOM_REACHED');
    expect(guard.getContextUsageRatio?.()).toBeCloseTo(0.95, 6);
    const closed = events.find((e) => e.phase === 'end' && e.id === 't1');
    expect(closed?.result).toContain('TOKEN_HEADROOM_REACHED');
  });
});
