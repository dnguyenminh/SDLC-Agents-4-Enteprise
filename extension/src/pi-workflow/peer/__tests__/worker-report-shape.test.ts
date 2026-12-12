/**
 * SA4E-445 fix #1 — language-agnostic intent/report detection.
 *
 * Regression fixtures are the REAL UAT replies (2026-11-26):
 *   - tab 852623b9 — 26 paragraphs of Vietnamese narration, 0 citations:
 *     published as a "report" because the detector only knew English.
 *   - tab 8cae5559 — a real report (heading + 3 file:line citations) that must
 *     NOT be mistaken for chatter.
 */
import { describe, it, expect } from 'vitest';
import { isIntentOnly } from '../worker-intent-filter.js';
import { hasRealFindings, nextRoundSpecs } from '../delegation-rounds.js';
import {
  hasNegativeConclusion, hasStructuredFinding, isNarrativeOnly, stripCrossValidationBlock,
} from '../worker-report-shape.js';

/** The real reply of tab 852623b9 (abridged, verbatim paragraphs). */
const VI_NARRATION = [
  'Tôi sẽ bắt đầu phân tích vùng `backend/src` để tìm lỗ hổng bảo mật.',
  '',
  'Phạm vi là `backend/src`. Tôi sẽ liệt kê cấu trúc thư mục này.',
  '',
  'Backend là TypeScript/Hono. Tôi xem routes và cơ chế auth/config.',
  '',
  'Backend thực ra là Python FastAPI. Tôi cần xem kỹ cấu trúc `backend/src`.',
  '',
  'Có `secrets/` và nhiều `.env` file trong backend gốc, nhưng tôi chỉ xem `backend/src`. Tôi sẽ xem routes chính và config.',
  '',
  'Đây là backend MCP server. Tôi kiểm tra config loading và secrets handling.',
  '',
  'Tìm thấy điểm quan trọng — CRLF/host header validation. Đọc toàn bộ.',
  '',
  '[THINKING DIGEST → TempKB#tkb-17] Files: backend/src/EntraConfig/schema.ts',
  '',
  'Thư mục tồn tại. Tôi sẽ liệt kê lại bằng find để lấy tên chính xác.',
  '',
  'SQL uses parameterized queries (`?`, `$1`). Now kiểm tra auth middleware, JWT/cookie handling và admin routes.',
  '',
  'backend/src thực sự không có route/auth/SQL. Tôi xác nhận thêm và đọc config/index.ts để hiểu app thực sự làm gì.',
].join('\n');

/** The real reply of tab 8cae5559 (abridged, verbatim). */
const EN_REPORT = [
  '## Report',
  '',
  '**Confirmed finding (verified this session):**',
  '',
  '`backend/src/admin/routes/user.router.ts:10` — SQL LIKE injection — the GET `/` handler passes `req.query.search` directly into `svc.list`.',
  '',
  '**Confirmed as intended / not a bug:**',
  '',
  '- `backend/src/server/middleware/jwt-auth.ts:26` — DB errors fail closed (401) — correct.',
].join('\n');

describe('SA4E-445 fix #1 — worker report shape (language-agnostic)', () => {
  it('detects the REAL Vietnamese narration as intent-only (the UAT bug)', () => {
    expect(isNarrativeOnly(VI_NARRATION)).toBe(true);
    expect(isIntentOnly(VI_NARRATION)).toBe(true);
    expect(hasStructuredFinding(VI_NARRATION)).toBe(false);
    expect(hasRealFindings(VI_NARRATION)).toBe(false);
  });

  it('keeps a REAL report with heading + citations as findings', () => {
    expect(hasStructuredFinding(EN_REPORT)).toBe(true);
    expect(isNarrativeOnly(EN_REPORT)).toBe(false);
    expect(isIntentOnly(EN_REPORT)).toBe(false);
    expect(hasRealFindings(EN_REPORT)).toBe(true);
  });

  it('does not read a scope statement as a "nothing found" conclusion', () => {
    // "backend/src thực sự không có route/auth/SQL" — a (wrong) scope claim.
    expect(hasNegativeConclusion(VI_NARRATION)).toBe(false);
  });

  it('recognises an explicit "nothing found" conclusion in EN and VI', () => {
    expect(hasNegativeConclusion('No security issues found in backend/src.')).toBe(true);
    expect(hasNegativeConclusion('Không phát hiện lỗ hổng nào trong backend/src.')).toBe(true);
    expect(hasNegativeConclusion('nothing concrete to report')).toBe(true);
    expect(hasNegativeConclusion('found nothing')).toBe(true);
  });

  it('treats a bare "nothing found" reply as no findings (scope stays uncovered)', () => {
    const bare = 'Không phát hiện lỗ hổng nào trong backend/src.';
    expect(isNarrativeOnly(bare)).toBe(false);
    expect(hasRealFindings(bare)).toBe(false);
  });

  it('ignores the system-appended Temp-KB block when judging the shape', () => {
    const withNoise = `${VI_NARRATION}\n\n[TEMP-KB CROSS-VALIDATION: 55 compacted item(s)]\n- Recovered:\n  • code line`;
    expect(stripCrossValidationBlock(withNoise).trim()).toBe(VI_NARRATION.trim());
    expect(hasStructuredFinding(withNoise)).toBe(false);
    expect(isIntentOnly(withNoise)).toBe(true);
  });

  it('detects a long narration-only reply FAST (no catastrophic backtracking)', () => {
    // An open-ended extension group next to a greedy path group froze the
    // worker for 48 s on this input — the detector must stay linear.
    const noisy = Array.from({ length: 40 }, () => 'x'.repeat(100)).join('\n\n');
    const t0 = Date.now();
    expect(hasStructuredFinding(noisy)).toBe(false);
    expect(isNarrativeOnly(noisy)).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it('keeps a SHORT reply as a report (regression: the work loop must not replace it)', () => {
    // The full-suite regression: these one-paragraph replies were treated as
    // narration, so the work loop replaced the worker's own report with a
    // synthesis turn (peer-parallel / worker-continuation / auto-delegate).
    expect(isNarrativeOnly('auth service implemented')).toBe(false);
    expect(isIntentOnly('auth service implemented')).toBe(false);
    expect(hasRealFindings('auth service implemented')).toBe(true);
    expect(isNarrativeOnly('missing test for X')).toBe(false);
    expect(hasRealFindings('missing test for X')).toBe(true);
    expect(isNarrativeOnly('⚠️ Turn stopped by Circuit Breaker')).toBe(false);
  });

  it('keeps a 2-block short reply as a report (only 3+ blocks count as narration)', () => {
    const two = 'Tôi sẽ bắt đầu phân tích vùng backend/src.\n\nTôi kiểm tra routes và config.';
    expect(isNarrativeOnly(two)).toBe(false);
    expect(hasRealFindings(two)).toBe(true);
  });

  it('spawns a RETRY (not a verifier) for a narration-only worker — language-agnostic', () => {
    const next = nextRoundSpecs({
      round: 1,
      specs: [{ role: 'security-agent', title: 'security-agent → backend/src', task: 'review backend/src' }],
      results: [{ role: 'security-agent', tabId: 't1', status: 'fulfilled', output: VI_NARRATION, durationMs: 100 }],
    });
    expect(next).toHaveLength(1);
    expect(next[0]!.verifier).toBeUndefined();
    expect(next[0]!.title).toContain('(retry)');
  });

  it('spawns a VERIFIER for a real report', () => {
    const next = nextRoundSpecs({
      round: 1,
      specs: [{ role: 'security-agent', title: 'security-agent → backend/src', task: 'review backend/src' }],
      results: [{ role: 'security-agent', tabId: 't1', status: 'fulfilled', output: EN_REPORT, durationMs: 100 }],
    });
    expect(next).toHaveLength(1);
    expect(next[0]!.verifier).toBe(true);
  });
});
