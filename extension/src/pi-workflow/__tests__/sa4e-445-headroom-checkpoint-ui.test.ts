/**
 * SA4E-445 FIX (UAT 2026-11-30) — the 70% CONTEXT CHECKPOINT is not an error.
 *
 * THE LIVE DEFECT (worker tab): the token-headroom brake published itself
 * through the doom-loop notification path — a synthetic `circuit-breaker`
 * tool block with `isError: true` and the model-directed imperative
 * "STOP exploring and synthesize your final findings now — do NOT call any
 * more tools". The webview painted that RED (✗ circuit-breaker) and the user
 * read a normal compaction as a crash ("báo lỗi làm user bị confuse").
 *
 * THE CONTRACT asserted here:
 *   1. a budget trip publishes a NEUTRAL `context-checkpoint` block
 *      (`isError: false` ⇒ the webview renders ✓, never ✗);
 *   2. the MODEL-facing trip message is untouched (the synthesis turn keeps
 *      its directive);
 *   3. a doom loop KEEPS the red `circuit-breaker` block;
 *   4. a synthetic guard event is never counted as a tool call;
 *   5. a checkpoint never asks the coordinator for help (only a real failure
 *      does — the checkpoint is handled locally: compact + summarise).
 */
import { describe, it, expect, vi } from 'vitest';
import { createRepetitiveToolCallGuard } from '../session-host/repetitive-tool-call-guard.js';
import { forwardToolLiveEvent } from '../pi-workflow-adapter/tool-live-events.js';
import { recordSpawnAction, registerSpawnActivity, resetSpawnActivities } from '../peer/spawn-activity-registry.js';
import { requestCoordinatorHelp } from '../peer/dispatch.js';
import { isSyntheticGuardEvent } from '../turn-trip.js';
import { makeHarness, metaFor, TAB_A, TAB_B } from '../../__tests__/peer/helpers.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';

/** A guard session + hooks that record every published tool event. */
function makeGuard(usableTokens = 10000) {
  const events: ToolLiveEvent[] = [];
  const session = { abort: vi.fn(async () => {}) };
  const hooks = { onToken: vi.fn(), onToolEvent: (e: ToolLiveEvent) => events.push(e), onThinking: vi.fn() };
  const guard = createRepetitiveToolCallGuard(session, hooks, {
    enforceTurnBudgets: true, usableTokens, maxToolCalls: 50,
  });
  return { guard, events, session };
}

/** One tool call whose result is big enough to cross the 70% headroom. */
function bigToolCall(guard: ReturnType<typeof createRepetitiveToolCallGuard>): void {
  guard.observe({ type: 'tool_execution_start', toolCallId: 'c-1', toolName: 'read', args: { path: 'big.ts' } });
  guard.observe({ type: 'tool_execution_end', toolCallId: 'c-1', toolName: 'read', result: 'x'.repeat(30000) });
}

describe('SA4E-445 — the headroom checkpoint is a NEUTRAL event', () => {
  it('publishes `context-checkpoint` (NOT a red `circuit-breaker`) on the headroom trip', () => {
    const { guard, events } = makeGuard();
    bigToolCall(guard);

    expect(guard.isTripped()).toBe(true);
    const names = events.map((e) => e.name);
    expect(names).toContain('context-checkpoint');
    expect(names).not.toContain('circuit-breaker');
  });

  it('the checkpoint block is NOT an error (the webview renders ✓, never ✗)', () => {
    const { guard, events } = makeGuard();
    bigToolCall(guard);

    const end = events.find((e) => e.name === 'context-checkpoint' && e.phase === 'end');
    expect(end?.isError).toBe(false);
    // The webview contract: isError ⇒ status.
    const forwarded: Array<Record<string, unknown>> = [];
    forwardToolLiveEvent((m) => forwarded.push(m as never), end!);
    expect(forwarded[0]?.status).toBe('completed');
  });

  it('the body explains the checkpoint instead of alarming the user', () => {
    const { guard, events } = makeGuard();
    bigToolCall(guard);

    const end = events.find((e) => e.name === 'context-checkpoint' && e.phase === 'end');
    expect(end?.result).toContain('checkpoint');
    expect(end?.result).toContain('not an error');
    expect(end?.result).not.toContain('STOP exploring');
  });

  it('keeps the MODEL-facing trip message (the synthesis directive)', () => {
    const { guard } = makeGuard();
    bigToolCall(guard);

    expect(guard.getTripMessage()).toContain('TOKEN_HEADROOM_REACHED');
    expect(guard.getTripMessage()).toContain('STOP exploring');
  });

  it('the tool-budget trip publishes the same neutral checkpoint', () => {
    const { guard, events } = makeGuard();
    for (let i = 1; i <= 50; i++) {
      guard.observe({ type: 'tool_execution_start', toolCallId: `t-${i}`, toolName: 'read' });
      guard.observe({ type: 'tool_execution_end', toolCallId: `t-${i}`, toolName: 'read', result: 'ok' });
    }

    expect(guard.isTripped()).toBe(true);
    expect(events.some((e) => e.name === 'context-checkpoint' && e.phase === 'end')).toBe(true);
    expect(events.some((e) => e.name === 'circuit-breaker')).toBe(false);
  });
});

describe('SA4E-445 — a doom loop KEEPS the red circuit-breaker', () => {
  it('publishes `circuit-breaker` with isError: true', () => {
    const events: ToolLiveEvent[] = [];
    const session = { abort: vi.fn(async () => {}) };
    const guard = createRepetitiveToolCallGuard(session, { onToolEvent: (e: ToolLiveEvent) => events.push(e) });
    for (let i = 1; i <= 3; i++) {
      guard.observe({ type: 'tool_execution_start', toolCallId: `f-${i}`, toolName: 'read', args: { path: 'index.js' } });
      guard.observe({ type: 'tool_execution_end', toolCallId: `f-${i}`, toolName: 'read', isError: true });
    }

    expect(guard.isTripped()).toBe(true);
    const end = events.find((e) => e.name === 'circuit-breaker' && e.phase === 'end');
    expect(end?.isError).toBe(true);
    expect(events.some((e) => e.name === 'context-checkpoint')).toBe(false);
  });
});

describe('SA4E-445 — a synthetic guard event is never a tool call', () => {
  it('isSyntheticGuardEvent knows both synthetic names', () => {
    expect(isSyntheticGuardEvent('circuit-breaker')).toBe(true);
    expect(isSyntheticGuardEvent('context-checkpoint')).toBe(true);
    expect(isSyntheticGuardEvent('read_code_block')).toBe(false);
  });

  it('the parent activity registry does NOT count the synthetic events', () => {
    resetSpawnActivities();
    registerSpawnActivity({
      spawnToolCallId: 'spawn-1', parentTabId: TAB_A,
      agents: [{ tabId: TAB_B, role: 'qa-agent' }],
    });

    expect(recordSpawnAction(TAB_B, 'context-checkpoint')).toBeUndefined();
    expect(recordSpawnAction(TAB_B, 'circuit-breaker')).toBeUndefined();
    // A REAL tool call is still counted.
    expect(recordSpawnAction(TAB_B, 'read_code_block')?.total).toBe(1);
  });
});

describe('SA4E-445 — a checkpoint never asks the coordinator for help', () => {
  it('sends NO plea for a context checkpoint (it is handled locally)', () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B, { parentTabId: TAB_A }));
    const progress: unknown[] = [];
    h.bus.on('peer:progress', (e) => progress.push(e));

    requestCoordinatorHelp(h.bus, h.registry.getEntry(TAB_B)!, {
      phase: 'end', id: 'context-checkpoint-1', name: 'context-checkpoint', isError: false,
      result: 'Context checkpoint: …',
    });

    expect(progress).toHaveLength(0);
  });

  it('still sends the plea for a REAL circuit-breaker failure', () => {
    const h = makeHarness();
    h.registry.register(TAB_A, metaFor(TAB_A));
    h.registry.register(TAB_B, metaFor(TAB_B, { parentTabId: TAB_A }));
    const progress: Array<{ message: string }> = [];
    h.bus.on('peer:progress', (e) => progress.push(e as never));

    requestCoordinatorHelp(h.bus, h.registry.getEntry(TAB_B)!, {
      phase: 'end', id: 'circuit-breaker-1', name: 'circuit-breaker', isError: true,
      args: { toolName: 'read' }, result: 'Turn aborted by Circuit Breaker …',
    });

    expect(progress).toHaveLength(1);
    expect(progress[0]!.message).toContain('[WORKER_LOOP]');
  });
});
