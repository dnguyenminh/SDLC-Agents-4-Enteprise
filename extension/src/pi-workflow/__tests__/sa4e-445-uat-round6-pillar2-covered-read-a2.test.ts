/**
 * SA4E-445 Vòng 6 — TRỤ CỘT 2 — the covered-read counter is SESSION-SCOPED.
 *
 * THE GAP THE SM FOUND: the counter lived in the `GuardState`, and the guard
 * is re-created for EVERY TURN (`createRepetitiveToolCallGuard` → "the circuit
 * breaker of ONE turn"). A worker that re-read the lines it already holds ONCE
 * PER TURN was therefore NEVER caught — the guard silently became a
 * pass-through (the exact opposite of the fix's intent).
 *
 * THE FIX: the counter lives in `repetitive-guard-covered-tracker.ts` — a
 * module-level map keyed by (sessionId, filePath), the same pattern as
 * `evicted-reads-tracker.ts` — and the session purge clears it.
 *
 * Every test drives the REAL guard (`createRepetitiveToolCallGuard` + the real
 * evidence ledger of a real workspace file). A NEW guard = a NEW turn.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRepetitiveToolCallGuard } from '../session-host/repetitive-tool-call-guard.js';
import { clearCoveredReads, coveredReadCount } from '../session-host/repetitive-guard-covered-tracker.js';
import { markEvictedReads } from '../session-host/evicted-reads-tracker.js';
import { purgeSessionEvidence } from '../session-host/session-evidence-purge.js';

const FILE = 'extension/src/analyzer-declare.ts';
const LINES = 88;
let WS = '';

/** The sessions used by the suite (the counter is cleared after every test). */
const SESSIONS = ['a2-turns', 'a2-two', 'a2-a', 'a2-b', 'a2-clear', 'a2-purge', 'a2-evicted'];

/** A hermetic workspace with ONE 88-line file (the live worker's file). */
beforeAll(() => {
  WS = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-445-pillar2-a2-'));
  const abs = path.join(WS, FILE);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const body = Array.from({ length: LINES }, (_, i) => `line ${i + 1}`).join('\n');
  fs.writeFileSync(abs, body, 'utf8');
});

afterAll(() => {
  try { fs.rmSync(WS, { recursive: true, force: true }); } catch { /* best-effort */ }
});

afterEach(() => {
  for (const id of SESSIONS) clearCoveredReads(id);
});

/** A NEW guard of the SAME session = a NEW turn (a new GuardState). */
function newTurn(sessionId: string) {
  return createRepetitiveToolCallGuard({ abort: vi.fn(async () => {}) }, {
    onToolEvent: () => {},
  }, { sessionId, workspaceRoot: WS, recordEvidence: true });
}

/** Drive ONE read call through the guard (start + end). */
function readCall(
  guard: ReturnType<typeof createRepetitiveToolCallGuard>, id: string, start: number, end: number,
): void {
  const args = { file_path: FILE, start_line: start, end_line: end };
  guard.observe({ type: 'tool_execution_start', toolCallId: id, toolName: 'read_code_block', args });
  guard.observe({ type: 'tool_execution_end', toolCallId: id, toolName: 'read_code_block', isError: false, result: 'file body', args });
}

/** The transcript BEFORE an eviction (the tool call + its result). */
function evictedBefore(id: string): unknown[] {
  return [{
    role: 'assistant',
    content: [{ type: 'toolCall', id, name: 'read_code_block', arguments: { file_path: FILE, start_line: 10, end_line: 20 } }],
  }, {
    role: 'toolResult', toolCallId: id, content: [{ type: 'text', text: 'lines 10-20' }],
  }];
}

/** The transcript AFTER the eviction (the result became a tombstone). */
function evictedAfter(id: string): unknown[] {
  return [{ role: 'toolResult', toolCallId: id, content: [{ type: 'text', text: `[evicted tool_call_id=${id}]` }] }];
}

describe('SA4E-445 Vòng 6 — Trụ cột 2 — the covered counter is SESSION-SCOPED', () => {
  it('(a) 3 covered reads on the SAME file, spread over 3 TURNS, trip on the 3rd', () => {
    const t1 = newTurn('a2-turns');
    readCall(t1, 'c1', 1, 88);
    readCall(t1, 'c2', 10, 20);
    const t2 = newTurn('a2-turns');
    readCall(t2, 'c3', 30, 40);
    expect(t2.isTripped()).toBe(false);
    const t3 = newTurn('a2-turns');
    readCall(t3, 'c4', 50, 60);
    expect(t3.isTripped()).toBe(true);
    expect(t3.getTripMessage()).toContain('read 3×');
  });

  it('(b) 2 covered reads over 2 turns do NOT trip', () => {
    const t1 = newTurn('a2-two');
    readCall(t1, 'c1', 1, 88);
    readCall(t1, 'c2', 10, 20);
    const t2 = newTurn('a2-two');
    readCall(t2, 'c3', 30, 40);
    expect(t2.isTripped()).toBe(false);
    expect(coveredReadCount('a2-two', FILE)).toBe(2);
  });

  it('(c) the counter of session A does NOT affect session B', () => {
    const a1 = newTurn('a2-a');
    readCall(a1, 'c1', 1, 88);
    readCall(a1, 'c2', 10, 20);
    const a2 = newTurn('a2-a');
    readCall(a2, 'c3', 30, 40);
    const b1 = newTurn('a2-b');
    readCall(b1, 'c1', 1, 88);
    readCall(b1, 'c2', 10, 20);
    const b2 = newTurn('a2-b');
    readCall(b2, 'c3', 30, 40);
    expect(a2.isTripped()).toBe(false);
    expect(b2.isTripped()).toBe(false);
    expect(coveredReadCount('a2-a', FILE)).toBe(2);
    expect(coveredReadCount('a2-b', FILE)).toBe(2);
  });

  it('(d) clearCoveredReads resets the counter (2 covered reads again pass)', () => {
    const t1 = newTurn('a2-clear');
    readCall(t1, 'c1', 1, 88);
    readCall(t1, 'c2', 10, 20);
    const t2 = newTurn('a2-clear');
    readCall(t2, 'c3', 30, 40);
    expect(coveredReadCount('a2-clear', FILE)).toBe(2);
    clearCoveredReads('a2-clear');
    expect(coveredReadCount('a2-clear', FILE)).toBe(0);
    const t3 = newTurn('a2-clear');
    readCall(t3, 'c4', 50, 60);
    readCall(t3, 'c5', 60, 70);
    expect(t3.isTripped()).toBe(false);
    expect(coveredReadCount('a2-clear', FILE)).toBe(2);
  });

  it('(e) the session purge clears the covered counter', async () => {
    const t1 = newTurn('a2-purge');
    readCall(t1, 'c1', 1, 88);
    readCall(t1, 'c2', 10, 20);
    expect(coveredReadCount('a2-purge', FILE)).toBe(1);
    await purgeSessionEvidence('a2-purge', WS);
    expect(coveredReadCount('a2-purge', FILE)).toBe(0);
  });

  it('(f) the AA1 eviction recovery read is NOT counted as a covered read', () => {
    const t1 = newTurn('a2-evicted');
    readCall(t1, 'c1', 1, 88);
    markEvictedReads('a2-evicted', evictedBefore('tc-1') as never[], evictedAfter('tc-1') as never[]);
    readCall(t1, 'c2', 10, 20);
    expect(t1.isTripped()).toBe(false);
    expect(coveredReadCount('a2-evicted', FILE)).toBe(0);
  });
});
