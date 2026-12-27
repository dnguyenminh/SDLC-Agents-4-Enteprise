/**
 * SA4E-454 dot 8.6 Muc 1 — the COMPACTION-AWARE circuit breaker.
 *
 * THE LIVE KILL (worker `01a280f4`, 100% qwen-text 32K): the worker read
 * `backend/src/index.ts`, went through TWO deep compactions (23.1K→13.9K,
 * 22.5K→12.1K), then re-read `index.ts:98-130` — a range it had legitimately
 * LOST — and the repetitive guard killed it as a doom loop.
 *
 * THE CONTRACT: a `compaction_end` (not aborted) opens a NEW context epoch —
 * the gauge jumps to `estimatedTokensAfter`, the per-epoch read counters
 * reset, and every ledger file-read range earns ONE recovery read. Inside ONE
 * epoch the doom loops (identical 3×, covered 3×) still trip EXACTLY as before.
 */
import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRepetitiveToolCallGuard } from '../repetitive-tool-call-guard.js';
import { clearEvictedReads } from '../evicted-reads-tracker.js';
import { clearCoveredReads } from '../repetitive-guard-covered-tracker.js';

const sessions: string[] = [];

afterEach(() => {
  for (const s of sessions.splice(0)) { clearEvictedReads(s); clearCoveredReads(s); }
});

/** A 181-line fixture file (the shape of the live `index.ts` read). */
function makeWorkspace(): { ws: string; file: string; sessionId: string } {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'd86-breaker-'));
  const file = path.join(ws, 'backend', 'src', 'index.ts');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Array.from({ length: 181 }, (_, i) => `const l${i + 1} = ${i + 1};`).join('\n'));
  const sessionId = `d86-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  sessions.push(sessionId);
  return { ws, file, sessionId };
}

const readEnd = (id: string, file: string, start: number, end: number) => ({
  type: 'tool_execution_end', toolCallId: id, toolName: 'read_code_block', isError: false,
  args: { file_path: file, start_line: start, end_line: end }, result: `lines ${start}-${end}`,
});
const compactionEnd = (tokensAfter: number) => ({
  type: 'compaction_end', aborted: false, result: { estimatedTokensAfter: tokensAfter },
});

/** A guard wired like a real worker turn (evidence ledger ON, brakes off). */
function makeGuard(ws: string, sessionId: string, initialTokens: number) {
  return createRepetitiveToolCallGuard({}, {}, {
    sessionId, workspaceRoot: ws, recordEvidence: true, initialTokens, usableTokens: 28146,
  });
}

describe('SA4E-454 dot 8.6 Muc 1 — the 01a280f4 replay: re-reads after compaction are legitimate', () => {
  /** Observe ONE read range (start + end). */
  function readOn(guard: ReturnType<typeof makeGuard>, id: string, file: string, start: number, end: number): void {
    guard.observe({ type: 'tool_execution_start', toolCallId: id, toolName: 'read_code_block', args: { file_path: file, start_line: start, end_line: end } });
    guard.observe(readEnd(id, file, start, end));
  }

  it('read 1-181 → compact → re-read 1-135 + 135-181 → compact → re-read 98-130 ⇒ 0 trip', () => {
    const { ws, file, sessionId } = makeWorkspace();
    const guard = makeGuard(ws, sessionId, 23100);
    readOn(guard, 'c-1', file, 1, 181);
    expect(guard.isTripped()).toBe(false);

    // compaction #1 — the epoch resets and the gauge jumps to the real size.
    guard.observe(compactionEnd(13900));
    expect(guard.getUsedTokens()).toBe(13900);

    readOn(guard, 'c-2', file, 1, 135);
    readOn(guard, 'c-3', file, 135, 181);
    expect(guard.isTripped()).toBe(false); // the dot 8.5 kill happened HERE

    // compaction #2 — another epoch, another recovery read per range.
    guard.observe(compactionEnd(12100));
    expect(guard.getUsedTokens()).toBe(12100);

    readOn(guard, 'c-4', file, 98, 130);
    expect(guard.isTripped()).toBe(false); // the LIVE kill — now legitimate
    expect(guard.isDoomLoop()).toBe(false);
  });

  it('an aborted compaction is NOT a new epoch (the counters survive)', () => {
    const { ws, file, sessionId } = makeWorkspace();
    const guard = makeGuard(ws, sessionId, 20000);
    readOn(guard, 'c-1', file, 1, 50);
    readOn(guard, 'c-2', file, 1, 50);
    guard.observe({ type: 'compaction_end', aborted: true, result: { estimatedTokensAfter: 5000 } });
    readOn(guard, 'c-3', file, 1, 50);
    expect(guard.isTripped()).toBe(true); // 3 identical reads in ONE epoch still trip
  });
});

describe('SA4E-454 dot 8.6 Muc 1 — inside ONE epoch the doom loops still trip', () => {
  /** A 50-line read helper bound to ONE fixture. */
  function fixtureGuard(): { guard: ReturnType<typeof makeGuard>; read: (id: string, start: number, end: number) => void; file: string } {
    const { ws, file, sessionId } = makeWorkspace();
    const guard = makeGuard(ws, sessionId, 20000);
    const read = (id: string, start: number, end: number) => {
      guard.observe({ type: 'tool_execution_start', toolCallId: id, toolName: 'read_code_block', args: { file_path: file, start_line: start, end_line: end } });
      guard.observe(readEnd(id, file, start, end));
    };
    return { guard, read, file };
  }

  it('3 identical reads of the same range trip the breaker', () => {
    const { guard, read } = fixtureGuard();
    read('c-1', 1, 50);
    read('c-2', 1, 50);
    expect(guard.isTripped()).toBe(false);
    read('c-3', 1, 50);
    expect(guard.isTripped()).toBe(true);
  });

  it('3 COVERED (subset) re-reads of one file still trip (session-scoped counter)', () => {
    const { guard, read } = fixtureGuard();
    read('c-1', 1, 88); // the base read
    read('c-2', 88, 88); // covered #1 (the old Turn-2 false positive shape)
    read('c-3', 50, 60); // covered #2
    expect(guard.isTripped()).toBe(false);
    read('c-4', 30, 40); // covered #3 → MAX_COVERED_READS
    expect(guard.isTripped()).toBe(true);
  });
});
