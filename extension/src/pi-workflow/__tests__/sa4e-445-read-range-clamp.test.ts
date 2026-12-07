/**
 * SA4E-445 FIX — the READ RANGE CLAMP (UAT 2026-11-30 regression).
 *
 * THE LIVE BUG: a worker asked `read_code_block(users.ts, 1, 70)` on a file
 * with 25 lines and the circuit breaker killed it IMMEDIATELY:
 *
 *   READ_THRASH: You requested more lines from this file than it contains —
 *   you are re-reading it. … users.ts — read nothing (25 lines; missing: 1-25).
 *
 * ROOT CAUSE: `read_code_block` CLAMPS the request to the file length
 * SILENTLY (`read-code-block-tool.ts` → `to = min(endLine, lines.length)`), so
 * the worker RECEIVED lines 1-25. The detector compared the REQUESTED range
 * (1-70) with the file size (25) and called it a thrash — on the very FIRST
 * read of the file, before the worker held a single line.
 *
 * The fix has two halves (both are asserted here):
 *   1. the guard compares the EFFECTIVE range (the lines really held);
 *   2. the evidence ledger stores the EFFECTIVE range, so the coverage map
 *      never claims lines that do not exist.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRepetitiveToolCallGuard } from '../session-host/repetitive-tool-call-guard.js';
import { loadLedger } from '../peer/evidence-ledger.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';

const SHORT_FILE = 'admin/db/users.ts';
const SHORT_LINES = 25;
const LONG_FILE = 'admin/db/long.ts';
const LONG_LINES = 186;
let WS = '';

/** A hermetic workspace: one 25-line file + one 186-line file. */
beforeAll(() => {
  WS = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-clamp-'));
  for (const [rel, count] of [[SHORT_FILE, SHORT_LINES], [LONG_FILE, LONG_LINES]] as const) {
    const abs = path.join(WS, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const body = Array.from({ length: count }, (_, i) => `line ${i + 1}`).join('\n');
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
function readCall(guard: ReturnType<typeof createRepetitiveToolCallGuard>, id: string, file: string, start: number, end: number): void {
  const args = { file_path: file, start_line: start, end_line: end };
  guard.observe({ type: 'tool_execution_start', toolCallId: id, toolName: 'read_code_block', args });
  guard.observe({ type: 'tool_execution_end', toolCallId: id, toolName: 'read_code_block', isError: false, result: 'file body', args });
}

describe('SA4E-445 — a first read past EOF is NOT a thrash', () => {
  it('does NOT trip when the FIRST read asks for more lines than the file has', () => {
    const { guard } = workerGuard('clamp-first');
    readCall(guard, 'c1', SHORT_FILE, 1, 70);
    expect(guard.isTripped()).toBe(false);
    expect(guard.getTripMessage()).toBeUndefined();
  });

  it('the ledger stores the EFFECTIVE range (1-25), not the requested one (1-70)', () => {
    const { guard } = workerGuard('clamp-ledger');
    readCall(guard, 'c1', SHORT_FILE, 1, 70);
    const entry = loadLedger('clamp-ledger', WS).entries[0];
    expect(entry?.lineStart).toBe(1);
    expect(entry?.lineEnd).toBe(SHORT_LINES);
  });

  it('does NOT trip on a read that starts past the end of the file (once)', () => {
    const { guard } = workerGuard('clamp-void');
    readCall(guard, 'c1', SHORT_FILE, 30, 60);
    expect(guard.isTripped()).toBe(false);
  });
});

describe('SA4E-445 — the repeats ARE caught', () => {
  it('trips READ_THRASH after 3 reads that return NOTHING', () => {
    const { guard } = workerGuard('clamp-void-repeat');
    readCall(guard, 'c1', SHORT_FILE, 30, 60);
    readCall(guard, 'c2', SHORT_FILE, 30, 60);
    readCall(guard, 'c3', SHORT_FILE, 30, 60);
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain('READ_THRASH');
    expect(guard.getTripMessage()).toContain(SHORT_FILE);
  });

  it('counts 1-70 and 1-25 as the SAME read (both yield lines 1-25)', () => {
    const { guard } = workerGuard('clamp-same-content');
    readCall(guard, 'c1', SHORT_FILE, 1, 70);
    readCall(guard, 'c2', SHORT_FILE, 1, 25);
    expect(guard.isTripped()).toBe(false);
    readCall(guard, 'c3', SHORT_FILE, 1, 30);
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain('REPEATED_READ');
  });

  it('still names ONLY the missing ranges when the worker re-reads a covered range', () => {
    const { guard } = workerGuard('clamp-missing');
    readCall(guard, 'c1', LONG_FILE, 1, 100);
    readCall(guard, 'c2', LONG_FILE, 1, 63);
    // SA4E-445 Vòng 6 (Trụ cột 2): a covered read is only a LOOP from the
    // 3rd repetition on that file (the live workers died at Turn 2 when the
    // guard aborted on the FIRST one).
    expect(guard.isTripped()).toBe(false);
    readCall(guard, 'c3', LONG_FILE, 1, 64);
    expect(guard.isTripped()).toBe(false);
    readCall(guard, 'c4', LONG_FILE, 1, 65);
    expect(guard.isTripped()).toBe(true);
    expect(guard.getTripMessage()).toContain('REPEATED_READ');
    expect(guard.getTripMessage()).toContain(`${LONG_FILE}:101-186`);
  });
});
