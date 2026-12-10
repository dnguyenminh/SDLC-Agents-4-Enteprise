/**
 * SA4E-450 — the REPORT helpers of the fail-safe suite.
 *
 * WHY a helper: the suite inspects the SANITIZED report (the in-band label,
 * the verdict heading). These helpers are the ONE definition of "the heading"
 * and "the labels" — a second copy would drift and hide a regression.
 *
 * SA4E-450 (TA F6): the heading index MUST be computed on the SANITIZED text
 * — the sanitizer can insert a line (the summary header) before the heading,
 * so an index taken from the original report points at the wrong line. The
 * helper therefore recognises the heading AFTER the downgrade too (the marker
 * reads `UNVERIFIED (system-check failed: …)` instead of `[CONFIRMED]`).
 */

/** The in-band note of the sanitizer (the canonical repo format). */
export const NOTE = '[SYSTEM-CHECK UNVERIFIED —';

/** A verdict-marker heading — before OR after the sanitizer rewrote the marker. */
const VERDICT_HEADING_RE = /^\s*#{1,6}\s.*(?:CONFIRMED|UNVERIFIED|CÓ THẬT|ĐÃ XÁC NHẬN)/i;

/** The index of the verdict-marker heading of a report. */
export function headingIndex(report: string): number {
  const lines = report.split('\n');
  const found = lines.findIndex((l) => VERDICT_HEADING_RE.test(l));
  return found >= 0 ? found : lines.findIndex((l) => l.includes('[CONFIRMED]'));
}

/** The lines that carry an in-band sanitizer note. */
export function notesOf(text: string): string[] {
  return text.split('\n').filter((l) => l.includes(NOTE));
}
