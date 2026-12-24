/**
 * heading-path — the markdown heading path of a chunk (SA4E-460, AC1.x `heading_path`).
 *
 * The path is derived from the REAL headings above the chunk (`# A > ## B`
 * becomes `A > B`). A text without markdown headings has an empty path — the
 * path is never fabricated. The `page` has NO equivalent in plain text: it
 * stays `null` unless the caller supplies it (a PDF/DOCX extractor).
 */

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const FENCE = /^\s*(```|~~~)/;
/** The separator of the levels in `heading_path`. */
export const HEADING_SEPARATOR = ' > ';

/**
 * The heading path in force at a character offset of the text.
 * @param text the (masked) source text
 * @param offset the start offset of the chunk inside `text`
 * @returns the path (`A > B`) or '' when no heading precedes the offset
 */
export function headingPathAt(text: string, offset: number): string {
  const stack: Array<{ level: number; title: string }> = [];
  let inFence = false;
  for (const line of text.slice(0, leadingHeadingsEnd(text, Math.max(0, offset))).split('\n')) {
    if (FENCE.test(line)) { inFence = !inFence; continue; }
    const match = inFence ? null : HEADING.exec(line);
    if (match) pushHeading(stack, match[1].length, match[2]);
  }
  return stack.map((item) => item.title).join(HEADING_SEPARATOR);
}

/** The end of the heading lines that OPEN the chunk (they belong to its own path). */
function leadingHeadingsEnd(text: string, offset: number): number {
  let end = offset;
  for (const line of text.slice(offset).split('\n')) {
    if (line.trim() !== '' && !HEADING.test(line)) break;
    end += line.length + 1;
  }
  return Math.min(end, text.length);
}

/** Push a heading — a heading of the same or a higher level closes the deeper ones. */
function pushHeading(stack: Array<{ level: number; title: string }>, level: number, title: string): void {
  while (stack.length > 0 && stack[stack.length - 1].level >= level) stack.pop();
  stack.push({ level, title });
}

/**
 * The start offsets of the chunk bodies inside the text, in order.
 * A body that cannot be located keeps the previous cursor (never throws).
 */
export function locateChunkOffsets(text: string, bodies: readonly string[]): number[] {
  const offsets: number[] = [];
  let cursor = 0;
  for (const body of bodies) {
    const found = text.indexOf(body, cursor);
    const start = found >= 0 ? found : cursor;
    offsets.push(start);
    cursor = start;
  }
  return offsets;
}
