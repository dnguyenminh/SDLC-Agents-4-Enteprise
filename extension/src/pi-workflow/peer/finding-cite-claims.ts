/**
 * SA4E-450 — the KIND of a citation: CLAIM (the subject) or REFERENCE.
 *
 * WHY (the escape that SA4E-450 must close): ONE block may carry SEVERAL
 * citations. The quoted code belongs to ONE of them (the CLAIM) ⇒ the other
 * ones are REFERENCES (a `Ghi chú:` note, a `See also:` pointer). A REFERENCE
 * is NEVER blamed: a real citation that merely mentions another file must not
 * be downgraded (AC-450-6 — the fail-safe side of the proof).
 *
 * The kind is read from the LABEL of the citation's OWN line
 * (`- **Đường dẫn:** …` ⇒ CLAIM, `- **Ghi chú:** …` ⇒ REFERENCE).
 * A label that is NOT recognised is a CLAIM (fail-closed: no citation is ever
 * skipped in silence — the escape of SA4E-450).
 */

/** The labels that mark a citation as a REFERENCE (never blamed). */
const REFERENCE_LABELS = [
  'ghi chú', 'xem thêm', 'tham khảo', 'liên quan',
  'note', 'see also', 'reference', 'related',
];

/** The labels that mark a citation as a CLAIM (the subject — may be blamed). */
const CLAIM_LABELS = [
  'đường dẫn', 'file/line', 'file', 'source', 'evidence', 'vị trí',
  'code', 'path', 'location', 'symbol', 'tệp', 'dòng',
];

/** The kind of a citation. */
export type CiteKind = 'claim' | 'reference';

/**
 * The LABEL of the line that carries the citation (the text before it).
 *
 * The label ends at the first `:` of that text — the separator between the
 * label and its value (`- **Đường dẫn:** …`). A line without a separator
 * carries its label up to the citation itself.
 */
function labelOf(head: string): string {
  const colon = head.indexOf(':');
  return (colon >= 0 ? head.slice(0, colon) : head).toLowerCase();
}

/** True when the label names a REFERENCE (a note that never owns an anchor). */
function isReferenceLabel(label: string): boolean {
  return REFERENCE_LABELS.some((l) => label.includes(l));
}

/** True when the label names a CLAIM (the subject of the finding). */
function isClaimLabel(label: string): boolean {
  return CLAIM_LABELS.some((l) => label.includes(l));
}

/**
 * The kind of the citation that follows `head` (the text before it).
 *
 * An unrecognised label is a CLAIM — the fail-closed rule of SA4E-450: no
 * citation may be skipped in silence.
 */
export function citeKindOf(head: string): CiteKind {
  const label = labelOf(head);
  if (isReferenceLabel(label)) return 'reference';
  if (isClaimLabel(label)) return 'claim';
  return 'claim';
}
