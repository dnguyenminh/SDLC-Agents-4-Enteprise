/**
 * Regression (live 2026-12-23): 11 identical whole-file `read({ path })` calls
 * ran before any breaker reacted. A whole-file read must be counted like a
 * ranged read: the 3rd identical one trips.
 */
import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRepetitiveToolCallGuard } from '../repetitive-tool-call-guard.js';
import { readCallRangeOf } from '../read-call-range.js';
import { clearEvictedReads } from '../evicted-reads-tracker.js';
import { clearCoveredReads } from '../repetitive-guard-covered-tracker.js';
const sessions: string[] = [];
afterEach(() => { for (const s of sessions.splice(0)) { clearEvictedReads(s); clearCoveredReads(s); } });

/** A guard over a workspace holding one 40-line file. */
function setup() {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'wfr-'));
  const file = path.join(ws, 'backend', 'src', 'MemoryModule.ts');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Array.from({ length: 40 }, (_, i) => `const a${i} = ${i};`).join('\n'));
  const sessionId = `wfr-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  sessions.push(sessionId);
  const guard = createRepetitiveToolCallGuard({}, {}, { sessionId, workspaceRoot: ws, recordEvidence: true, initialTokens: 10000, usableTokens: 28146 });
  const read = (id: string) => {
    guard.observe({ type: 'tool_execution_start', toolCallId: id, toolName: 'read', args: { path: file } });
    guard.observe({ type: 'tool_execution_end', toolCallId: id, toolName: 'read', isError: false, args: { path: file }, result: 'const a0 = 0;' });
  };
  return { guard, read };
}

describe('whole-file read loop', () => {
  it('the 3rd identical whole-file read trips the breaker', () => {
    const { guard, read } = setup();
    read('r1');
    read('r2');
    expect(guard.isTripped()).toBe(false);
    read('r3');
    expect(guard.isTripped()).toBe(true);
  });
  it('parses offset/limit and the open-ended whole-file range', () => {
    expect(readCallRangeOf('read', { path: 'a.ts' })).toEqual({ rawPath: 'a.ts', start: 1, end: Number.MAX_SAFE_INTEGER });
    expect(readCallRangeOf('read', { path: 'a.ts', offset: 10, limit: 5 })).toEqual({ rawPath: 'a.ts', start: 10, end: 14 });
    expect(readCallRangeOf('read_code_block', { file_path: 'a.ts', start_line: 3, end_line: 9 })).toEqual({ rawPath: 'a.ts', start: 3, end: 9 });
    expect(readCallRangeOf('grep', { path: 'a.ts' })).toBeUndefined();
  });
});
