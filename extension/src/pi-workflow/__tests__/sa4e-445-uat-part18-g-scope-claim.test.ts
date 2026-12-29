/**
 * SA4E-445 UAT Part 18 G - Scope Claim Tests (JJ16)
 * Tests for addSystemChecks cross-referencing scope descriptions with verified reads.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { addSystemChecks } from '../peer/report-sanitize.js';

let MOCK_SESSION_ID = 'test-sess-456';
let MOCK_WORKSPACE: string;

function ledgerPath(): string {
  return path.join(MOCK_WORKSPACE, '.code-intel', 'sessions', MOCK_SESSION_ID, 'evidence-ledger.json');
}

function writeLedger(entries: object[]): void {
  const lp = ledgerPath();
  fs.mkdirSync(path.dirname(lp), { recursive: true });
  fs.writeFileSync(lp, JSON.stringify({
    version: 1,
    sessionId: MOCK_SESSION_ID,
    workspaceRoot: MOCK_WORKSPACE,
    updatedAt: new Date().toISOString(),
    entries,
    cursor: { findings: [], activeId: null },
  }, null, 2));
}

function clearLedger(): void {
  const lp = ledgerPath();
  if (fs.existsSync(lp)) fs.unlinkSync(lp);
}

function createSourceFile(relPath: string, content: string): string {
  const fullPath = path.join(MOCK_WORKSPACE, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
  return fullPath;
}

describe('G4: JJ16 — addSystemChecks cross-references scope descriptions', () => {
  beforeEach(() => {
    MOCK_SESSION_ID = `test-sess-456-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    MOCK_WORKSPACE = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-test-scope-'));
    clearLedger();
  });

  afterEach(() => {
    clearLedger();
    if (fs.existsSync(MOCK_WORKSPACE)) {
      fs.rmSync(MOCK_WORKSPACE, { recursive: true, force: true });
    }
  });

  it('G4-1: path "checked" without read OK gets [SYSTEM-CHECK: not read this session]', () => {
    createSourceFile('src/pi-workflow/peer/A.ts', 'line\n'.repeat(20));

    writeLedger([
      { kind: 'file-read', file: 'src/pi-workflow/peer/A.ts', lineStart: 1, lineEnd: 20, found: true },
    ]);

    const text = 'I checked src/pi-workflow/peer/A.ts and src/pi-workflow/peer/B.ts';
    const result = addSystemChecks(text, MOCK_WORKSPACE, MOCK_SESSION_ID);

    expect(result).toContain('[SYSTEM-CHECK: not read this session]');
  });

  it('G4-2: path "failed/evicted" with read OK gets [SYSTEM-CHECK: read OK]', () => {
    createSourceFile('src/pi-workflow/peer/A.ts', 'line\n'.repeat(20));

    writeLedger([
      { kind: 'file-read', file: 'src/pi-workflow/peer/A.ts', lineStart: 1, lineEnd: 20, found: true },
    ]);

    const text = 'The tool failed on src/pi-workflow/peer/A.ts';
    const result = addSystemChecks(text, MOCK_WORKSPACE, MOCK_SESSION_ID);

    expect(result).toContain('[SYSTEM-CHECK: read OK]');
  });

  it('G4-3: verified paths do NOT get "not read this session" label', () => {
    createSourceFile('src/pi-workflow/peer/A.ts', 'line\n'.repeat(20));

    writeLedger([
      { kind: 'file-read', file: 'src/pi-workflow/peer/A.ts', lineStart: 1, lineEnd: 20, found: true },
    ]);

    const text = 'I reviewed src/pi-workflow/peer/A.ts';
    const result = addSystemChecks(text, MOCK_WORKSPACE, MOCK_SESSION_ID);

    const hasBadLabel = result.includes('[SYSTEM-CHECK: not read this session]');
    expect(hasBadLabel).toBe(false);
  });
});