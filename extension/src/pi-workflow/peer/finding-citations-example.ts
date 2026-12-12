/**
 * SA4E-445 — the EXAMPLE-TOKEN rules of the citation parser.
 *
 * A worker report cites its evidence as `path/file.ts:12-20` and as
 * backticked symbols (`report.report`). A backticked token that only
 * ILLUSTRATES an example is NOT a citation: the worker writes a sample
 * identifier (`pxVal`) that exists nowhere in the repo, and verifying it
 * rejects the REAL finding around it.
 *
 * THE LOOKBACK (SA4E-445 vá 4, mục 3): the window is cut at the nearest LINE
 * or SENTENCE boundary (`\n`, `. `, `; `) — an intro phrase of the PREVIOUS
 * sentence is NOT an intro of the token. The dot of `e.g.` / `i.e.` is an
 * abbreviation, not a sentence boundary (the pinned replay
 * `Bare identifiers (e.g. \`pxVal\` without a dot)`).
 *
 * The word `input` marks an example ONLY when it sits right next to the
 * sample data (`input: {…}`, `input = "…"`, `input …`): the sentence
 * `Handles user input.` is a DESCRIPTION of the behaviour and must never
 * swallow the citation of the NEXT line.
 */

/** Intro phrases that mark the next backticked token as an illustrative example. */
export const EXAMPLE_INTRO_RE =
  /(?:e\.g\.?|i\.e\.?|for\s+example|such\s+as|example|sample|ví\s+dụ|\bvd\b|\bsay\b|\blike\b|\bsuppose\b)/i;

/** The `input` word — only when it sits right next to the sample data. */
export const EXAMPLE_INPUT_RE = /\binput\s*[:=({['"\s]*$/i;

/** How far back an example-intro phrase may sit from the token. */
export const EXAMPLE_WINDOW = 40;

/** The abbreviations whose dot is NOT a sentence boundary. */
const ABBREVIATION_DOT_RE = /\b(?:e\.g|i\.e|etc|vs|cf)\.$/i;

/** An object/JSON payload literal with quoted values — sample data, not code. */
const LITERAL_RE = /\{[^{}\n]*['"][^{}\n]*\}/g;

/** How close a payload literal must be to count as the token's own example. */
const LITERAL_NEAR = 200;

/** True when the dot at `idx` closes an abbreviation (not a sentence). */
function isAbbreviationDot(raw: string, idx: number): boolean {
  return ABBREVIATION_DOT_RE.test(raw.slice(0, idx + 1));
}

/** The index of the last REAL boundary of the raw lookback (-1 when none). */
function lastRealBoundary(raw: string): number {
  let best = -1;
  for (const needle of ['\n', '. ', '; ']) {
    let idx = raw.lastIndexOf(needle);
    while (idx >= 0) {
      if (needle !== '. ' || !isAbbreviationDot(raw, idx)) { best = Math.max(best, idx); break; }
      idx = raw.lastIndexOf(needle, idx - 1);
    }
  }
  return best;
}

/** The lookback window of the example-intro check (cut at the last boundary). */
function lookbackWindow(text: string, at: number): string {
  const raw = text.slice(Math.max(0, at - EXAMPLE_WINDOW), at);
  const boundary = lastRealBoundary(raw);
  return boundary >= 0 ? raw.slice(boundary + 1) : raw;
}

/** True when an example-intro phrase sits in the window right before the token. */
export function hasExampleIntro(text: string, at: number): boolean {
  const window = lookbackWindow(text, at);
  if (EXAMPLE_INTRO_RE.test(window)) return true;
  return EXAMPLE_INPUT_RE.test(window);
}

/** The ranges of the object/JSON payload literals in the text. */
export function literalRegions(text: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const m of text.matchAll(LITERAL_RE)) out.push([m.index, m.index + m[0].length]);
  return out;
}

/** Escape a symbol so it can be matched inside a RegExp. */
function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** True when the symbol text occurs in a payload literal next to the token. */
function namedInLiteral(regions: Array<[number, number]>, text: string, symbol: string, at: number, end: number): boolean {
  const word = new RegExp(`\\b${escapeRegExp(symbol)}\\b`);
  return regions.some(([a, b]) => b >= at - LITERAL_NEAR && a <= end && word.test(text.slice(a, b)));
}

/** True when a backticked token is an illustrative example, not a required symbol. */
export function isExampleToken(
  text: string, match: RegExpMatchArray, symbol: string, regions: Array<[number, number]>,
): boolean {
  const start = match.index ?? 0;
  if (hasExampleIntro(text, start)) return true;
  return namedInLiteral(regions, text, symbol, start, start + match[0].length);
}
