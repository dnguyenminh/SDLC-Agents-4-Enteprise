/**
 * SA4E-450 (TA F2) — the FENCED REGIONS of a text.
 *
 * WHY a separate module: the block splitter (finding-block-split.ts) and the
 * anchor scanner (source-matcher-anchors.ts) must agree on WHERE a fence
 * starts and ends — two parsers would drift apart and a fenced quote would
 * escape the drift check (the TA F2 false pass).
 *
 * THE UNCLOSED FENCE: a fence that is never closed (the report ends inside
 * it) is STILL an evidence region. The old pairing only returned CLOSED
 * fences ⇒ the pasted code of an unclosed fence was never judged ⇒ a
 * fabricated quote escaped as CONFIRMED (fail-closed: it must be judged).
 */

/** A fenced region of a text. */
export interface FenceRegion {
  /** The line of the opening fence (inclusive). */
  start: number;
  /** The line of the closing fence (exclusive for an unclosed fence). */
  end: number;
}

/** A line that opens or closes a fenced code block. */
export function isFenceLine(line: string): boolean {
  return line.includes('```');
}

/**
 * Every fenced region of the text — an UNCLOSED fence at EOF is a region too.
 *
 * @param lines - The lines of the text
 */
export function fenceRegions(lines: readonly string[]): FenceRegion[] {
  const out: FenceRegion[] = [];
  let open = -1;
  for (let i = 0; i < lines.length; i++) {
    if (!isFenceLine(lines[i]!)) continue;
    if (open < 0) { open = i; continue; }
    out.push({ start: open, end: i });
    open = -1;
  }
  if (open >= 0) out.push({ start: open, end: lines.length });
  return out;
}

/** The line indexes that are INSIDE a fenced region (the fence lines included). */
export function fencedLineIndexes(lines: readonly string[]): Set<number> {
  const out = new Set<number>();
  for (const region of fenceRegions(lines)) {
    const end = region.end < lines.length ? region.end + 1 : region.end;
    for (let i = region.start; i < end; i++) out.add(i);
  }
  return out;
}
