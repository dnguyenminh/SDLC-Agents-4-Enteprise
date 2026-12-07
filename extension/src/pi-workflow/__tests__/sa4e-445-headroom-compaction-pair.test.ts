/**
 * SA4E-445 FIX (UAT 2026-11-30) — the CHECKPOINT / COMPACTION PAIR.
 *
 * THE LIVE DEFECT (tab `e42bc83f-9160`, "verify backend src"): the neutral
 * `✓ context-checkpoint` block is published by the guard at TRIP time, but the
 * `context-compaction` block was published by the worker work loop at the
 * NEXT PROMPT BUILD (`maybeCompactForHeadroom`). When the 70% brake tripped
 * in the LAST turn (the synthesis turn) there was no next prompt to build —
 * so the user saw a checkpoint with NOTHING after it.
 *
 * THE CONTRACT asserted here (every test is REVERT-PROOF):
 *   1. a headroom trip ALWAYS yields a `context-compaction` block — also when
 *      the trip happens in the FINAL turn;
 *   2. EXACTLY ONE block per trip (no duplicate, no one-shot latch);
 *   3. the checkpoint and the compaction are a PAIR (checkpoint first);
 *   4. the checkpoint carries the CANONICAL reason (`TOKEN_HEADROOM_REACHED`),
 *      never the whole model-facing directive;
 *   5. the trip metadata survives an EMPTY turn (a brake often produces no
 *      output at all — dropping it hid the trip from the publisher).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRepetitiveToolCallGuard } from '../session-host/repetitive-tool-call-guard.js';
import { runWorkerWorkLoop } from '../peer/worker-work-loop.js';
import { applyTurn, initialState } from '../peer/worker-work-loop-state.js';
import { noteHeadroomTrip, publishTripCompaction } from '../peer/worker-context-compaction.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { PeerSessionTurnExecutor } from '../peer/types.js';

let WS = '';

/** A hermetic workspace with ONE file (the compaction reads the evidence ledger). */
beforeAll(() => {
  WS = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-pair-'));
  fs.mkdirSync(path.join(WS, 'backend', 'src'), { recursive: true });
  fs.writeFileSync(path.join(WS, 'backend', 'src', 'a.ts'), 'line 1\nline 2\n', 'utf8');
});

afterAll(() => {
  try { fs.rmSync(WS, { recursive: true, force: true }); } catch { /* best-effort */ }
});

/** The headroom trip a turn reports back to the work loop. */
const HEADROOM_TRIP = {
  stopReason: 'batch-budget-reached',
  tripReason: 'TOKEN_HEADROOM_REACHED',
  usedTokens: 900,
};

/** The guard of a worker that is already at 90% of its usable context. */
function headroomGuard(events: ToolLiveEvent[]) {
  const session = { abort: vi.fn(async () => {}) };
  const hooks = { onToken: vi.fn(), onThinking: vi.fn(), onToolEvent: (e: ToolLiveEvent) => events.push(e) };
  const guard = createRepetitiveToolCallGuard(session, hooks, {
    enforceTurnBudgets: true, usableTokens: 1000, initialTokens: 900, tokenHeadroomRatio: 0.7,
  });
  return { guard, session };
}

/** One tool call that crosses the 70% brake (the guard trips on the start). */
function tripTheBrake(guard: ReturnType<typeof createRepetitiveToolCallGuard>): void {
  guard.observe({ type: 'tool_execution_start', toolCallId: 'c-1', toolName: 'read_code_block', args: { file_path: 'backend/src/a.ts' } });
}

/** The worker whose FINAL (synthesis) turn trips the 70% brake. */
function trippingWorker(events: ToolLiveEvent[]): PeerSessionTurnExecutor {
  const { guard } = headroomGuard(events);
  const host = {
    promptTurn: vi.fn(async () => {
      tripTheBrake(guard);
      return { text: 'final report', toolCalls: [{ id: 'c-1' }], ...HEADROOM_TRIP };
    }),
  } as unknown as PeerSessionTurnExecutor;
  return host;
}

/** Run the worker whose synthesis turn trips the brake (the live tab). */
async function runTrippingWorker(events: ToolLiveEvent[], sessionId: string): Promise<void> {
  await runWorkerWorkLoop(
    trippingWorker(events),
    { text: 'first', toolCalls: [], stopReason: 'length' },
    { turnOrigin: 'peer' },
    (e) => events.push(e),
    undefined,
    { sessionId, workspaceRoot: WS, task: 'review backend/src', role: 'qa-agent' },
  );
}

describe('SA4E-445 — a headroom trip in the FINAL turn still gets its compaction block', () => {
  it('publishes the `context-compaction` block right after the checkpoint', async () => {
    const events: ToolLiveEvent[] = [];
    await runTrippingWorker(events, 'sess-pair');

    const names = events.map((e) => e.name);
    expect(names).toContain('context-checkpoint');
    expect(names).toContain('context-compaction');
    // The PAIR: the checkpoint comes FIRST, the compaction block follows it.
    const checkpoint = events.findIndex((e) => e.name === 'context-checkpoint' && e.phase === 'end');
    const compaction = events.findIndex((e) => e.name === 'context-compaction' && e.phase === 'start');
    expect(compaction).toBeGreaterThan(checkpoint);
  });

  it('the compaction block is VISIBLE (start + end with the SAME id)', async () => {
    const events: ToolLiveEvent[] = [];
    await runTrippingWorker(events, 'sess-pair2');

    const block = events.filter((e) => e.name === 'context-compaction');
    expect(block).toHaveLength(2);
    expect(block[0].phase).toBe('start');
    expect(block[1].phase).toBe('end');
    expect(block[0].id).toBe(block[1].id);
    expect(block[1].result).toContain('Compaction·');
  });

  it('publishes EXACTLY ONE block for the trip (no duplicate)', async () => {
    const events: ToolLiveEvent[] = [];
    await runTrippingWorker(events, 'sess-pair3');

    expect(events.filter((e) => e.name === 'context-compaction' && e.phase === 'start')).toHaveLength(1);
  });
});

describe('SA4E-445 — the checkpoint carries the CANONICAL reason', () => {
  it('the user-facing block shows `TOKEN_HEADROOM_REACHED`, not the directive', () => {
    const events: ToolLiveEvent[] = [];
    const { guard } = headroomGuard(events);
    tripTheBrake(guard);

    const start = events.find((e) => e.name === 'context-checkpoint' && e.phase === 'start');
    expect(start?.args?.reason).toBe('TOKEN_HEADROOM_REACHED');
    // The MODEL-facing message keeps its directive (the synthesis turn needs it).
    expect(guard.getTripMessage()).toContain('TOKEN_HEADROOM_REACHED');
    expect(guard.getTripMessage()).toContain('STOP exploring');
  });
});

describe('SA4E-445 — the trip metadata survives an EMPTY turn', () => {
  it('an empty tripped turn still stops the worker and counts the trip', () => {
    const state = initialState({ text: 'partial' });
    const alive = applyTurn(state, { text: '', toolCalls: [], ...HEADROOM_TRIP });

    expect(alive).toBe(false);
    expect(state.result.stopReason).toBe('batch-budget-reached');
    expect(state.result.tripReason).toBe('TOKEN_HEADROOM_REACHED');
    expect(state.headroomTrips).toBe(1);
  });

  it('the FIRST turn may already be a headroom trip', () => {
    const state = initialState({ text: '', ...HEADROOM_TRIP });
    expect(state.headroomTrips).toBe(1);
  });
});

describe('SA4E-445 — one block per trip (never a duplicate, never a one-shot)', () => {
  it('the same trip never publishes twice', async () => {
    const events: ToolLiveEvent[] = [];
    const state = initialState({ text: 'partial', ...HEADROOM_TRIP });
    const ctx = { sessionId: 'sess-one', workspaceRoot: WS, task: 'review', role: 'qa-agent' };

    await publishTripCompaction(state, ctx, (e) => events.push(e), true);
    await publishTripCompaction(state, ctx, (e) => events.push(e), true);
    expect(events).toHaveLength(2);
  });

  it('the NEXT trip gets its own block', async () => {
    const events: ToolLiveEvent[] = [];
    const state = initialState({ text: 'partial', ...HEADROOM_TRIP });
    const ctx = { sessionId: 'sess-two', workspaceRoot: WS, task: 'review', role: 'qa-agent' };

    await publishTripCompaction(state, ctx, (e) => events.push(e), true);
    noteHeadroomTrip(state, HEADROOM_TRIP);
    await publishTripCompaction(state, ctx, (e) => events.push(e), true);
    expect(events).toHaveLength(4);
    expect(events[2].id).not.toBe(events[0].id);
  });
});
