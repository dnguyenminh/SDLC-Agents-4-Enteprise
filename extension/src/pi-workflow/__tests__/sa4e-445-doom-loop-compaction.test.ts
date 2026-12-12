/**
 * SA4E-445 FIX — the DOOM-LOOP / COMPACTION regression suite (UAT 2026-11-29).
 *
 * The live worker (tab `5b3ef1f3`, qa-agent → e2e/src) made 48 tool calls,
 * 38 of them `read_code_block`, produced ZERO findings and died with
 * `TOKEN_HEADROOM_REACHED` — while 14 tool calls stayed `status: 'running'`
 * forever and the compaction block never reached the transcript.
 *
 * Every test here is REVERT-PROOF: undoing the production fix fails it.
 *
 *  A1 — the token headroom is a HARD stop (never a checkpoint continuation).
 *  A2 — the context counter travels with the worker (no per-checkpoint reset).
 *  A3 — the brake closes the in-flight tool call (no dangling `running`).
 *  A4 — the repeated-read guard is PATH + LINE-RANGE aware.
 *  B  — the compaction block is visible, per-trip and line-range aware.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRepetitiveToolCallGuard } from '../session-host/repetitive-tool-call-guard.js';
import { shouldContinueWork } from '../peer/worker-work-loop.js';
import { runWorkerWorkLoop } from '../peer/worker-work-loop.js';
import { maybeCompactForHeadroom, buildWorkerCompactionBlock, noteHeadroomTrip } from '../peer/worker-context-compaction.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { PeerSessionTurnExecutor } from '../peer/types.js';

const FILE = 'e2e/src/config-hygiene.test.ts';
const TOTAL_LINES = 186;
let WS = '';

/** A hermetic workspace with ONE 186-line file (the live worker's file). */
beforeAll(() => {
  WS = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-doom-'));
  const dir = path.join(WS, 'e2e', 'src');
  fs.mkdirSync(dir, { recursive: true });
  const body = Array.from({ length: TOTAL_LINES }, (_, i) => `line ${i + 1}`).join('\n');
  fs.writeFileSync(path.join(dir, 'config-hygiene.test.ts'), body, 'utf8');
});

afterAll(() => {
  try { fs.rmSync(WS, { recursive: true, force: true }); } catch { /* best-effort */ }
});

/** Drive ONE read call through the guard (start + end). */
function readCall(guard: ReturnType<typeof createRepetitiveToolCallGuard>, id: string, start: number, end: number): void {
  const args = { file_path: FILE, start_line: start, end_line: end };
  guard.observe({ type: 'tool_execution_start', toolCallId: id, toolName: 'read_code_block', args });
  guard.observe({ type: 'tool_execution_end', toolCallId: id, toolName: 'read_code_block', isError: false, result: 'file body', args });
}

/** A worker guard that RECORDS evidence (the ledger is the coverage source). */
function workerGuard(sessionId: string, extra?: Record<string, unknown>) {
  const events: ToolLiveEvent[] = [];
  const guard = createRepetitiveToolCallGuard({ abort: vi.fn(async () => {}) }, {
    onToolEvent: (e: ToolLiveEvent) => events.push(e),
  }, { sessionId, workspaceRoot: WS, recordEvidence: true, ...extra });
  return { guard, events };
}

describe('A4 — the repeated-read guard is PATH + LINE-RANGE aware', () => {
  it('trips when the worker asks for lines it already has and names the MISSING ranges', () => {
    const { guard } = workerGuard('sess-coverage');
    readCall(guard, 'c1', 1, 100);
    expect(guard.isTripped()).toBe(false);
    readCall(guard, 'c2', 1, 63);
    // SA4E-445 Vòng 6 (Trụ cột 2): a covered read is only a LOOP from the
    // 3rd repetition on that file (the live workers died at Turn 2 when the
    // guard aborted on the FIRST one).
    expect(guard.isTripped()).toBe(false);
    readCall(guard, 'c3', 1, 64);
    expect(guard.isTripped()).toBe(false);
    readCall(guard, 'c4', 1, 65);
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain('REPEATED_READ');
    expect(guard.getTripMessage()).toContain(`${FILE}:101-186`);
  });

  it('trips when the SAME range is read three times', () => {
    const { guard } = workerGuard('sess-identical');
    readCall(guard, 'c1', 1, 63);
    readCall(guard, 'c2', 1, 63);
    expect(guard.isTripped()).toBe(false);
    readCall(guard, 'c3', 1, 63);
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain('REPEATED_READ');
  });

  it('does NOT trip when the read covers NEW lines', () => {
    const { guard } = workerGuard('sess-newlines');
    readCall(guard, 'c1', 1, 100);
    readCall(guard, 'c2', 101, 186);
    expect(guard.isTripped()).toBe(false);
  });
});

describe('A3 — the brake closes the in-flight tool call', () => {
  it('leaves NO running tool entry when the headroom trips', () => {
    const { guard, events } = workerGuard('sess-brake', {
      enforceTurnBudgets: true, usableTokens: 1000, initialTokens: 900, tokenHeadroomRatio: 0.7,
    });
    guard.observe({ type: 'tool_execution_start', toolCallId: 'call-9', toolName: 'read_code_block', args: { file_path: FILE } });
    expect(guard.isTripped()).toBe(true);
    const started = events.filter((e) => e.phase === 'start').map((e) => e.id);
    const ended = events.filter((e) => e.phase === 'end').map((e) => e.id);
    expect(started.filter((id) => !ended.includes(id))).toEqual([]);
    expect(ended).toContain('call-9');
  });
});

describe('A1 — the token headroom is a HARD stop', () => {
  it('never continues a worker that hit TOKEN_HEADROOM_REACHED', () => {
    const headroom = { text: 'x', stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED' };
    expect(shouldContinueWork(headroom, 99)).toBe(false);
  });

  it('still continues a TOOL_BUDGET checkpoint (the re-armable one)', () => {
    const budget = { text: 'x', stopReason: 'batch-budget-reached', tripReason: 'TOOL_BUDGET_REACHED' };
    expect(shouldContinueWork(budget, 99)).toBe(true);
  });
});

describe('A2 — the context counter travels with the worker', () => {
  it('hands the carried counter to the continuation turn', async () => {
    const opts: Array<{ priorUsedTokens?: number }> = [];
    const host = {
      promptTurn: vi.fn(async (_t: string, o?: { priorUsedTokens?: number }) => {
        opts.push(o ?? {});
        return { text: 'report', toolCalls: [{ id: 1 }], usedTokens: 5000 };
      }),
    } as unknown as PeerSessionTurnExecutor;
    await runWorkerWorkLoop(host, { text: 'first', toolCalls: [{ id: 0 }], usedTokens: 4000 },
      { turnOrigin: 'peer' });
    expect(opts.length).toBeGreaterThan(1);
    expect(opts[1].priorUsedTokens).toBe(5000);
  });
});

describe('B — the compaction block is visible, per-trip and line-range aware', () => {
  it('emits start + end with the SAME id (an end-only event is dropped)', async () => {
    const events: ToolLiveEvent[] = [];
    const state = { result: { text: 'p', stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED' }, totalTools: 3 } as never;
    const ctx = { sessionId: 'sess-compact', workspaceRoot: WS, task: 'review', role: 'qa-agent' };
    await maybeCompactForHeadroom(state, 'CONTINUE', ctx, (e) => events.push(e));
    expect(events).toHaveLength(2);
    expect(events[0].phase).toBe('start');
    expect(events[1].phase).toBe('end');
    expect(events[0].id).toBe(events[1].id);
  });

  it('publishes ONE block per TRIP (no one-shot latch, no duplicate)', async () => {
    const events: ToolLiveEvent[] = [];
    const state = { result: { text: 'p', stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED' }, totalTools: 3 } as never;
    const ctx = { sessionId: 'sess-compact2', workspaceRoot: WS, task: 'review', role: 'qa-agent' };
    // SA4E-445 FIX (UAT 2026-11-30): the block is bound to the TRIP, not to
    // the prompt build — the same trip NEVER publishes twice (the old
    // "publish on every call" rule duplicated the block), but the NEXT trip
    // gets its own block (the old one-shot latch left trips 2..4 without one).
    await maybeCompactForHeadroom(state, 'CONTINUE', ctx, (e) => events.push(e));
    const again = await maybeCompactForHeadroom(state, 'CONTINUE', ctx, (e) => events.push(e));
    expect(again).toContain('Compaction·');
    expect(events).toHaveLength(2);
    noteHeadroomTrip(state, { stopReason: 'batch-budget-reached', tripReason: 'TOKEN_HEADROOM_REACHED' });
    await maybeCompactForHeadroom(state, 'CONTINUE', ctx, (e) => events.push(e));
    expect(events).toHaveLength(4);
    expect(events[2].id).not.toBe(events[0].id);
  });

  it('the digest names the line ranges the worker already holds', () => {
    const { guard } = workerGuard('sess-digest');
    readCall(guard, 'c1', 1, 100);
    const block = buildWorkerCompactionBlock({
      task: 'review e2e/src', role: 'qa-agent', sessionId: 'sess-digest', workspaceRoot: WS,
      resultText: 'Bug at e2e/src/a.test.ts:10', toolCalls: 5, thinking: 'd'.repeat(300),
    });
    expect(block).toContain('read 1-100');
    expect(block).toContain('missing: 101-186');
  });
});
