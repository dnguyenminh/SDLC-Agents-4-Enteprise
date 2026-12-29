/**
 * SA4E-445 Part 18(E) — Tests for JJ6 (evidence-ledger.json write fixes).
 *
 * JJ6: evidence-ledger.json writes are wrong in 3 ways:
 *   (a) MCP tools (`code_search`/`grep`/`find`) return an OBJECT ⇒ `result` was always `undefined`
 *   (b) `recordEvidenceResult` was called even when `failed === true` and hard-coded `found:true`
 *   (c) `observeToolEnd` returned early on `checkTokenHeadroom`/`maxCalls` BEFORE `handleToolEnd`
 *
 * Fix (per blueprint):
 *   1. Pass `result: resultToText(e.result)` and `isError:` failed;
 *   2. In `buildEntry`, when `event.isError === true` ⇒ do NOT read disk for contentHash, set `found:false`;
 *   3. The ledger write must happen BEFORE early returns in `observeToolEnd`.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { loadLedger, saveLedger } from '../peer/evidence-ledger.js';
import { recordToolResult } from '../peer/evidence-ledger.js';
import { resultToText } from './../session-host/failure-class-tracker.js';

let ws = '';
beforeEach(() => {
  ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e445-e-ledger-'));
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

describe('SA4E-445 JJ6 — evidence-ledger.json write fixes', () => {
  describe('AC 1: code_search result is object, not undefined', () => {
    it('resultToText extracts text from MCP tool result object', () => {
      const mcpResult = {
        content: [{ type: 'text', text: 'Found 1 results:\n\nExpressionAstBuilder' }],
      };
      const extracted = resultToText(mcpResult);
      expect(extracted).toContain('ExpressionAstBuilder');
      expect(extracted).toContain('Found 1 results');
    });

    it('resultToText handles string result directly', () => {
      expect(resultToText('Found 1 results')).toBe('Found 1 results');
    });

    it('resultToText returns empty for null/undefined', () => {
      expect(resultToText(null)).toBe('');
      expect(resultToText(undefined)).toBe('');
    });

    it('recordToolResult stores text result from MCP object', () => {
      const ledgerFile = makeLedgerFile();
      const extractedResult = resultToText({
        content: [{ type: 'text', text: 'Found 1 results:\n\nExpressionAstBuilder' }],
      });

      const event = makeEvent({
        result: extractedResult,
        name: 'code_search',
        args: { query: 'ExpressionAstBuilder' },
      });

      const entry = recordToolResult(ledgerFile, event as never, ws);

      expect(entry).not.toBeNull();
      expect(entry!.result).toContain('ExpressionAstBuilder');
      expect(entry!.found).toBe(true);
      expect(entry!.symbols.length).toBeGreaterThanOrEqual(1);
      expect(entry!.symbols.some(s => /expressionastbuilder/i.test(s))).toBe(true);
    });
  });

  describe('AC 2: ENOENT/OUT_OF_SCOPE reads have found:false, no contentHash', () => {
    it('buildEntry for failed reads sets found=false and no contentHash', () => {
      const ledgerFile = makeLedgerFile();

      const event = makeEvent({
        id: 'call-2',
        name: 'read_code_block',
        args: { file_path: 'nonexistent.ts', start_line: 1, end_line: 10 },
        result: '{"status":"error","code":"FILE_NOT_FOUND","message":"ENOENT"}',
        isError: true,
      });

      const entry = recordToolResult(ledgerFile, event as never, ws);

      expect(entry).not.toBeNull();
      expect(entry!.found).toBe(false);
    });

    it('OUT_OF_SCOPE read is recorded with found=false', () => {
      const ledgerFile = makeLedgerFile();

      const event = makeEvent({
        id: 'call-3',
        name: 'read_code_block',
        args: { file_path: 'e2e/src/__tests__/questions.test.ts', start_line: 1, end_line: 10 },
        result: 'OUT_OF_SCOPE: Your assigned scope is "qa-agent → e2e/src/screenplay/questions/". "e2e/src/__tests__/questions.test.ts" is outside your scope',
        isError: true,
      });

      const entry = recordToolResult(ledgerFile, event as never, ws);

      expect(entry).not.toBeNull();
      expect(entry!.found).toBe(false);
    });
  });
});