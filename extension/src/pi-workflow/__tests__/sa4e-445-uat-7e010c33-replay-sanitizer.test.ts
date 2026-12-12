/**
 * SA4E-445 UAT-7e010c33 — the REPLAY of the two LIVE coordinator reports.
 *
 * LIVE EVIDENCE:
 *   - session `7e010c33` — the `## 3. Gaps (chưa kiểm tra)` section named 17
 *     INVENTED services (`PegaContentService`, `PegaCaseService`, …), a path
 *     glob that does not exist (`db/migrations/**`) and a bare file name that
 *     does not exist (`zod-version-guard.ts`). The sanitizer let ALL of them
 *     through (`raw === delivered`, 0 changes).
 *   - session `b77aa265` (`final-s445`) — the `tasks` scope named 4 INVENTED
 *     bare files (`getTaskByStatus.ts`, …) next to a REAL finding
 *     (`[#658039] … WaitForText.ts:20-28 …`) that must stay intact.
 *
 * The fixtures are the VERBATIM copies of the two delivered reports (the live
 * `.pi/` files are untracked ⇒ the gate must not depend on them).
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { sanitizeReport } from '../peer/report-sanitize.js';

const REPO = path.resolve(__dirname, '../../../..');
const FIXTURES = path.join(__dirname, 'fixtures');
/** A hermetic session id (no ledger + no findings index ⇒ no KB-id labels). */
const SESSION = 'sa4e-445-uat-7e010c33-replay';

/** The 17 INVENTED services of the live gap section (0 declarations each). */
const INVENTED_SERVICES = [
  'PegaContentService', 'PegaSectionService', 'PegaImageService', 'PegaFieldService',
  'PegaFieldMetadataService', 'PegaCaseService', 'PegaCaseMetadataService', 'PegaCaseSummaryService',
  'PegaCaseImageService', 'PegaCaseTemplateService', 'PegaCaseTemplateMetadataService',
  'PegaDocumentService', 'PegaDocumentMetadataService', 'PegaDocumentImageService',
  'PegaDocumentFieldService', 'PegaDocumentTemplateService', 'PegaDocumentTemplateMetadataService',
];

/** The names that MUST NOT be flagged (every one of them is REAL). */
const REAL_NAMES = ['PegaService', 'cast.ts', 'PegaContentExtractor.ts', 'utils.ts'];

/** The delivered report of one fixture (the verbatim copy). */
function reportOf(fixture: string): string {
  const raw = JSON.parse(fs.readFileSync(path.join(FIXTURES, fixture), 'utf8')) as { report?: string };
  return raw.report ?? '';
}

/** The first line that carries `needle` (empty when absent). */
function lineWith(text: string, needle: string): string {
  return text.split('\n').find((line) => line.includes(needle)) ?? '';
}

/** The invented-symbol label of one line (empty when the line carries none). */
function symbolLabelOf(line: string): string {
  const at = line.indexOf('[SYSTEM-CHECK UNVERIFIED — symbol(s) not found in workspace:');
  return at < 0 ? '' : line.slice(at);
}

describe('SA4E-445 UAT-7e010c33 — REPLAY of the live 7e010c33 report', () => {
  const raw = reportOf('sa4e-445-uat-7e010c33.delivered-report.json');
  const out = sanitizeReport(raw, REPO, SESSION).text;

  it('the fixture really carries the 17 invented services (the evidence is intact)', () => {
    const gapLine = lineWith(raw, 'GAP — Backend Pega module còn lại');
    for (const name of INVENTED_SERVICES) expect(gapLine).toContain(name);
    expect(INVENTED_SERVICES).toHaveLength(17);
  });

  it('the report is NOT delivered untouched any more (the defect is fixed)', () => {
    expect(out).not.toBe(raw);
    expect(sanitizeReport(raw, REPO, SESSION).downgraded).toBeGreaterThan(0);
  });

  it('the INVENTED services of the gap section are labelled', () => {
    const label = symbolLabelOf(lineWith(out, 'GAP — Backend Pega module còn lại'));
    expect(label).toContain('[SYSTEM-CHECK UNVERIFIED — symbol(s) not found in workspace:');
    expect(label).toContain('PegaContentService');
    expect(label).toContain('PegaSectionService');
    expect(label).toContain('PegaImageService');
    expect(label).toContain('PegaFieldService');
    expect(label).toContain('PegaFieldMetadataService');
    // the 12 remaining invented names are counted (the label shows 5 + the rest)
    expect(label).toContain('(+12 more)');
  });

  it('the REAL service of the same line is NOT flagged', () => {
    const label = symbolLabelOf(lineWith(out, 'GAP — Backend Pega module còn lại'));
    expect(label).not.toMatch(/\bPegaService\b/);
  });

  it('the INVENTED path glob is labelled with the path label', () => {
    const line = lineWith(out, 'GAP — Migrations SQL');
    expect(line).toContain('[SYSTEM-CHECK UNVERIFIED — path not found: db/migrations/**]');
  });

  it('the INVENTED bare file name (no :line) is labelled with the file label', () => {
    const line = lineWith(out, 'GAP — Utils');
    expect(line).toContain('[SYSTEM-CHECK UNVERIFIED — file not found: zod-version-guard.ts]');
  });

  it('NO real name is flagged (0 false positive)', () => {
    for (const name of REAL_NAMES) {
      expect(out).not.toContain(`file not found: ${name}`);
      expect(out).not.toContain(`path not found: ${name}`);
    }
    expect(symbolLabelOf(lineWith(out, 'GAP — Backend Pega module còn lại'))).not.toMatch(/\bPegaService\b/);
  });

  it('the gap lines are NEVER deleted (the report keeps its content)', () => {
    expect(out).toContain('## 3. Gaps (chưa kiểm tra)');
    expect(out).toContain('**GAP — Controllers, Routes, Middleware**');
    expect(out).not.toContain('[SYSTEM-CHECK REMOVED');
  });
});

describe('SA4E-445 UAT-7e010c33 — REPLAY of the live final-s445 report', () => {
  const raw = reportOf('sa4e-445-uat-final-s445.delivered-report.json');
  const out = sanitizeReport(raw, REPO, SESSION).text;

  it('the 4 INVENTED bare files of the tasks scope are labelled', () => {
    for (const name of ['getTaskByStatus.ts', 'getTaskByStatusIds.ts', 'getTaskList.ts', 'getTaskById.ts']) {
      expect(out).toContain(`[SYSTEM-CHECK UNVERIFIED — file not found: ${name}]`);
    }
  });

  it('the REAL finding stays VERBATIM (the :20-28 citation + the text)', () => {
    const realLine = lineWith(raw, '#658039');
    expect(realLine).toContain('WaitForText.ts:20-28');
    expect(out).toContain(realLine);
  });

  it('the scope rows that name REAL files are NOT flagged', () => {
    expect(out).not.toContain('file not found: WaitForText.ts');
    expect(out).not.toContain('file not found: ExprNodeEvaluator.ts');
    expect(out).not.toContain('file not found: simulator-activity.ts');
    expect(out).not.toContain('file not found: analyzer-flow.ts');
  });
});
