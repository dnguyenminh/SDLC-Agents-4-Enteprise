/**
 * SA4E-450 (TA F2) — the BLOCKS of a finding text.
 *
 * WHY a separate module: the block splitter and the anchor scanner must agree
 * on WHERE a fenced code block starts and ends. Two parsers would drift apart
 * and a fenced quote would escape the drift check (the TA F2 false pass).
 *
 * THE MEASURED DEFECT (the live F-01 shape): the worker pasted
 *
 *   ```typescript
 *   const tokens = this.tokenize(expression);
 *
 *   if (tokens.length === 0) throw new Error('Empty expression');
 *   ```
 *
 * — a BLANK LINE inside the fence. The old splitter cut the block at every
 * blank line ⇒ the fence was broken in two ⇒ the first half carried no CLOSED
 * fence ⇒ the scanner fell back to the INLINE anchor of the prose ⇒ the
 * fabricated fenced code was never judged.
 *
 * THE RULE: a blank line splits a block ONLY when it is OUTSIDE a fenced
 * region. The fence scanner and this splitter share `source-matcher-fences.ts`.
 */
import { fencedLineIndexes } from './source-matcher-fences.js';

/**
 * Split a text into blocks (one finding per block).
 *
 * @param text - The finding text (a single finding or a whole worker report)
 * @returns The blocks, trimmed, without the empty ones
 */
export function splitBlocks(text: string): string[] {
  const lines = text.split('\n');
  const fenced = fencedLineIndexes(lines);
  const blocks: string[] = [];
  let current: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!fenced.has(i) && lines[i]!.trim() === '') {
      if (current.length > 0) blocks.push(current.join('\n'));
      current = [];
      continue;
    }
    current.push(lines[i]!);
  }
  if (current.length > 0) blocks.push(current.join('\n'));
  return blocks.map((b) => b.trim()).filter(Boolean);
}
