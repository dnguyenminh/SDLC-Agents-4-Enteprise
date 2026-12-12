/**
 * SA4E-445 P0-1 — the SHORTHAND-TOLERANT anchor match.
 *
 * WHY (LIVE EVIDENCE — the worker texts of 2026-12-03, recorded in
 * `documents/SA4E-445/evidence/tier1/bug-probe/p19-bug-probe2.out.txt`):
 * the worker quoted the REAL line 62 of `analyzer-declare.ts` as
 *
 *   `Object.keys(json).filter(py|px)`
 *
 * while the source reads
 *
 *   const props: string[] = Object.keys(json).filter(k => k.startsWith('py') || k.startsWith('px'));
 *
 * The literal anchor exists NOWHERE in the file ⇒ the host called the citation
 * FABRICATED ⇒ the REAL defect was downgraded (the same family as the
 * historical "JJ26 đánh trượt vì backtick viết tắt").
 *
 * THE RULE — the literal match stays the PRIMARY rule; this is the FALLBACK
 * and it runs ONLY when the literal anchor has ZERO hits in the file:
 * the cited LINE RANGE must hold the anchor's IDENTIFIER SEQUENCE in the same
 * order (an ordered subsequence over the identifiers of length >= 3, the JS
 * keywords excluded).
 *
 * The check exists to catch DRIFTED citations ⇒ the fallback stays narrow:
 *   - it NEVER looks outside the cited line range;
 *   - a quote that is literally present at ANOTHER line keeps the DRIFT path;
 *   - a quote whose identifiers are not a subsequence of the cited range stays
 *     FABRICATED (`foo(bar)` against `foo(baz)`).
 */

/** The JS/TS keywords that never carry evidence. */
const JS_KEYWORDS = new Set([
  'const', 'let', 'return', 'new', 'this', 'await', 'async', 'function',
  'class', 'if', 'else', 'for', 'while', 'typeof', 'instanceof', 'true',
  'false', 'null', 'undefined', 'static', 'public', 'private', 'protected',
  'readonly', 'extends', 'implements', 'interface', 'type', 'enum',
  'namespace', 'declare', 'import', 'export', 'from', 'default', 'get', 'set',
]);

/** The minimum length of an identifier that carries evidence. */
const MIN_IDENTIFIER = 3;

/** The identifiers of a code span (the keywords and the short names removed). */
export function identifiersOf(code: string): string[] {
  const out: string[] = [];
  for (const m of (code ?? '').matchAll(/[A-Za-z_$][A-Za-z0-9_$]*/g)) {
    const id = m[0];
    if (id.length < MIN_IDENTIFIER) continue;
    if (JS_KEYWORDS.has(id)) continue;
    out.push(id);
  }
  return out;
}

/** True when the anchor's identifiers appear in the text in the same order. */
export function isSubsequence(anchorIds: readonly string[], textIds: readonly string[]): boolean {
  if (anchorIds.length === 0) return false;
  let i = 0;
  for (const id of textIds) {
    if (id !== anchorIds[i]) continue;
    i++;
    if (i === anchorIds.length) return true;
  }
  return false;
}

/**
 * The shorthand verdict: the cited text holds the anchor's identifiers, in
 * order. An anchor WITHOUT an evidence identifier never matches (the literal
 * rule stays the only verdict for it).
 */
export function matchesShorthand(anchor: string, citedText: string): boolean {
  return isSubsequence(identifiersOf(anchor), identifiersOf(citedText));
}
