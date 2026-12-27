/**
 * SA4E-450 — the EVIDENCE ANCHORS of a finding (the code it quotes).
 *
 * TWO KINDS OF ANCHOR, and SA4E-450 makes the difference load-bearing:
 *   - the INLINE anchors: the backticked spans of the prose (`evaluateExpression`);
 *   - the FENCED anchors: the code the worker PASTED (``` … ```).
 *
 * WHY the split matters (the live r15 report, finding F-01): the prose only
 * mentioned the symbol `evaluateExpression` (which really exists at the cited
 * line) while the FENCED code (`this.tokenize(expression)`) exists NOWHERE.
 * The old union let the prose cancel the verdict of the pasted code ⇒ the
 * fabricated finding shipped as CONFIRMED. The fenced code is the evidence ⇒
 * it is judged on its own (see finding-line-content.ts).
 *
 * The module also strips the worker's own trailing `// L86` marker from the
 * pasted code (anchor-comment-strip.ts) — the marker is not part of the quote.
 */
import { stripTrailingComment } from './anchor-comment-strip.js';
// SA4E-454 dot 8.2 Muc 3a: ONE shared example-token rule (VN intros, example
// lists, absence mentions) with the citation parser — two rule sets drift.
// STRICT intro only: the loose words match inside paths (sample.test.ts).
import { hasExampleListIntro, hasAbsenceMention, EXAMPLE_INTRO_STRICT_RE } from './finding-citations-example.js';
import { fenceRegions } from './source-matcher-fences.js';

/** A quoted code span — the worker's own evidence. */
const BACKTICK_RE = /`([^`\n]{3,200})`/g;

/** An ellipsis stands for the omitted middle of a quote. */
const ELLIPSIS_RE = /\.\.\.|…/g;

/** Minimum length of an evidence anchor (short spans are too generic). */
const MIN_ANCHOR = 10;

/** A file-like span (a path) — never an evidence anchor. */
const FILE_LIKE = /\.(?:tsx|jsx|mjs|cjs|ts|js|json|md|py|go|java|rb|cs|sql|ya?ml|sh)$|[\/\\]/i;

/** The line-number prefix `read_code_block` prints (`23: for (…)`). */
const LINE_PREFIX_RE = /^\s*\d+:\s*/;

/** A comment / blank line is never executable evidence. */
const COMMENT_OR_BLANK_RE = /^\s*(?:$|\/\/|\/\*|\*|\*\/|#)/;

/**
 * The example-intro phrases that mark the NEXT backtick as an example.
 *
 * Only the CLOSE forms count (`e.g.`, `for example`, `such as`, `ví dụ`) —
 * a loose word like `example` would swallow the REAL evidence of the next
 * sentence (the fail-safe rule of this repo: a finding is NEVER downgraded).
 */
const EXAMPLE_INTRO_NEAR_RE = /(?:e\.g\.|for\s+example|such\s+as|ví\s+dụ)\s*,?\s*$/i;

/** How far back the example-intro phrase may sit from the backtick. */
const EXAMPLE_LOOKBACK = 20;

/** One anchor + the line of the text it was found on. */
export interface AnchorAt {
  /** The normalized anchor (the code the worker quoted). */
  anchor: string;
  /** The 0-based line index of the text. */
  line: number;
}

/** A span that is a path / file citation — never an evidence anchor. */
function isPathSpan(raw: string): boolean {
  return FILE_LIKE.test(raw) || /:\d/.test(raw);
}

/** Split a quote at its ellipsis — the longest half is the anchor. */
function anchorParts(raw: string): string[] {
  const parts = raw.split(ELLIPSIS_RE).map((p) => p.trim()).filter(Boolean);
  if (parts.length <= 1) return parts;
  return [parts.reduce((a, b) => (b.length > a.length ? b : a))];
}

/** Normalize an anchor: trim, drop trailing punctuation and call parens. */
function normalizeAnchor(part: string): string {
  return part.trim().replace(/[;,]+$/, '').trim().replace(/\(\)$/, '').trim();
}

/** True when the backticked span is an ILLUSTRATIVE example (not evidence). */
function isExampleSpan(text: string, at: number): boolean {
  // SA4E-454 dot 8.2 Muc 3a (Dogfood #3 F-29): the old 20-char EN-only
  // lookback let "như `javascriptCode`, `javaVersion`, …" become FABRICATED
  // evidence — the shared rules cover the VN intros, the far list items and
  // the absence mentions. STRICT close-form only (never `sample.test.ts`).
  if (EXAMPLE_INTRO_NEAR_RE.test(text.slice(Math.max(0, at - EXAMPLE_LOOKBACK), at))) return true;
  if (EXAMPLE_INTRO_STRICT_RE.test(text.slice(Math.max(0, at - 40), at))) return true;
  if (hasExampleListIntro(text, at)) return true;
  return hasAbsenceMention(text, at);
}

/** The INLINE anchors of the text (the backticked spans that are evidence). */
export function inlineAnchorsAt(text: string): AnchorAt[] {
  const out: AnchorAt[] = [];
  let offset = 0;
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    for (const m of line.matchAll(BACKTICK_RE)) {
      const raw = m[1]!.trim();
      if (isPathSpan(raw)) continue;
      if (isExampleSpan(text, offset + (m.index ?? 0))) continue;
      for (const part of anchorParts(raw)) {
        const anchor = normalizeAnchor(part);
        if (anchor.length >= MIN_ANCHOR) out.push({ anchor, line: i });
      }
    }
    offset += line.length + 1;
  }
  return out;
}

/** The anchor of ONE fenced line (the code without the worker's own marker). */
function fencedAnchorOf(line: string): string | undefined {
  const code = line.replace(LINE_PREFIX_RE, '').trim();
  const stripped = stripTrailingComment(code).trim();
  if (stripped.length < MIN_ANCHOR || COMMENT_OR_BLANK_RE.test(stripped)) return undefined;
  return normalizeAnchor(stripped);
}

/**
 * The FENCED anchors of the text (the code the worker pasted).
 *
 * SA4E-450 (TA F2) — an UNCLOSED fence (the report ends inside it) is an
 * evidence region too: the pasted code must be judged, never skipped.
 */
export function fencedAnchorsAt(text: string): AnchorAt[] {
  const out: AnchorAt[] = [];
  const lines = text.split('\n');
  for (const region of fenceRegions(lines)) {
    for (let i = region.start + 1; i < region.end; i++) {
      const anchor = fencedAnchorOf(lines[i]!);
      if (anchor) out.push({ anchor, line: i });
    }
  }
  return out;
}

/** The fenced anchors of the text (the code the worker pasted). */
export function fencedAnchors(text: string): string[] {
  return fencedAnchorsAt(text).map((a) => a.anchor);
}

/** The inline anchors of the text (the backticked spans that are evidence). */
export function inlineAnchors(text: string): string[] {
  return inlineAnchorsAt(text).map((a) => a.anchor);
}

/** Every evidence anchor the text quotes (the union of both kinds). */
export function anchorsOf(text: string): string[] {
  return [...new Set([...inlineAnchors(text), ...fencedAnchors(text)])];
}
