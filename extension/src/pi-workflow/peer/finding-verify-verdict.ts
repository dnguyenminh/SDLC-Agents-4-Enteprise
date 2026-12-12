/**
 * SA4E-445 vá 4 (P1) + SA4E-451 — the REFUTED verdict of a worker / verifier
 * report — THE ONE shared verdict rule.
 *
 * THE MEASURED DEFECTS:
 *   1. the old rule demanded the sentinel `FINDINGS: 0` ⇒ a verifier that
 *      refuted a FABRICATED file but ended with `FINDINGS: 1` was never
 *      REFUTED — the host stamped the citation UNVERIFIED (`verified: false`)
 *      and the scope never reached the REFUTED state;
 *   2. the verdict tokens were matched CASE-INSENSITIVELY ⇒ the prose
 *      "I confirmed via read_code_block" flipped a REFUTED report to VERIFIED;
 *   3. SA4E-451 — a CORRECTED line cancelled the REFUTED verdict even when
 *      the correction was a DENIAL ("…so no NaN/undefined bug") ⇒ a verifier
 *      that confirmed NOTHING was published as a VERIFIED (mandatory) finding.
 *
 * THE RULE: the verdict words are the UPPERCASE tokens of the report (the
 * prose is not a verdict), and a report is REFUTED when it says REFUTED and
 * leaves NO surviving claim — a CONFIRMED claim always survives, a CORRECTED
 * claim survives only when it is NOT a denial of the defect.
 *
 * WHY A SEPARATE MODULE: the verdict is ONE rule shared by the citation
 * verification AND the scope status (two consumers, one implementation).
 */
import { declaredFindingsCount } from './worker-report-protocol.js';
import { isDefectDenial } from './report-verdict-marker.js';

/** A verdict line carries one of the UPPERCASE verdict tokens. */
const VERDICT_LINE_RE = /\b(CONFIRMED|REFUTED|CORRECTED)\b/;
/** The CONFIRMED token (uppercase). */
const CONFIRMED_RE = /\bCONFIRMED\b/;
/** The REFUTED token (uppercase). */
const REFUTED_RE = /\bREFUTED\b/;
/** The CORRECTED token (uppercase). */
const CORRECTED_RE = /\bCORRECTED\b/;

/** The verdict analysis of one report body. */
export interface VerdictAnalysis {
  /** The CONFIRMED verdict lines. */
  confirmed: number;
  /** The REFUTED verdict lines. */
  refuted: number;
  /** The CORRECTED verdict lines that are NOT denials (the surviving ones). */
  corrected: number;
  /** The claims that SURVIVE the verdict (CONFIRMED + surviving CORRECTED). */
  surviving: number;
  /** True when the report REFUTES every claim (NO surviving claim). */
  refutedScope: boolean;
}

/**
 * The verdict analysis of one report body — THE ONE verdict rule.
 *
 * SA4E-451 (the live E2E `preuat-qwen16k-r16`, the worker row #656668): the
 * body carried CONFIRMED=0 · REFUTED=3 · CORRECTED=2 and BOTH corrected lines
 * were denials ("…so no NaN/undefined bug", "…read cleanly, return undefined
 * gracefully, no null-safety defects") ⇒ 0 surviving claims ⇒ the scope is
 * REFUTED (the verifier confirmed NOTHING).
 *
 * The bug 3b contract (SA4E-445) is preserved: `Finding 1: [CORRECTED] at
 * a.ts:10` + `Finding 2: [REFUTED]` carries NO denial ⇒ 1 surviving claim ⇒
 * the scope stays VERIFIED (the corrected finding survives).
 *
 * @param text - The worker / verifier report
 */
export function analyzeVerdict(text: string): VerdictAnalysis {
  const lines = (text ?? '').split(/\r?\n/).filter((l) => VERDICT_LINE_RE.test(l));
  const confirmed = lines.filter((l) => CONFIRMED_RE.test(l)).length;
  const refuted = lines.filter((l) => REFUTED_RE.test(l)).length;
  const corrected = lines.filter((l) => CORRECTED_RE.test(l) && !isDefectDenial(l)).length;
  const surviving = confirmed + corrected;
  return { confirmed, refuted, corrected, surviving, refutedScope: refuted > 0 && surviving === 0 };
}

/**
 * True when the report REFUTES EVERY claim (no surviving finding).
 *
 * @param text - The worker / verifier report
 */
export function isRefutedReport(text: string): boolean {
  return analyzeVerdict(text).refutedScope;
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
