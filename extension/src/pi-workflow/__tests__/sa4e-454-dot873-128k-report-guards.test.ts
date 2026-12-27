/**
 * SA4E-454 dot 8.7.3 — the THREE report guards of the 128K acceptance run
 * (`22907abf`, nvidia/nemotron-3-ultra 128K, 16/16 sessions green but the final
 * report carried 3 P0/P1 sanitizer + findings-table defects):
 * (1) a failing `### F-09` no longer drags its SIBLING `### F-08` down;
 * (2) a finding heading that CARRIES a `file:line` stays visible to
 *     `verifyFinding` (no blind SCAN_BUDGET sweep);
 * (3) the `[HOST-VERIFIED STRUCTURED FINDINGS]` table ceiling scales with the
 *     window (128K shows all real findings, not just 12).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { sanitizeReport } from '../peer/report-sanitize';
import { maxVerifiedFindingsForWindow, buildVerifiedFindingsTable } from '../peer/verified-findings-table';
import { appendVerifiedFinding } from '../peer/verified-findings-store';
import type { VerifiedFindingRecord } from '../peer/models/structured-finding';

const workspaces: string[] = [];
beforeEach(() => { /* per-test workspace */ });
afterEach(() => { for (const w of workspaces.splice(0)) fs.rmSync(w, { recursive: true, force: true }); });
const tmpWs = (): string => { const w = fs.mkdtempSync(path.join(os.tmpdir(), 'd873-')); workspaces.push(w); return w; };
const writeFile = (ws: string, rel: string, body: string): void => {
  const abs = path.join(ws, rel); fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, body);
};

describe('Muc 1 — a failing F-09 no longer drags its sibling F-08 down', () => {
  it('F-08 (valid) keeps [CONFIRMED]; F-09 (fabricated) is downgraded; no cross-contamination', () => {
    const ws = tmpWs();
    writeFile(ws, 'real-a.ts', 'export const realSymbolA = 1;\nexport const otherA = 2;\n');
    // F-09 cites a NON-EXISTENT file (verifyFinding checks file + line bounds): the
    // fabricated finding fails; the OLD `level = 7` ancestor walk dragged its
    // sibling `### F-08` down with it (live `22907abf`: 5 sibling pairs).
    const report = [
      '### F-08 [CONFIRMED] — real-a.ts:1-2',
      '- Evidence: real-a.ts:1 → realSymbolA',
      '### F-09 [CONFIRMED] — ghost-b.ts:1-2',
      '- Evidence: ghost-b.ts:1 → fakeGhostSymbol',
    ].join('\n');
    const r = sanitizeReport(report, ws);
    expect(r.text).toContain('F-08 [CONFIRMED]'); // the sibling SURVIVES (dot 8.7.3 fix)
    expect(r.text).not.toContain('F-08 [UNVERIFIED');
    expect(r.text).toContain('F-09 [UNVERIFIED'); // the fabricated finding is downgraded
    const f08 = r.text.split('\n').findIndex((l) => l.startsWith('### F-08'));
    expect(r.text.slice(f08, f08 + 2)).not.toContain('fakeGhostSymbol');
  });

  it('a TRUE ancestor (## [CONFIRMED] above) is still downgraded (SA4E-450 S4)', () => {
    const ws = tmpWs();
    writeFile(ws, 'real-a.ts', 'export const realSymbolA = 1;\n');
    const report = [
      '## ✅ [CONFIRMED] Tong hop loi',
      '### F-08 [CONFIRMED] — real-a.ts:1-1',
      '- Evidence: real-a.ts:1 → realSymbolA',
      '### F-09 [CONFIRMED] — ghost-b.ts:1-1',
      '- Evidence: ghost-b.ts:1 → fakeGhostSymbol',
    ].join('\n');
    const r = sanitizeReport(report, ws);
    expect(r.text).toContain('F-08 [CONFIRMED]'); // the sibling still survives
    expect(r.text).toContain('F-09 [UNVERIFIED');
    expect(r.text.split('\n')[0]).not.toContain('[CONFIRMED]'); // the ## ancestor IS downgraded
  });
});

describe('Muc 2 — a finding heading with file:line stays visible to verifyFinding', () => {
  it('a heading-cited finding with a claim body keeps [CONFIRMED] (the fix); a fabricated citation downgrades', () => {
    const ws = tmpWs();
    writeFile(ws, 'cast.ts', 'export class Owner {\n  prepare(): string { return "x"; }\n}\n');
    // The body carries a FINDING TITLE (`**F-01`) so it IS a claim; the citation
    // lives ONLY in the heading. WITHOUT the fix `blockText` skipped the heading ⇒
    // checks=0 + hasClaim ⇒ a false "no file:symbol citation" downgrade. WITH the
    // fix the heading's `cast.ts:1-3` is visible ⇒ the file verifies ⇒ kept.
    const real = [
      '### F-01 [CONFIRMED] — cast.ts:1-3',
      '- **F-01** the hard-coded value in this file is wrong',
    ].join('\n');
    expect(sanitizeReport(real, ws).text).toContain('F-01 [CONFIRMED]'); // 0 false downgrade
    // A fabricated citation (non-existent file) still downgrades — anti-hallucination.
    const fake = ['### F-02 [CONFIRMED] — ghost-c.ts:1-3', '- **F-02** a claim about a file that does not exist'].join('\n');
    expect(sanitizeReport(fake, ws).text).toContain('F-02 [UNVERIFIED');
  });

  it('a pure GROUP heading + prose is never failed with "no file:symbol citation" (SA4E-450 S3)', () => {
    const ws = tmpWs();
    const report = [
      '### ✅ [CONFIRMED] Tổng hợp',
      'Đã kiểm tra toàn bộ phạm vi backend/src và không phát hiện lỗi nào.',
    ].join('\n');
    const r = sanitizeReport(report, ws);
    expect(r.text).not.toContain('no file:symbol citation');
  });
});

describe('Muc 3 — the verified-findings table ceiling scales with the window', () => {
  it('maxVerifiedFindingsForWindow: 16K→12, 32K→18, 128K→60', () => {
    expect(maxVerifiedFindingsForWindow(undefined)).toBe(12);
    expect(maxVerifiedFindingsForWindow(16384)).toBe(12);
    expect(maxVerifiedFindingsForWindow(32768)).toBe(18);
    expect(maxVerifiedFindingsForWindow(128000)).toBe(60);
  });

  it('buildVerifiedFindingsTable shows all 30 at cap 60; the default still cuts at 12', () => {
    const ws = tmpWs(); const sid = 'coord';
    for (let i = 1; i <= 30; i++) {
      appendVerifiedFinding(sid, ws, {
        file_path: `f${i}.ts`, start_line: 1, end_line: 1, quoted_code: 'const x = 1;', severity: 'LOW',
        symptom: `the issue number ${i} in the module`, root_cause: 'root cause of the issue',
        id: `F-${String(i).padStart(2, '0')}`, workerTabId: 'w', role: 'dev-agent', scope: 's', round: 1,
        verifiedAt: '2026-12-17T00:00:00.000Z',
      } as never as VerifiedFindingRecord);
    }
    const full = buildVerifiedFindingsTable(sid, ws, 60);
    expect(full).not.toContain('and '); // no "… and N more" row at cap 60
    expect((full.match(/^- F-/gm) ?? []).length).toBe(30);
    const def = buildVerifiedFindingsTable(sid, ws);
    expect(def).toContain('and 18 more'); // default cap 12 → 30 - 12 hidden
  });
});
