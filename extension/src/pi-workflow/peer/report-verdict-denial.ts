/**
 * SA4E-451 — the DEFECT-DENIAL rule of a verifier verdict line.
 *
 * WHY A SEPARATE MODULE: the denial vocabulary is the ONE rule that decides
 * whether a `[CORRECTED]` line leaves a SURVIVING claim. It has its OWN
 * failure modes (a false positive silently DELETES a real finding; a false
 * negative keeps the bug class alive) ⇒ it is measured on its own, with its
 * own flip table, in `sa4e-451-denial-heuristic.test.ts`.
 *
 * THE CONTRACT (measured on the live r16 session):
 *   - a `[CORRECTED]` line that DENIES the defect ("…so no NaN/undefined bug",
 *     "read cleanly, return undefined gracefully, no null-safety defects")
 *     leaves NOTHING ⇒ the verifier confirmed nothing;
 *   - a `[CORRECTED]` line that AFFIRMS a real defect, or names a MISSING
 *     MECHANISM ("no error handling", "no bounds check"), leaves a SURVIVING
 *     claim ⇒ the finding stays mandatory.
 *
 * THE ORDER (it is the whole rule):
 *   1. split the line into clauses;
 *   2. if ANY clause affirms a defect or names a missing mechanism ⇒ the line
 *      is NOT a denial (the affirmation VETOES every denial template);
 *   3. otherwise the line is a denial when ANY clause denies the defect.
 */

/** The DEFECT nouns (the same family as `isZeroOrNegatedClaim`). */
const DEFECT_NOUN = 'bugs?|defects?|errors?|crash(?:es)?|regressions?|failures?|problems?|issues?|violations?|null-safety';

/** The MECHANISM words: "no <defect> <mechanism>" names a MISSING mechanism (a REAL defect). */
const MECHANISM_WORD = 'handling|path|guard|check|checks|checking|validation|coverage|branch|branches|case|cases|test|tests|message|messages|log|logging|telemetry|retry|timeout|fallback|rollback|trace|stack|context|boundary|limit|limits|prevention|detection|recovery|propagation|surfaced|reported|raised|emitted|mentioning|reporting|thrown|caught|handled|propagated|clamp|overflow|underflow';

/** The Vietnamese mechanism words. */
const VI_MECHANISM_WORD = 'xử\\s*lý|xử\\s*lí|kiểm\\s*tra|chặn|log|bắt|thông\\s*báo|ghi\\s*nhận|phát\\s*hiện';

/** A clause that AFFIRMS a real defect — it VETOES every denial template. */
const DEFECT_AFFIRMATION_RE = new RegExp(
  '(?:defect|bug|issue|problem|claim|finding|concern|fault)\\s+(?:is|are|remains)\\s+(?:still\\s+)?(?:real|true|valid|genuine|legitimate|confirmed|actual)\\b' +
  '|(?:defect|bug|issue|problem|claim|finding|concern|fault)\\s+(?:stands|persists|continues|holds)\\b' +
  '|(?:the|a|an)\\s+(?:real|actual|true|valid|genuine|legitimate|confirmed)\\s+(?:defect|bug|issue|problem|claim|finding|concern|fault)\\b' +
  '|(?:is|are|remains)\\s+(?:still\\s+)?(?:real|true|genuine|legitimate|confirmed|actual)\\b', 'i');

/** `no <defect>` — a denial, UNLESS a mechanism word follows (a missing mechanism is a defect). */
const NO_DEFECT_RE = new RegExp(
  `\\bno\\b(?!\\s+longer\\b)\\s+(?:[a-z0-9_/-]+\\s+){0,3}(?:${DEFECT_NOUN})\\b(?!\\s+(?:[a-z0-9_/-]+\\s+){0,2}(?:${MECHANISM_WORD})\\b)`, 'i');

/** `no evidence of a <defect>` — the same denial (the long-gap form). */
const NO_EVIDENCE_RE = new RegExp(
  `\\bno\\s+(?:evidence|proof|indication|sign|trace|symptoms?)\\s+of\\s+(?:any\\s+|a\\s+|the\\s+)?(?:[a-z0-9_/-]+\\s+){0,3}(?:${DEFECT_NOUN})\\b(?!\\s+(?:[a-z0-9_/-]+\\s+){0,2}(?:${MECHANISM_WORD})\\b)`, 'i');

/** `does not have a <defect>` — the same denial. */
const NO_DEFECT_HAVE_RE = new RegExp(
  `\\b(?:does|do|did)\\s+not\\s+(?:have|has|contain|exhibit|show|produce)\\s+(?:any\\s+|a\\s+|the\\s+)?(?:[a-z0-9_/-]+\\s+){0,2}(?:${DEFECT_NOUN})\\b(?!\\s+(?:[a-z0-9_/-]+\\s+){0,2}(?:${MECHANISM_WORD})\\b)`, 'i');

/** `no <mechanism>` — a MISSING mechanism: a REAL defect, never a denial. */
const NO_MECHANISM_RE = new RegExp(
  `\\bno\\b(?!\\s+longer\\b)\\s+(?:[a-z0-9_/-]+\\s+){0,3}(?:${MECHANISM_WORD})\\b`, 'i');

/** An explicit "it is fine" denial. */
const FINE_RE = /\b(?:cleanly|gracefully|safely)\b|\b(?:is|are|remains|looks|behaves|works?|runs?|reads?|reading|returns?|returned)\s+(?:clean|correct|safe|graceful|intact|unchanged|fine)\b|\bas\s+(?:intended|designed|specified)\b/i;

/** An explicit `never/cannot <verb>` denial. */
const NEVER_RE = /\b(?:never|cannot|can't)\s+(?:returns?|yields?|produces?|throws?|crashes?|fails?)\b/i;

/** A negation or a REQUIREMENT inside the clause — it turns the "fine" family off. */
const NEGATION_OR_REQUIREMENT_RE = /\b(?:not|never|cannot|can't|doesn't|does\s+not|isn't|is\s+not|without|should|must|shall|needs?\s+to|ought\s+to|expected\s+to|supposed\s+to|has\s+to|have\s+to)\b/i;

/** The VIETNAMESE denial family. */
const VI_DENIAL_RE = new RegExp(
  `không\\s+(?:có\\s+)?(?:bất\\s+kỳ\\s+)?lỗi(?!\\s+(?:${VI_MECHANISM_WORD})\\b)|không\\s+phải\\s+là\\s+(?:một\\s+)?lỗi|đúng\\s+như\\s+thiết\\s+kế`, 'i');

/** The clause boundaries of one verdict line. */
const CLAUSE_SPLIT_RE = /(?:\s*[,;—–]\s*|\s*\.\s+|\s+but\s+)/i;

/** True when the clause DENIES the defect (it leaves no surviving claim). */
function isDenialClause(clause: string): boolean {
  if (NO_DEFECT_RE.test(clause) || NO_EVIDENCE_RE.test(clause) || NO_DEFECT_HAVE_RE.test(clause)) return true;
  if (VI_DENIAL_RE.test(clause)) return true;
  if (NEVER_RE.test(clause)) return true;
  if (NEGATION_OR_REQUIREMENT_RE.test(clause)) return false;
  return FINE_RE.test(clause);
}

/** True when the clause leaves a surviving claim (an affirmation or a missing mechanism). */
function isClaimClause(clause: string): boolean {
  return DEFECT_AFFIRMATION_RE.test(clause) || NO_MECHANISM_RE.test(clause);
}

/**
 * True when the line DENIES a defect (it leaves no surviving finding).
 *
 * @param line - One verdict line of a verifier report
 */
export function isDefectDenial(line: string): boolean {
  const clauses = (line ?? '').split(CLAUSE_SPLIT_RE).map((c) => c.trim()).filter(Boolean);
  if (clauses.some(isClaimClause)) return false;
  return clauses.some(isDenialClause);
}
