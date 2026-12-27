/**
 * Regression (2026-12-23): a refactor PLAN that proposes new files must not be
 * labelled "[SYSTEM-CHECK UNVERIFIED — file not found] (FALSE worker claim)".
 * A real fabricated citation is still labelled.
 */
import { describe, it, expect, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
vi.mock('vscode', () => ({}));
import { downgradeMissingCitations } from '../report-missing-citations-pass.js';
import { PROPOSAL_RE } from '../report-block-downgrade.js';

/** A workspace with one real file: backend/src/engine/db/migration-v6.ts. */
function makeRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'proposal-'));
  mkdirSync(join(root, 'backend/src/engine/db'), { recursive: true });
  writeFileSync(join(root, 'backend/src/engine/db/migration-v6.ts'), 'export {};\n');
  return root;
}
/** Run the missing-file pass on one text; returns the output lines. */
function run(text: string, root: string): string[] {
  const lines = text.split('\n');
  const out = [...lines];
  downgradeMissingCitations(lines, out, root);
  return out;
}

describe('missing-file pass — proposed new files', () => {
  it('Vietnamese plan line (vd + tách) is not labelled', () => {
    const line = '- Tách SQL statement riêng lẻ vào file helper (vd `migration-v6-sql.ts`, `migration-v6-pg-sql.ts`), 1 operation/file.';
    expect(run(line, makeRoot())[0]).toBe(line);
  });
  it('English plan line (extract into a new file) is not labelled', () => {
    const line = '- Extract the SQL into a new file `backend/src/engine/db/migration-v6-sql.ts`.';
    expect(run(line, makeRoot())[0]).toBe(line);
  });
  it('a fabricated citation without proposal wording is still labelled', () => {
    const line = '- Bug at `backend/src/engine/db/ghost-file.ts:42` breaks the migration.';
    expect(run(line, makeRoot())[0]).toContain('SYSTEM-CHECK UNVERIFIED');
  });
  it('Vietnamese diacritic boundaries match (ví dụ) and plain words do not', () => {
    expect(PROPOSAL_RE.test('ví dụ: foo.ts')).toBe(true);
    expect(PROPOSAL_RE.test('file này được tạo ra bởi hàm X')).toBe(false);
  });
});
