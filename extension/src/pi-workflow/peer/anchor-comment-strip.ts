/**
 * SA4E-450 — strip the TRAILING `//` comment of a line of code.
 *
 * WHY: the worker pastes the cited lines into a fenced block and adds its own
 * marker (`// L86-L87`). The marker is NOT part of the quoted code ⇒ the anchor
 * would never match the file ⇒ a REAL finding looked fabricated (the live
 * r15 report, finding F-01).
 *
 * The stripper is LITERAL-AWARE: a `//` inside a string ('…', "…", `…`) or
 * inside a regex literal is NOT a comment — `"http://127.0.0.1:48721"` must
 * survive intact (the URL is evidence, not a comment).
 */

/** The characters after which a `/` opens a REGEX literal (not a division). */
const REGEX_PRECEDERS = new Set([...'([{,=;:!?&|+-*%^~<>']);

/** The keywords after which a `/` opens a REGEX literal (not a division). */
const REGEX_KEYWORDS = new Set([
  'return', 'typeof', 'case', 'in', 'of', 'new', 'delete', 'void',
  'instanceof', 'do', 'else', 'yield', 'await',
]);

/** The end index (exclusive) of the string literal that starts at `i`. */
function endOfString(line: string, i: number): number {
  const quote = line[i];
  for (let j = i + 1; j < line.length; j++) {
    if (line[j] === '\\') { j++; continue; }
    if (line[j] === quote) return j + 1;
  }
  return line.length;
}

/**
 * The index OF the `]` that closes the regex character class that starts at `i`.
 *
 * The index OF the bracket (not the one after it) matters: the caller walks on
 * from it, so returning "one past" would SKIP the `/` that closes the regex
 * (`/[abc]/g` ⇒ the closing `/` was swallowed ⇒ the trailing comment of the
 * line was never found ⇒ a REAL finding looked fabricated).
 */
function endOfClass(line: string, i: number): number {
  for (let j = i + 1; j < line.length; j++) {
    if (line[j] === '\\') { j++; continue; }
    if (line[j] === ']') return j;
  }
  return line.length;
}

/** The end index (exclusive) of the regex literal that starts at `i`. */
function endOfRegex(line: string, i: number): number {
  for (let j = i + 1; j < line.length; j++) {
    if (line[j] === '\\') { j++; continue; }
    if (line[j] === '[') { j = endOfClass(line, j); continue; }
    if (line[j] === '/') return j + 1;
  }
  return line.length;
}

/** The end index (exclusive) of the block comment that starts at `i`. */
function endOfBlock(line: string, i: number): number {
  const at = line.indexOf('*/', i + 2);
  return at < 0 ? line.length : at + 2;
}

/** True when a `/` at this position opens a regex literal (not a division). */
function opensRegex(prev: string, word: string): boolean {
  if (prev === '') return true;
  if (REGEX_PRECEDERS.has(prev)) return true;
  return REGEX_KEYWORDS.has(word);
}

/** The index of the `//` that opens the trailing comment (-1 = no comment). */
function findCommentStart(line: string): number {
  let i = 0;
  let prev = '';
  let word = '';
  while (i < line.length) {
    const ch = line[i]!;
    if (ch === '/' && line[i + 1] === '/') return i;
    if (ch === '/' && line[i + 1] === '*') { i = endOfBlock(line, i); prev = ')'; word = ''; continue; }
    if (ch === '/' && opensRegex(prev, word)) { i = endOfRegex(line, i); prev = ')'; word = ''; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { i = endOfString(line, i); prev = ')'; word = ''; continue; }
    if (/\s/.test(ch)) { i++; continue; }
    prev = ch;
    word = /[A-Za-z_$]/.test(ch) ? word + ch : '';
    i++;
  }
  return -1;
}

/**
 * The line without its trailing `//` comment (the code itself is kept intact).
 *
 * A line that IS a comment (`// …`) is returned unchanged — the caller drops
 * it (a comment is never executable evidence).
 */
export function stripTrailingComment(line: string): string {
  const at = findCommentStart(line);
  if (at <= 0) return line;
  // `http://…` — the `//` of a URL is not a comment (it follows a `:`).
  if (line[at - 1] === ':') return line;
  return line.slice(0, at);
}
