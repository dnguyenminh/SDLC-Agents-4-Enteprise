/**
 * SA4E-445 JJ24 — the FORMAT of a `read_code_block` result.
 *
 * WHY
 * A worker that read `HarnessFetcher.ts:1-90` (a 128-line file) got a BARE
 * code block: no line numbers and no hint that 38 more lines follow. It
 * counted the lines by hand, mis-cited the range four times and concluded
 * that `authHeader` / `username` / `password` were MISSING while they sat at
 * L91–L93 (UAT tab `87d428e6`).
 *
 * THE FIX (two halves, one content string)
 *   1. every returned line carries its REAL 1-based line number (`86: ...`);
 *      `JJ23` (`normalizeQuotedText`) strips the `^\s*\d+:\s?` prefix before a
 *      quoted snippet is compared with the source, so a quote copied straight
 *      out of a numbered read still matches the file;
 *   2. when the slice did NOT reach the end of the file, the LAST line is the
 *      EOF notice — the exact range that still follows.
 */

/** The notice appended when the slice did not reach the end of the file. */
export function eofNotice(to: number, totalLines: number): string {
  return `// [EOF NOT REACHED — lines ${to + 1}-${totalLines} follow; read them before claiming code is missing]`;
}

/** Every line of the slice with its REAL 1-based line number in the file. */
export function numberLines(lines: readonly string[], from: number): string[] {
  return lines.map((line, i) => `${from + i}: ${line}`);
}

/**
 * The content of a read: the numbered lines + the EOF notice (when the file
 * continues past the slice).
 *
 * @param lines - the lines really returned (the slice);
 * @param from - the 1-based number of the first returned line;
 * @param to - the 1-based number of the LAST returned line;
 * @param totalLines - the number of lines of the whole file.
 */
export function formatReadContent(
  lines: readonly string[], from: number, to: number, totalLines: number,
): string {
  const numbered = numberLines(lines, from);
  if (to < totalLines) numbered.push(eofNotice(to, totalLines));
  return numbered.join('\n');
}
