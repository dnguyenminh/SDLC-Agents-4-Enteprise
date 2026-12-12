/**
 * EBV — Citation binding: a citation is bound only when a real ledger entry
 * backs it; otherwise the finding is UNVERIFIABLE (orphan).
 */
import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { emptyLedger, recordToolResult, type FindingState, type LedgerFile } from '../evidence-ledger.js';
import { backingEntry, bindFinding, checkOrphanCitation, parseCitation } from '../citation-binding.js';
import type { ToolLiveEvent } from '../../pi-event-mapper.js';

const WS = fs.mkdtempSync(path.join(os.tmpdir(), 'ebv-bind-'));
fs.mkdirSync(path.join(WS, 'src'), { recursive: true });
fs.writeFileSync(path.join(WS, 'src', 'foo.ts'), 'export function target() {}\n', 'utf8');

const ev = (name: string, args: Record<string, unknown>, result: string): ToolLiveEvent =>
  ({ phase: 'end', id: Math.random().toString(), name, args, result });

function ledgerWithRead(): LedgerFile {
  const l = emptyLedger('s', WS);
  recordToolResult(l, ev('read_code_block', { file_path: 'src/foo.ts', start_line: 1, end_line: 5 }, 'export function target'), WS);
  return l;
}

const finding = (citations: string[]): FindingState => ({
  id: 'F1', claim: 'x', citations, status: 'pending', boundEntryIds: [], missingRefs: [], nudgeCount: 0, updatedAt: '',
});

describe('citation-binding', () => {
  it('parses file:line and bare symbols', () => {
    expect(parseCitation('src/foo.ts:1-5')).toEqual({ file: 'src/foo.ts', lineStart: 1, lineEnd: 5 });
    expect(parseCitation('target')).toEqual({ symbol: 'target' });
  });

  it('binds a file:line citation covered by a read', () => {
    const l = ledgerWithRead();
    const e = backingEntry('src/foo.ts:1-5', l);
    expect(e?.kind).toBe('file-read');
    expect(bindFinding(finding(['src/foo.ts:1-5']), l).status).toBe('bound');
  });

  it('marks an out-of-range line as orphan (unverifiable)', () => {
    const l = ledgerWithRead();
    expect(backingEntry('src/foo.ts:900-950', l)).toBeUndefined();
    const b = bindFinding(finding(['src/foo.ts:900-950']), l);
    expect(b.status).toBe('unverifiable');
    expect(b.missingRefs).toContain('src/foo.ts:900-950');
  });

  it('binds a symbol found by a symbol-search entry', () => {
    const l = emptyLedger('s', WS);
    recordToolResult(l, ev('grep', { pattern: 'target', path: 'src' }, 'src/foo.ts:1:export function target'), WS);
    expect(bindFinding(finding(['target']), l).status).toBe('bound');
  });

  it('binds a symbol present in a read file', () => {
    const l = ledgerWithRead();
    expect(backingEntry('target', l)?.kind).toBe('file-read');
  });

  it('checkOrphanCitation flags invented refs', () => {
    const l = ledgerWithRead();
    expect(checkOrphanCitation('see src/foo.ts:1-5', l).ok).toBe(true);
    const bad = checkOrphanCitation('see src/ghost.ts:1 and `ghostFn`', l);
    expect(bad.ok).toBe(false);
    expect(bad.missing.length).toBeGreaterThan(0);
  });
});