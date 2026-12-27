/**
 * SA4E-445 fix #6 — the worker REPORT PROTOCOL + the LANGUAGE POLICY.
 *
 * The protocol replaces a language-bound regex ("no findings" / "không phát
 * hiện lỗ hổng") with a contract: the worker ends its report with
 *
 *   FINDINGS: <n>
 *
 * so the system knows whether anything was found WITHOUT parsing prose and
 * WITHOUT knowing the language the worker wrote in.
 *
 * The regression that motivated it (UAT 2026-11-26, tab 852623b9): a worker
 * that narrated in VIETNAMESE produced 26 paragraphs of chatter with 0
 * citations, and the intent detector (English-only) never fired.
 *
 * SA4E-445 FIX #1 — TASK TYPE SUPPORT
 * Not all tasks are audit/review. For MEASUREMENT/COUNTING tasks (LOC, file
 * counts, metric collection), the worker MUST return actual data/JSON results
 * instead of being forced into the FINDINGS sentinel.
 */
import { describe, it, expect } from 'vitest';
import {
  findingsSignal, hasFindingsSentinel, buildWorkerReportProtocol, hasMeasurementData,
} from '../worker-report-protocol.js';
import {
  hasNegativeConclusion, hasStructuredFinding, isNarrativeOnly,
} from '../worker-report-shape.js';
import { isIntentOnly } from '../worker-intent-filter.js';
import { hasRealFindings } from '../delegation-rounds.js';

describe('SA4E-445 fix #6 — the FINDINGS sentinel (audit tasks)', () => {
  it('reads a plain count', () => {
    expect(findingsSignal('FINDINGS: 3', 'audit')).toBe('some');
    expect(findingsSignal('FINDINGS: 0', 'audit')).toBe('zero');
  });

  it('reads a count with a trailing word', () => {
    expect(findingsSignal('FINDINGS: 3 findings', 'audit')).toBe('some');
  });

  it('tolerates markdown decoration (bold / list / heading / code)', () => {
    expect(findingsSignal('**FINDINGS: 2**', 'audit')).toBe('some');
    expect(findingsSignal('- FINDINGS: 2', 'audit')).toBe('some');
    expect(findingsSignal('### FINDINGS: 2', 'audit')).toBe('some');
    expect(findingsSignal('**FINDINGS:** 2', 'audit')).toBe('some');
  });

  it('reads "none" as zero', () => {
    expect(findingsSignal('FINDINGS: none', 'audit')).toBe('zero');
    expect(findingsSignal('FINDINGS: 0 findings', 'audit')).toBe('zero');
  });

  it('does NOT match a prose sentence that mentions findings', () => {
    expect(findingsSignal('The findings: we found 3 bugs in auth', 'audit')).toBe('none');
    expect(findingsSignal('## FINDINGS', 'audit')).toBe('none');
    expect(findingsSignal('FINDINGS: several', 'audit')).toBe('none');
  });

  it('reports no sentinel for a reply without one', () => {
    expect(findingsSignal('backend/src/foo.ts:12 — crash', 'audit')).toBe('none');
    expect(hasFindingsSentinel('backend/src/foo.ts:12 — crash')).toBe(false);
  });
});

describe('SA4E-445 fix #6 — the sentinel is OPTIONAL for measurement tasks', () => {
  it('returns "none" when no sentinel present (measurement task returns JSON)', () => {
    const jsonReport = '{"files": 42, "totalLines": 12345, "byExtension": {"ts": 8000, "js": 4345}}';
    expect(findingsSignal(jsonReport, 'measurement')).toBe('none');
    expect(hasMeasurementData(jsonReport)).toBe(true);
  });

  it('returns "some" when sentinel present (measurement task also did audit)', () => {
    const mixedReport = 'Found 3 issues\nFINDINGS: 3';
    expect(findingsSignal(mixedReport, 'measurement')).toBe('some');
  });

  it('returns "zero" when sentinel says 0 (measurement task also did audit)', () => {
    const mixedReport = 'No issues found\nFINDINGS: 0';
    expect(findingsSignal(mixedReport, 'measurement')).toBe('zero');
  });

  it('detects markdown table as measurement data', () => {
    const tableReport = '| File | Lines |\n|------|-------|\n| a.ts | 100 |\n| b.ts | 200 |';
    expect(hasMeasurementData(tableReport)).toBe(true);
  });

  it('detects key-value metrics as measurement data', () => {
    const kvReport = 'totalFiles: 42\ntotalLines: 12345';
    expect(hasMeasurementData(kvReport)).toBe(true);
  });
});

describe('SA4E-445 fix #6 — the sentinel is OPTIONAL for synthesis tasks', () => {
  it('returns "none" when no sentinel present (synthesis task returns summary)', () => {
    const summary = '## Summary\n- Reviewed 5 files\n- Found 2 patterns\n- Recommendations: refactor X';
    expect(findingsSignal(summary, 'synthesis')).toBe('none');
  });
});

describe('SA4E-445 fix #6 — the sentinel decides, in ANY language', () => {
  /** A French report — the language the old regex could never handle. */
  const FR_REPORT = [
    'Analyse du module auth.',
    '',
    '**1. `backend/src/auth.ts:12` — le jeton expire sans vérification.**',
    '- Symptôme: une session reste active après expiration.',
    '',
    'FINDINGS: 1',
  ].join('\n');

  /** A Vietnamese "nothing found" report — the language that broke the detector. */
  const VI_EMPTY = [
    'Đã kiểm tra toàn bộ module auth.',
    '',
    'Không phát hiện lỗ hổng nào trong phạm vi được giao.',
    '',
    'FINDINGS: 0',
  ].join('\n');

  it('treats a report with FINDINGS: 1 as a structured finding', () => {
    expect(hasStructuredFinding(FR_REPORT)).toBe(true);
  });

  it('treats FINDINGS: 0 as a negative conclusion — no language needed', () => {
    expect(hasNegativeConclusion(VI_EMPTY)).toBe(true);
  });

  it('never treats a protocol reply as narration', () => {
    expect(isNarrativeOnly(VI_EMPTY)).toBe(false);
    expect(isIntentOnly(VI_EMPTY)).toBe(false);
  });

  it('reports "no real findings" for FINDINGS: 0 (the scope must be retried)', () => {
    expect(hasRealFindings(VI_EMPTY)).toBe(false);
  });

  it('reports "real findings" for FINDINGS: 1', () => {
    expect(hasRealFindings(FR_REPORT)).toBe(true);
  });

  it('still detects narration when NO sentinel is present (legacy worker)', () => {
    const narration = [
      'Đầu tiên tôi sẽ đọc file cấu hình.',
      'Tiếp theo tôi kiểm tra route đăng nhập.',
      'Sau đó tôi tìm chỗ gọi database.',
    ].join('\n\n');
    expect(isNarrativeOnly(narration)).toBe(true);
    expect(isIntentOnly(narration)).toBe(true);
    expect(hasRealFindings(narration)).toBe(false);
  });
});

describe('SA4E-445 fix #6 — the protocol varies by task type', () => {
  it('audit protocol names the exact line the worker must emit', () => {
    expect(buildWorkerReportProtocol('audit')).toContain('FINDINGS: <number>');
  });

  it('measurement protocol says sentinel is OPTIONAL', () => {
    expect(buildWorkerReportProtocol('measurement')).toContain('OPTIONAL');
    expect(buildWorkerReportProtocol('measurement')).toContain('measurement tasks');
  });

  it('synthesis protocol says sentinel is OPTIONAL', () => {
    expect(buildWorkerReportProtocol('synthesis')).toContain('OPTIONAL');
    expect(buildWorkerReportProtocol('synthesis')).toContain('synthesis tasks');
  });
});

describe('SA4E-445 fix #6 — the sentinel survives the Temp-KB block', () => {
  /** The system appends the cross-validation block AFTER the worker report. */
  const CV_BLOCK = [
    '[TEMP-KB CROSS-VALIDATION: 55 compacted item(s) (24 thinking, 31 evicted tool/turn)]',
    '- Recovered from Temp KB (compacted earlier):',
    '  • loadEntraConfig() fail-fasts when SSO_ENABLED=true',
  ].join('\n');

  const WORKER_REPORT = [
    'Đã kiểm tra toàn bộ module auth.',
    '',
    'Không phát hiện lỗ hổng nào trong phạm vi được giao.',
    '',
    'FINDINGS: 0',
  ].join('\n');

  it('reads the sentinel that precedes the Temp-KB block', () => {
    const text = `${WORKER_REPORT}\n\n${CV_BLOCK}`;
    expect(findingsSignal(text, 'audit')).toBe('zero');
    expect(hasNegativeConclusion(text)).toBe(true);
    expect(isNarrativeOnly(text)).toBe(false);
    expect(hasRealFindings(text)).toBe(false);
  });

  it('never mistakes the Temp-KB block for a sentinel', () => {
    expect(findingsSignal(CV_BLOCK, 'audit')).toBe('none');
  });
});
