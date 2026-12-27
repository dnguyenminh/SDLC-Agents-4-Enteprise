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
  /(?:e\.g\.?|i\.e\.?|for\s+example|such\s+as|example|sample|ví\s+dụ|\bvd\b|\bsay\b|\blike\b|\bsuppose\b|(?:^|[\s(,;:])(?:như|chẳng\s+hạn|kiểu\s+như)(?=[\s:'"`]))/i;

/** A run of backticked tokens separated ONLY by list separators (dot 8.2 Muc 3a). */
const EXAMPLE_LIST_TAIL_RE =
  /`[^`\n]*`(?:\s*(?:,|\/|\b(?:or|and|hoặc|và)\b)\s*`[^`\n]*`)*\s*(?:,|\/|\b(?:or|and|hoặc|và)\b)?\s*$/;

/** The boundaries that END an example-list clause (dot 8.2 Muc 3a). */
const LIST_CLAUSE_BOUNDARIES = ['\n', '. ', '; ', '|'];

/** The absence phrases that mark the NEXT token as MISSING (not required to exist). */
const ABSENCE_RE =
  /(?:^|[\s(,;:*])(?:without|missing|lacks?|no|thiếu|chưa\s+có|không\s+(?:có|cleanup\s+trong|gọi|dùng))\s+(?:a\s+|an\s+|any\s+|trong\s+)?$/i;

/** How far back an absence phrase may sit from the token (dot 8.2 Muc 3a). */
const ABSENCE_WINDOW = 36;

/**
 * CLOSE-FORM intros only — the loose words (`example`, `sample`, `like`,
 * `say`, `suppose`) are NOT here: they match inside paths (`sample.test.ts`)
 * and would swallow REAL evidence anchors (the Y6 replay). Used by the
 * example-list clause check and by the shared ANCHOR rule.
 */
export const EXAMPLE_INTRO_STRICT_RE =
  /(?:e\.g\.?|i\.e\.?|for\s+example|for\s+instance|such\s+as|ví\s+dụ|(?:^|[\s(,;:])(?:như|chẳng\s+hạn|kiểu\s+như)(?=[\s:'"`]))/i;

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

/** The start of the clause (line / sentence / table cell) containing position `at`. */
function clauseStart(text: string, at: number): number {
  let best = -1;
  for (const needle of LIST_CLAUSE_BOUNDARIES) {
    const idx = text.lastIndexOf(needle, at - 1);
    if (idx > best) best = idx;
  }
  return best;
}

/**
 * SA4E-454 dot 8.2 Muc 3a: the token CONTINUES a backticked example run that
 * started at an intro phrase in the SAME clause ("như `a`, `b`, `c`" — a far
 * list item sits outside the 40-char intro window but stays an example).
 */
export function hasExampleListIntro(text: string, at: number): boolean {
  const before = text.slice(0, at);
  if (!EXAMPLE_LIST_TAIL_RE.test(before)) return false;
  const cs = clauseStart(before, before.length);
  const clause = cs >= 0 ? before.slice(cs + 1) : before;
  // STRICT: the loose words match inside paths (`sample.test.ts`) — a list
  // item must be backed by a CLOSE-FORM intro in the clause.
  return EXAMPLE_INTRO_STRICT_RE.test(clause);
}

/** SA4E-454 dot 8.2 Muc 3a: the token is mentioned as MISSING right before. */
export function hasAbsenceMention(text: string, at: number): boolean {
  const raw = text.slice(Math.max(0, at - ABSENCE_WINDOW), at);
  return ABSENCE_RE.test(raw);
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
  // SA4E-454 dot 8.2 Muc 3a: far items of one example list + missing-symbol
  // mentions ("thiếu `afterEach`") are illustrations, never required symbols.
  if (hasExampleListIntro(text, start)) return true;
  if (hasAbsenceMention(text, start)) return true;
  return namedInLiteral(regions, text, symbol, start, start + match[0].length);
}
