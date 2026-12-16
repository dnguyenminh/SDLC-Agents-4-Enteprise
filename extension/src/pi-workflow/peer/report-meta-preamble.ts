/**
 * SA4E-454 dot 8.5.1 Muc 3 — the META-PREAMBLE cutter of the sanitizer.
 *
 * LIVE EVIDENCE (`dfbfb54d`): the Vietnamese report opened with the model's
 * English meta-planning sentence — "I have enough verified data now. Let me
 * compose the final consolidated report in Vietnamese." — followed by `---`
 * and the real `# 📋 BÁO CÁO…` heading. The preamble is thinking leakage, not
 * report content.
 *
 * THE TRIGGER IS EXTRREMELY STRICT (all 3 must hold — 0% false positive):
 *   1. the report has ≥ 1 markdown heading BELOW the opening block;
 *   2. the pre-heading block (blank lines / `---` rules stripped) is 1–2 short
 *      lines (≤ 220 chars total) with NO citation, NO `#\d{5,}`, NO FINDING,
 *      NO bullet, NO table;
 *   3. the first content line matches the English meta-planning opener.
 * No match ⇒ the text is returned BYTE-EXACT.
 */

/** The English meta-planning openers (the ONLY lines this pass may cut). */
const META_PREAMBLE_RE =
  /^(?:I (?:have enough|now have)|Let me (?:now )?(?:compose|write|compile|summarize|present|draft)|Now (?:I will|let me) (?:compose|write)|Here is the final (?:consolidated )?report)/i;

/** REAL content markers the preamble must NOT contain. */
const CONTENT_RE = /(?:[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+:\d+|#\d{5,}|FINDING|(?:^|\n)\s*[-*]\s|(?:^|\n)\s*\|)/i;

/** The first markdown heading index (−1 when none). */
function firstHeadingIndex(lines: readonly string[]): number {
  for (let i = 0; i < lines.length; i++) {
    if (/^#{1,3}\s/.test(lines[i]!)) return i;
  }
  return -1;
}

/** The pre-heading content lines (blank lines and `---` rules stripped). */
function preambleLines(lines: readonly string[], heading: number): string[] {
  return lines.slice(0, heading).map((l) => l.trim()).filter((l) => l.length > 0 && !/^---+$/.test(l));
}

/**
 * Cut the English meta-preamble when ALL 3 strict conditions hold; otherwise
 * return the text byte-exact.
 */
export function stripMetaPreamble(text: string): string {
  if (!text) return text;
  const lines = text.split('\n');
  const heading = firstHeadingIndex(lines);
  if (heading <= 0) return text;
  const pre = preambleLines(lines, heading);
  if (pre.length < 1 || pre.length > 2) return text;
  if (pre.join(' ').length > 220) return text;
  if (CONTENT_RE.test(pre.join('\n'))) return text;
  if (!META_PREAMBLE_RE.test(pre[0]!)) return text;
  return lines.slice(heading).join('\n');
}