/**
 * SA4E-445 UAT Part 18 G - Read Coverage Tests (P5)
 * Tests for verifiedReadFilesWithRanges single source of truth.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import {
  verifiedReadFilesWithRanges,
  describeCoverage,
  fileLineCount,
  type LineRange,
  type ReadFileRange,
} from '../peer/worker-read-coverage.js';

let MOCK_SESSION_ID = 'test-session-123';
let MOCK_WORKSPACE_ROOT: string;

function ledgerPath(): string {
  return path.join(MOCK_WORKSPACE_ROOT, '.code-intel', 'sessions', MOCK_SESSION_ID, 'evidence-ledger.json');
}

function createMockLedger(entries: object[]): object {
  return { version: 1, sessionId: MOCK_SESSION_ID, workspaceRoot: MOCK_WORKSPACE_ROOT, updatedAt: new Date().toISOString(), entries, cursor: { findings: [], activeId: null } };
}

function writeMockLedger(entries: object[]): void {
  const lp = ledgerPath();
  fs.mkdirSync(path.dirname(lp), { recursive: true });
  fs.writeFileSync(lp, JSON.stringify(createMockLedger(entries), null, 2));
}

function clearLedger(): void {
  const lp = ledgerPath();
  if (fs.existsSync(lp)) fs.unlinkSync(lp);
}

function createSourceFile(relPath: string, content: string): string {
  const fullPath = path.join(MOCK_WORKSPACE_ROOT, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
  return fullPath;
}

describe('P5: verifiedReadFilesWithRanges — single source of truth', () => {
  beforeEach(() => {
    MOCK_SESSION_ID = `test-session-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    MOCK_WORKSPACE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-test-'));
    clearLedger();
  });

  afterEach(() => {
    clearLedger();
    if (fs.existsSync(MOCK_WORKSPACE_ROOT)) {
      fs.rmSync(MOCK_WORKSPACE_ROOT, { recursive: true, force: true });
    }
  });

  it('P5-1: returns ranges only for files with found === true and existing on disk', () => {
    createSourceFile('src/pi-workflow/peer/A.ts', 'line\n'.repeat(10));
    createSourceFile('src/pi-workflow/peer/B.ts', 'line\n'.repeat(5));
    createSourceFile('src/pi-workflow/peer/C.ts', '');

    writeMockLedger([
      { kind: 'file-read', file: 'src/pi-workflow/peer/A.ts', lineStart: 1, lineEnd: 10, found: true },
      { kind: 'file-read', file: 'src/pi-workflow/peer/B.ts', lineStart: 1, lineEnd: 5, found: false },
      { kind: 'file-read', file: 'src/pi-workflow/peer/C.ts', lineStart: 1, lineEnd: 0, found: true },
    ]);

    const result = verifiedReadFilesWithRanges(MOCK_SESSION_ID, MOCK_WORKSPACE_ROOT);
    expect(result.length).toBe(1);
    expect(result[0].path).toBe('src/pi-workflow/peer/A.ts');
    expect(result[0].ranges.length).toBeGreaterThan(0);
  });

  it('P5-2: clamps ranges to actual file size on disk', () => {
    createSourceFile('src/pi-workflow/peer/D.ts', 'line\n'.repeat(50));

    writeMockLedger([
      { kind: 'file-read', file: 'src/pi-workflow/peer/D.ts', lineStart: 1, lineEnd: 1000, found: true },
    ]);

    const result = verifiedReadFilesWithRanges(MOCK_SESSION_ID, MOCK_WORKSPACE_ROOT);
    expect(result.length).toBe(1);
    expect(result[0].totalLines).toBe(50); // Clamped to file size
    expect(result[0].ranges.length).toBe(1);
  });

  it('P5-3: returns empty when no files have found === true', () => {
    writeMockLedger([
      { kind: 'file-read', file: 'X.ts', lineStart: 1, lineEnd: 10, found: false },
    ]);

    const result = verifiedReadFilesWithRanges(MOCK_SESSION_ID, MOCK_WORKSPACE_ROOT);
    expect(result.length).toBe(0);
  });

  it('P5-4: describeCoverage produces correct output', () => {
    const ranges: LineRange[] = [{ start: 1, end: 10 }];
    expect(describeCoverage('TestFile.ts', ranges, 20)).toBe('TestFile.ts — read 1-10 (20 lines; missing: 11-20)');
  });

  it('P5-5: fileLineCount reads file correctly', () => {
    const testFile = createSourceFile('test-count.ts', 'line1\nline2\nline3\n');
    const result = fileLineCount(MOCK_WORKSPACE_ROOT, testFile);
    expect(result).toBe(3);
  });
});