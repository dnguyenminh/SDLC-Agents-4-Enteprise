/**
 * SA4E-445 Part 18 FIX-B (P3) — the turn-abort path must be REACHABLE in
 * production and keep the transcript clean:
 *   AC1: a turn aborted between parallel tool calls closes EVERY pending call
 *        (1 real + 1 synthetic TURN_ABORTED toolResult ⇒ 0 dangling);
 *   AC2: ONE synthetic message carries the abort reason (never empty, even
 *        when the reason is unknown);
 *   AC3: `handlePromptAbort` classifies the REAL trip reason (a
 *        TOKEN_HEADROOM trip is never mislabeled TOOL_BUDGET_REACHED);
 *   AC4: `FAILURE_LOOP_EXEMPT_TOOLS` keeps `read_code_block` non-exempt.
 */
import { describe, it, expect } from 'vitest';
import { createRepetitiveToolCallGuard, type RepetitiveToolCallGuard } from '../session-host/repetitive-tool-call-guard.js';
import type { SessionTurnHooks } from '../session-host/turn-guards.js';
import { FAILURE_LOOP_EXEMPT_TOOLS } from '../session-host/repetitive-tool-call-detector.js';
import { ToolEventTracker, type EventCollector, type ToolLiveEvent } from '../pi-event-mapper.js';
import { pumpSessionPrompt, type TurnPumpContext } from '../session-host/turn-pump-session.js';

function makeHooks(): { events: ToolLiveEvent[]; hooks: SessionTurnHooks } {
  const events: ToolLiveEvent[] = [];
  return { events, hooks: { onToolEvent: (e) => events.push(e) } };
}

function newCollector(): EventCollector {
  return { chunks: [], toolCalls: [], text: '', thinking: '' };
}

/** A session whose prompt emits the scripted SDK events, then aborts mid-turn. */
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

function toolEnds(events: ToolLiveEvent[]): ToolLiveEvent[] {
  return events.filter((e) => e.phase === 'end' && e.name !== 'turn_abort');
}

describe('SA4E-445 FIX-B — P3 abort closes dangling calls and reports the reason', () => {
  it('P3 AC1 (guard API): abortTurn closes the dangling call of a parallel pair', () => {
    const { events, hooks } = makeHooks();
    const guard = createRepetitiveToolCallGuard(undefined, hooks, {
      usableTokens: 13073, enforceTurnBudgets: true,
    });
    guard.observe({ type: 'tool_execution_start', toolName: 'read_code_block', toolCallId: 'call-1' });
    guard.observe({ type: 'tool_execution_start', toolName: 'read_code_block', toolCallId: 'call-2' });
    guard.observe({ type: 'tool_execution_end', toolName: 'read_code_block', toolCallId: 'call-1', result: 'real result' });

    guard.abortTurn?.();

    const closed = toolEnds(events).find((e) => e.id === 'call-2');
    expect(closed).toBeDefined();
    expect(closed?.isError).toBe(true);
    expect(closed?.result).toContain('TURN_ABORTED');
    // The abort notice is separate and emitted exactly once.
    expect(events.filter((e) => e.name === 'turn_abort')).toHaveLength(1);
  });

  it('P3 AC1 (guard API): abortTurn is idempotent — a second call re-closes nothing', () => {
    const { events, hooks } = makeHooks();
    const guard = createRepetitiveToolCallGuard(undefined, hooks, {
      usableTokens: 13073, enforceTurnBudgets: true,
    });
    guard.observe({ type: 'tool_execution_start', toolName: 'read_code_block', toolCallId: 'call-1' });
    guard.abortTurn?.();
    const closesAfterFirst = toolEnds(events).filter((e) => e.id === 'call-1').length;
    expect(closesAfterFirst).toBe(1);
    guard.abortTurn?.();
    expect(toolEnds(events).filter((e) => e.id === 'call-1')).toHaveLength(1); // no duplicate synthetic result
  });

  it('P3 AC1 (production path): turn abort between 2 parallel calls ⇒ 2 toolResults, 0 dangling', async () => {
    const { events, hooks } = makeHooks();
    const session = makeAbortSession([
      { type: 'tool_execution_start', toolName: 'read_code_block', toolCallId: 'call-1' },
      { type: 'tool_execution_start', toolName: 'read_code_block', toolCallId: 'call-2' },
      { type: 'tool_execution_end', toolName: 'read_code_block', toolCallId: 'call-1', result: 'real result' },
    ]);
    const ctx: TurnPumpContext = { session };
    await pumpSessionPrompt(ctx, 'work', newCollector(), new ToolEventTracker(), hooks);

    const starts = events.filter((e) => e.phase === 'start').map((e) => e.id).sort();
    const ends = toolEnds(events).map((e) => e.id).sort();
    // 2 toolCalls vs 2 toolResults (1 real + 1 synthetic) ⇒ 0 dangling.
    expect(starts).toEqual(['call-1', 'call-2']);
    expect(ends).toEqual(['call-1', 'call-2']);
    const synthetic = toolEnds(events).find((e) => e.id === 'call-2');
    expect(synthetic?.result).toContain('TURN_ABORTED');
  });

  it('P3 AC2: the abort notice carries the trip reason when the guard tripped', () => {
    const { events, hooks } = makeHooks();
    const guard = createRepetitiveToolCallGuard(undefined, hooks, {
      usableTokens: 100, enforceTurnBudgets: true,
    });
    guard.recordTokens?.(90); // 90% ≥ 70% ⇒ trips TOKEN_HEADROOM and sets tripMessage
    expect(guard.getTripMessage()).toContain('TOKEN_HEADROOM_REACHED');

    guard.abortTurn?.();

    const notices = events.filter((e) => e.name === 'turn_abort');
    expect(notices).toHaveLength(1);
    expect(notices[0]?.result).toContain('TOKEN_HEADROOM_REACHED');
    expect((notices[0]?.result ?? '').trim().length).toBeGreaterThan(0);
  });

  it('P3 AC2: an unknown reason still emits exactly ONE non-empty notice', () => {
    const { events, hooks } = makeHooks();
    const guard = createRepetitiveToolCallGuard(undefined, hooks, {
      usableTokens: 13073, enforceTurnBudgets: true,
    });
    expect(guard.getTripMessage()).toBeUndefined();

    guard.abortTurn?.();

    const notices = events.filter((e) => e.name === 'turn_abort');
    expect(notices).toHaveLength(1);
    expect(notices[0]?.result).toContain('unknown');
    expect((notices[0]?.result ?? '').trim().length).toBeGreaterThan(0);
  });

  it('P3 AC3 (production path): a TOKEN_HEADROOM trip is classified correctly, never TOOL_BUDGET_REACHED', async () => {
    const { events, hooks } = makeHooks();
    const session = makeAbortSession([
      { type: 'message_end', message: { role: 'assistant', usage: { input: 90, cacheRead: 5, output: 0 } } }, // 95% ≥ 70%
      { type: 'tool_execution_start', toolName: 'read_code_block', toolCallId: 't1' },
    ]);
    const guard = createRepetitiveToolCallGuard(session, hooks, {
      usableTokens: 100, enforceTurnBudgets: true,
    });
    const ctx: TurnPumpContext = { session, repetitiveGuard: guard };
    const collector = newCollector();
    await pumpSessionPrompt(ctx, 'work', collector, new ToolEventTracker(), hooks);

    expect(guard.isTripped()).toBe(true);
    expect(collector.tripped).toBe(true);
    expect(collector.tripReason).toBe('TOKEN_HEADROOM_REACHED');
    expect(collector.tripReason).not.toBe('TOOL_BUDGET_REACHED');
    expect(collector.stopReason).toBe('batch-budget-reached');
    // The abort notice carries the headroom reason for the model/coordinator.
    const notice = events.find((e) => e.name === 'turn_abort');
    expect(notice?.result).toContain('TOKEN_HEADROOM_REACHED');
  });

  it('P3 AC3 (production path): a TOOL_BUDGET trip stays classified TOOL_BUDGET_REACHED', async () => {
    const { hooks } = makeHooks();
    const session = makeAbortSession([
      { type: 'tool_execution_end', toolName: 'grep_search', toolCallId: 'c1', result: 'ok' }, // 1/1 call ⇒ trip on end
    ]);
    const guard: RepetitiveToolCallGuard = createRepetitiveToolCallGuard(session, hooks, {
      usableTokens: 13073, enforceTurnBudgets: true, maxToolCalls: 1,
    });
    const ctx: TurnPumpContext = { session, repetitiveGuard: guard };
    const collector = newCollector();
    await pumpSessionPrompt(ctx, 'work', collector, new ToolEventTracker(), hooks);

    expect(collector.tripped).toBe(true);
    expect(collector.tripReason).toBe('TOOL_BUDGET_REACHED');
    expect(collector.stopReason).toBe('batch-budget-reached');
  });

  it('P3 AC4 (regression): read_code_block is NOT exempt from the failure loop', () => {
    expect(FAILURE_LOOP_EXEMPT_TOOLS.has('read_code_block')).toBe(false);
    expect(FAILURE_LOOP_EXEMPT_TOOLS.has('read')).toBe(true);
  });
});
