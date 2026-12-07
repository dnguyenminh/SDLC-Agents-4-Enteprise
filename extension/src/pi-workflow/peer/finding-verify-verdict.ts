/**
 * SA4E-445 vá 4 (P1) — the REFUTED verdict of a worker / verifier report.
 *
 * THE MEASURED DEFECTS:
 *   1. the old rule demanded the sentinel `FINDINGS: 0` ⇒ a verifier that
 *      refuted a FABRICATED file but ended with `FINDINGS: 1` was never
 *      REFUTED — the host stamped the citation UNVERIFIED (`verified: false`)
 *      and the scope never reached the REFUTED state;
 *   2. the verdict tokens were matched CASE-INSENSITIVELY ⇒ the prose
 *      "I confirmed via read_code_block" flipped a REFUTED report to VERIFIED.
 *
 * THE RULE: the verdict words are the UPPERCASE tokens of the report (the
 * prose is not a verdict), and a report is REFUTED when it says REFUTED and
 * says neither CONFIRMED nor CORRECTED.
 *
 * WHY A SEPARATE MODULE: the verdict is ONE rule shared by the citation
 * verification and the scope status (two consumers, one implementation).
 */
import { declaredFindingsCount } from './worker-report-protocol.js';

/** The REFUTED token (uppercase). */
const REFUTED_RE = /\bREFUTED\b/;
/** The CONFIRMED / CORRECTED tokens (uppercase) — they cancel the refutation. */
const CONFIRMED_RE = /\b(?:CONFIRMED|CORRECTED)\b/;

/**
 * True when the report REFUTES (an uppercase REFUTED, no CONFIRMED/CORRECTED).
 *
 * @param text - The worker / verifier report
 */
export function isRefutedReport(text: string): boolean {
  if (!REFUTED_RE.test(text)) return false;
  return !CONFIRMED_RE.test(text);
}

/**
 * True when the report declares ZERO defects.
 *
 * A refutation is NOT a "no findings" report: the worker declared a finding
 * and the verifier rejected it.
 *
 * SA4E-445 — the sentinel is ONE source of truth.
 *
 * THE LIVE DEFECT (E2E run #5 `4aff80cd`, the real report
 * `findings/qa-agent-…-r1-9c73ab0c.md`): the report STARTS with `FINDINGS: 0`
 * (the model's own preamble), lists 23 findings and ENDS with `FINDINGS: 15`.
 * The old rule (`/\bFINDINGS:\s*0\b/i` — ANY line) matched the FIRST line ⇒
 * the report was declared a NO-FINDINGS report ⇒ the index row carried
 * `[SYSTEM-CHECK NO-FINDINGS — worker reported 0 defects]` while `declaredCount`
 * was 15 — a CONTRADICTORY label (the opposite of the truth).
 *
 * `declaredFindingsCount` reads the LAST usable sentinel (the protocol puts it
 * at the end) ⇒ ONE source of truth for `declaredCount` AND `noFindings`.
 *
 * @param text - The worker / verifier report
 */
export function declaresNoFindings(text: string): boolean {
  if (isRefutedReport(text)) return false;
  return declaredFindingsCount(text) === 0;
}
