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
 */
import { describe, it, expect } from 'vitest';
import {
  findingsSignal, hasFindingsSentinel, WORKER_REPORT_PROTOCOL,
} from '../worker-report-protocol.js';
import {
  hasNegativeConclusion, hasStructuredFinding, isNarrativeOnly,
} from '../worker-report-shape.js';
import { isIntentOnly } from '../worker-intent-filter.js';
import { hasRealFindings } from '../delegation-rounds.js';

describe('SA4E-445 fix #6 — the FINDINGS sentinel', () => {
  it('reads a plain count', () => {
    expect(findingsSignal('FINDINGS: 3')).toBe('some');
    expect(findingsSignal('FINDINGS: 0')).toBe('zero');
  });

  it('reads a count with a trailing word', () => {
    expect(findingsSignal('FINDINGS: 3 findings')).toBe('some');
  });

  it('tolerates markdown decoration (bold / list / heading / code)', () => {
    expect(findingsSignal('**FINDINGS: 2**')).toBe('some');
    expect(findingsSignal('- FINDINGS: 2')).toBe('some');
    expect(findingsSignal('### FINDINGS: 2')).toBe('some');
    expect(findingsSignal('**FINDINGS:** 2')).toBe('some');
  });

  it('reads "none" as zero', () => {
    expect(findingsSignal('FINDINGS: none')).toBe('zero');
    expect(findingsSignal('FINDINGS: 0 findings')).toBe('zero');
  });

  it('does NOT match a prose sentence that mentions findings', () => {
    expect(findingsSignal('The findings: we found 3 bugs in auth')).toBe('none');
    expect(findingsSignal('## FINDINGS')).toBe('none');
    expect(findingsSignal('FINDINGS: several')).toBe('none');
  });

  it('reports no sentinel for a reply without one', () => {
    expect(findingsSignal('backend/src/foo.ts:12 — crash')).toBe('none');
    expect(hasFindingsSentinel('backend/src/foo.ts:12 — crash')).toBe(false);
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

describe('SA4E-445 fix #6 — the protocol is part of every worker prompt', () => {
  it('names the exact line the worker must emit', () => {
    expect(WORKER_REPORT_PROTOCOL).toContain('FINDINGS: <number>');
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
    expect(findingsSignal(text)).toBe('zero');
    expect(hasNegativeConclusion(text)).toBe(true);
    expect(isNarrativeOnly(text)).toBe(false);
    expect(hasRealFindings(text)).toBe(false);
  });

  it('never mistakes the Temp-KB block for a sentinel', () => {
    expect(findingsSignal(CV_BLOCK)).toBe('none');
  });
});
