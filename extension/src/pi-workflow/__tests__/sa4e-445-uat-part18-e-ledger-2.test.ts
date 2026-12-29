/**
 * SA4E-445 Part 18(E) — Tests for JJ6 (evidence-ledger.json write fixes) - Part 2.
 *
 * Continues from sa4e-445-uat-part18-e-ledger.test.ts
 * Covers AC 3 and persistence tests.
 */
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { loadLedger, saveLedger } from '../peer/evidence-ledger.js';
import { recordToolResult } from '../peer/evidence-ledger.js';

let ws = '';
beforeEach(() => {
  ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-e-ledger2-'));
  fs.mkdirSync(path.join(ws, '.code-intel', 'sessions', 'test-session'), { recursive: true });
});

afterEach(() => {
  try { fs.rmSync(ws, { recursive: true, force: true }); } catch { /* best effort */ }
});

/** Create a base ledger file for testing. */
function makeLedgerFile(sessionId = 'test-session') {
  return {
    version: 1 as const,
    sessionId,
    workspaceRoot: ws,
    updatedAt: new Date().toISOString(),
    entries: [],
    cursor: { findings: [], activeId: null },
  };
}

/** Create a tool live event for testing. */
function makeEvent(overrides: Record<string, unknown> = {}) {
  return {
    phase: 'end' as const,
    id: 'call-1',
    name: 'code_search',
    args: { query: 'ExpressionAstBuilder' },
    result: 'Found 1 results',
    isError: false,
    ...overrides,
  };
}

describe('SA4E-445 JJ6 — evidence-ledger.json write fixes (cont.)', () => {
  describe('AC 3: ledger write happens before early returns', () => {
    it('successfully read file gets contentHash', () => {
      const testFile = path.join(ws, 'test.ts');
      fs.writeFileSync(testFile, 'export function test() { return 42; }\n');

      const ledgerFile = makeLedgerFile();

      const event = makeEvent({
        id: 'call-4',
        name: 'read',
        args: { path: 'test.ts' },
        result: 'export function test() { return 42; }',
        isError: false,
      });

      const entry = recordToolResult(ledgerFile, event as never, ws);

      expect(entry).not.toBeNull();
      expect(entry!.found).toBe(true);
      expect(entry!.contentHash).toBeDefined();
      expect(entry!.contentHash).toMatch(/^[a-f0-9]{40}$/);
    });

    it('code_search with hits returns symbols array', () => {
      const ledgerFile = makeLedgerFile();

      const event = makeEvent({
        id: 'call-5',
        name: 'code_search',
        args: { query: 'ExpressionAstBuilder' },
        result: 'Found 1 results:\n\nExpressionAstBuilder',
        isError: false,
      });

      const entry = recordToolResult(ledgerFile, event as never, ws);

      expect(entry).not.toBeNull();
      expect(entry!.found).toBe(true);
      expect(entry!.symbols.length).toBeGreaterThanOrEqual(1);
      expect(entry!.symbols.some(s => /expressionastbuilder/i.test(s))).toBe(true);
    });

    it('empty search result has found=false', () => {
      const ledgerFile = makeLedgerFile();

      const event = makeEvent({
        id: 'call-6',
        name: 'grep',
        args: { path: '.', pattern: 'notfound' },
        result: 'No matches found in any file',
        isError: false,
      });

      const entry = recordToolResult(ledgerFile, event as never, ws);

      expect(entry).not.toBeNull();
      expect(entry!.found).toBe(false);
    });
  });
});

describe('SA4E-445 JJ6 — Evidence ledger persistence test', () => {
  it('saveLedger persists entries to disk', () => {
    const ledgerFile = makeLedgerFile('persist-test');

    ledgerFile.entries.push({
      id: 'entry-1',
      tool: 'read',
      kind: 'file-read',
      args: { path: 'test.ts' },
      file: 'test.ts',
      lineStart: 1,
      lineEnd: 10,
      symbols: [],
      found: true,
      at: new Date().toISOString(),
    });

    saveLedger(ledgerFile);

    const loaded = loadLedger('persist-test', ws);
    expect(loaded.entries).toHaveLength(1);
    expect(loaded.entries[0].id).toBe('entry-1');
  });
});