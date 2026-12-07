/**
 * SA4E-445 / B6 — the inconclusive report never contradicts its own score.
 *
 * BEFORE the fix: a failed detection run returned `{ score: 0, pass: true }` —
 * a score of 0 is below every threshold, so `pass: true` was a lie.
 *
 * AFTER the fix: `pass` follows the configured fail-open policy:
 *   - fail-open OFF (default): the gate FAILS (`pass: false`);
 *   - fail-open ON: the gate does not block (`pass: true`) and the message
 *     marks the run as INCONCLUSIVE.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { buildInconclusiveReport, determinePassFail } from '../slash/report.generator';

afterEach(() => { delete process.env.QUALITY_GATE_FAIL_OPEN; });

describe('SA4E-445 / B6 — the inconclusive report is consistent with its score', () => {
  it('FAILS the gate when fail-open is disabled (the default)', () => {
    const report = buildInconclusiveReport('static', 0.8, undefined, 'the scanner crashed');
    expect(report.score).toBe(0);
    expect(report.pass).toBe(false);
    expect(report.message).not.toContain('fail-open');
  });

  it('passes ONLY when fail-open is enabled — and says the run was inconclusive', () => {
    process.env.QUALITY_GATE_FAIL_OPEN = 'true';
    const report = buildInconclusiveReport('static', 0.8, undefined, 'the scanner crashed');
    expect(report.pass).toBe(true);
    expect(report.message).toContain('inconclusive');
    expect(report.message).toContain('the scanner crashed');
  });

  it('determinePassFail(0) fails without fail-open and passes with it', () => {
    expect(determinePassFail(0, 0.8, false)).toBe(false);
    expect(determinePassFail(0, 0.8, true)).toBe(true);
  });

  it('a real score still decides the gate (the fix did not change the happy path)', () => {
    expect(determinePassFail(0.9, 0.8, false)).toBe(true);
    expect(determinePassFail(0.5, 0.8, false)).toBe(false);
  });
});
