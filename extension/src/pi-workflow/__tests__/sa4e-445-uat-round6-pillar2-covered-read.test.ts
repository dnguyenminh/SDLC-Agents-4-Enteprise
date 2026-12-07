/**
 * SA4E-445 VÒNG 6 — TRỤ CỘT 2 — the covered (subset) read must NOT kill the worker.
 *
 * THE LIVE BUG (the workers died at Turn 2, before they could analyse the file):
 * `repetitive-guard-reads.ts` aborted the WHOLE session the FIRST time a read
 * was FULLY COVERED by the lines the worker already held. The live replay:
 * Turn 1 read 1-88 of an 88-line file, Turn 2 asked for 88-160 (the tool
 * clamps it to 88-88) → the guard saw "covered" → HARD-ABORT (count = 1).
 *
 * THE FIX (Vòng 6, Trụ cột 2): the covered read is counted PER FILE and the
 * guard only trips from the `MAX_COVERED_READS`-th repetition on that file.
 * The IDENTICAL read (3×) and the READ past EOF (3×) are UNCHANGED.
 *
 * Every test drives the REAL guard (`createRepetitiveToolCallGuard` + the
 * real evidence ledger of a real workspace file) — never a mock.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRepetitiveToolCallGuard } from '../session-host/repetitive-tool-call-guard.js';
import { MAX_COVERED_READS, MAX_IDENTICAL_READS } from '../session-host/repetitive-guard-reads.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';

const FILE = 'extension/src/analyzer-declare.ts';
const OTHER_FILE = 'extension/src/other-file.ts';
const LINES = 88;
let WS = '';

/** A hermetic workspace with TWO 88-line files (the live worker's file). */
beforeAll(() => {
  WS = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-pillar2-'));
  const body = Array.from({ length: LINES }, (_, i) => `line ${i + 1}`).join('\n');
  for (const rel of [FILE, OTHER_FILE]) {
    const abs = path.join(WS, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body, 'utf8');
  }
});

afterAll(() => {
  try { fs.rmSync(WS, { recursive: true, force: true }); } catch { /* best-effort */ }
});

/** A worker guard that RECORDS evidence (the ledger is the coverage source). */
function workerGuard(sessionId: string) {
  const events: ToolLiveEvent[] = [];
  const guard = createRepetitiveToolCallGuard({ abort: vi.fn(async () => {}) }, {
    onToolEvent: (e: ToolLiveEvent) => events.push(e),
  }, { sessionId, workspaceRoot: WS, recordEvidence: true });
  return { guard, events };
}

/** Drive ONE read call through the guard (start + end). */
function readCall(
  guard: ReturnType<typeof createRepetitiveToolCallGuard>,
  id: string, start: number, end: number, file = FILE,
): void {
  const args = { file_path: file, start_line: start, end_line: end };
  guard.observe({ type: 'tool_execution_start', toolCallId: id, toolName: 'read_code_block', args });
  guard.observe({ type: 'tool_execution_end', toolCallId: id, toolName: 'read_code_block', isError: false, result: 'file body', args });
}

describe('SA4E-445 Vòng 6 — Trụ cột 2 — the covered read does NOT kill the worker', () => {
  it('(a) the REPLAY: 1-88 then 88-160 (clamped to 88-88) does NOT trip', () => {
    const { guard } = workerGuard('pillar2-replay');
    readCall(guard, 'c1', 1, 88);
    expect(guard.isTripped()).toBe(false);
    readCall(guard, 'c2', 88, 160);
    expect(guard.isTripped()).toBe(false);
    expect(guard.getTripMessage()).toBeUndefined();
  });

  it('(b) 3 covered/subset reads on the SAME file are blocked (the loop is caught)', () => {
    const { guard } = workerGuard('pillar2-covered-3');
    readCall(guard, 'c1', 1, 88);
    readCall(guard, 'c2', 10, 20);
    readCall(guard, 'c3', 30, 40);
    expect(guard.isTripped()).toBe(false);
    readCall(guard, 'c4', 50, 60);
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain('REPEATED_READ');
    expect(guard.getTripMessage()).toContain('read 3×');
  });

  it('(c) the IDENTICAL read is still blocked on the 3rd repetition', () => {
    const { guard } = workerGuard('pillar2-identical');
    readCall(guard, 'c1', 1, 10);
    readCall(guard, 'c2', 1, 10);
    expect(guard.isTripped()).toBe(false);
    readCall(guard, 'c3', 1, 10);
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain('REPEATED_READ');
  });

  it('(d) the READ past EOF is still blocked on the 3rd repetition', () => {
    const { guard } = workerGuard('pillar2-thrash');
    readCall(guard, 'c1', 200, 260);
    readCall(guard, 'c2', 200, 260);
    expect(guard.isTripped()).toBe(false);
    readCall(guard, 'c3', 200, 260);
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain('READ_THRASH');
  });

  it('(e) the BOUNDARY: 2 covered reads pass, the 3rd one is blocked', () => {
    const { guard } = workerGuard('pillar2-boundary');
    readCall(guard, 'c1', 1, 88);
    readCall(guard, 'c2', 10, 20);
    readCall(guard, 'c3', 30, 40);
    expect(guard.isTripped()).toBe(false);
    readCall(guard, 'c4', 50, 60);
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain('REPEATED_READ');
  });

  it('(f) the covered counter is PER FILE (2 reads on A + 2 on B never trip)', () => {
    const { guard } = workerGuard('pillar2-per-file');
    readCall(guard, 'c1', 1, 88);
    readCall(guard, 'c2', 10, 20);
    readCall(guard, 'c3', 30, 40);
    readCall(guard, 'c4', 1, 88, OTHER_FILE);
    readCall(guard, 'c5', 10, 20, OTHER_FILE);
    readCall(guard, 'c6', 30, 40, OTHER_FILE);
    expect(guard.isTripped()).toBe(false);
  });

  it('(g) MAX_COVERED_READS is synced with MAX_IDENTICAL_READS (both = 3)', () => {
    expect(MAX_COVERED_READS).toBe(MAX_IDENTICAL_READS);
    expect(MAX_COVERED_READS).toBe(3);
  });
});
