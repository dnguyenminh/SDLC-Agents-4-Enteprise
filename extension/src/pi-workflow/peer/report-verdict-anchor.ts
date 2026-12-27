/**
 * SA4E-451 — the UNANCHORED VERDICT rule.
 *
 * THE DEFECT (the live r17 report): a verdict tag [CONFIRMED] that carries NO
 * citation anchor in the gate's window (the line + the next 2 lines) is a claim
 * the report cannot back. Every deterministic pass of the sanitizer checks the
 * CONTENT of a claim (the file exists / the range holds the quote / the scope
 * verifies) — NONE of them checks the PRESENCE of the anchor ⇒ the tag survived
 * and the frozen I2 gate (c1) fired on the DELIVERED report.
 *
 * THE RULE: a verdict tag with no anchor in its window is DEMOTED to
 * [UNVERIFIED]. It is never deleted, never labelled "fabricated" and never
 * counted as a downgrade (the finding may be perfectly real — only its VERDICT
 * is unbacked).
 *
 * THE DETECTOR IS A MIRROR OF THE FROZEN GATE (scripts/scorecard/invariants.mjs):
 * the marker, the window and the anchor set are the gate's own. A mirror ⇒ the
 * rule demotes EXACTLY the lines the gate flags — never more (no false
 * demotion) and never less (the fix really works).
 */

/** The verdict tag of the FROZEN gate — CASE-INSENSITIVE (the gate uses /\[CONFIRMED\]/i). */
export const ANCHORED_VERDICT_TAG = /\[CONFIRMED\]/i;

/** The same tag for the replacement — EVERY occurrence of the line. */
export const ANCHORED_VERDICT_TAG_G = new RegExp(ANCHORED_VERDICT_TAG.source, 'gi');

/**
 * The citation anchor — an EXACT mirror of the frozen COLON_CITE_RE + PAREN_CITE_RE
 * (scripts/scorecard/invariants-citations.mjs:11,14).
 */
export const ANCHOR_CITATION_RE =
  /[A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+(?::\d+(?:[ \t]*[-–—][ \t]*\d+)?|[ \t]*[`'"]?[ \t]*\([ \t]*(?:dòng|dong|line)[ \t]*~?[ \t]*\d+(?:[ \t]*[-–—][ \t]*\d+)?[ \t]*\))/i;

/** The citation window of the gate (the line + the next 2 lines). */
export const ANCHOR_WINDOW = 2;

/** The demoted tag — the verdict is demoted, never deleted. */
export const ANCHORED_VERDICT_REPLACEMENT = '[UNVERIFIED]';

/** True when the window of the line holds NO citation anchor. */
export function windowHasNoAnchor(lines: readonly string[], index: number): boolean {
  const window = lines.slice(index, index + 1 + ANCHOR_WINDOW).join('\n');
  return !ANCHOR_CITATION_RE.test(window);
}

/** True when the line carries a verdict tag that has NO anchor in its window. */
export function isUnanchoredVerdict(lines: readonly string[], index: number): boolean {
  if (!ANCHORED_VERDICT_TAG.test(lines[index] ?? '')) return false;
  return windowHasNoAnchor(lines, index);
}

/**
 * SA4E-454 dot 8.5 Muc 6 + dot 8.5.2 Muc 4 — a NEGATED verdict tag is a
 * plain-language DENIAL, never a claim: "chưa đưa vào [CONFIRMED]" /
 * "not [CONFIRMED]" must NOT become "[UNVERIFIED]". The negation may sit 1–3
 * words before the tag (Vietnamese diacritics break `\b`, so the window is a
 * fixed 32 chars and the match anchors on separator/punctuation).
 */
const VERDICT_NEGATION_RE = /(?:^|[\s→(\[.,;:])(?:not|never|chưa|không)(?:\s+\S+){0,3}\s*$/i;

function demoteTag(tag: string, offset: number, line: string): string {
  const before = line.slice(Math.max(0, offset - 32), offset);
  return VERDICT_NEGATION_RE.test(before) ? tag : ANCHORED_VERDICT_REPLACEMENT;
}

/** The demoted line — every UNNEGATED tag of the line becomes [UNVERIFIED]. */
export function demoteUnanchoredVerdict(line: string): string {
  return line.replace(ANCHORED_VERDICT_TAG_G, demoteTag);
}

/**
 * SA4E-454 dot 8.7 — TRUE when EVERY verdict tag of the line sits inside a
 * negation window, i.e. the line is a plain-language DENIAL ("chưa đưa vào
 * [CONFIRMED]"), never a claim. The marker pass uses it to skip pure denials:
 * a denial is NOT a fabricated claim, so it must never be downgraded (the same
 * negation the anchor pass already honours — SA4E-450 claims stay strict).
 */
export function isNegatedVerdictLine(line: string): boolean {
  if (!ANCHORED_VERDICT_TAG.test(line)) return false;
  return demoteUnanchoredVerdict(line) === line; // nothing demoted ⇒ every tag negated
}

/** The pass: every UNANCHORED verdict tag of the text is demoted. */
export function demoteUnanchoredVerdicts(text: string): string {
  const lines = text.split('\n');
  return lines
    .map((line, i) => (isUnanchoredVerdict(lines, i) ? demoteUnanchoredVerdict(line) : line))
    .join('\n');
}
