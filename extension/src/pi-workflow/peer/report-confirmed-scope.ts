/**
 * SA4E-450 — the SCOPE of a verdict-marker heading.
 *
 * A report is a tree of markdown blocks. A heading that carries a verdict
 * (`### ✅ [CONFIRMED] BUG ĐÃ XÁC THỰC`) opens a SCOPE that runs until the
 * next heading of the SAME level or above.
 *
 * WHY the scope matters (the live r15 report): the four fabricated findings
 * F-01..F-04 sat under ONE `[CONFIRMED]` heading, separated by `---` rules.
 * The old pass verified only the FIRST block of the heading ⇒ F-02..F-04
 * were never checked at all. Every block of the scope must be verified.
 *
 * The blocks of a scope are separated by the horizontal rules (`---`, `***`,
 * `___`) and by the DEEPER headings (`#### …` inside a `### …` scope).
 */
import { hasVerdictMarker } from './report-verdict-marker.js';

/** A markdown heading + its level. */
const HEADING_RE = /^(#{1,6})\s/;

/** A horizontal rule (a block separator inside a scope). */
const RULE_RE = /^\s*(?:---+|\*\*\*+|___+)/;

/** One block inside a confirmed scope. */
export interface ScopeBlock {
  /** The first line of the block (inclusive). */
  start: number;
  /** The line after the block (exclusive). */
  end: number;
}

/** A verdict-marker heading + the blocks of its scope. */
export interface ConfirmedScope {
  /** The line of the verdict-marker heading. */
  heading: number;
  /** The level of that heading. */
  level: number;
  /** The line after the scope (exclusive). */
  end: number;
  /** The blocks of the scope. */
  blocks: ScopeBlock[];
}

/** The level of a heading line (0 = the line is not a heading). */
function headingLevel(line: string): number {
  const m = HEADING_RE.exec(line);
  return m ? m[1]!.length : 0;
}

/** The index of the next heading at the SAME level or above (the scope end). */
function scopeEnd(lines: readonly string[], from: number, level: number): number {
  for (let i = from + 1; i < lines.length; i++) {
    const lvl = headingLevel(lines[i]!);
    if (lvl > 0 && lvl <= level) return i;
  }
  return lines.length;
}

/** The blocks of a scope (split at the rules and at the deeper headings). */
function scopeBlocks(lines: readonly string[], from: number, to: number, level: number): ScopeBlock[] {
  const out: ScopeBlock[] = [];
  let start = from;
  for (let i = from; i < to; i++) {
    const isRule = RULE_RE.test(lines[i]!);
    const deeper = headingLevel(lines[i]!) > level;
    if (!isRule && !deeper) continue;
    out.push({ start, end: i });
    start = isRule ? i + 1 : i;
  }
  out.push({ start, end: to });
  return out.filter((b) => b.start < b.end);
}

/** Every confirmed scope of the report (a verdict-marker heading + its blocks). */
export function confirmedScopes(lines: readonly string[]): ConfirmedScope[] {
  const out: ConfirmedScope[] = [];
  for (let i = 0; i < lines.length; i++) {
    const level = headingLevel(lines[i]!);
    if (level === 0 || !hasVerdictMarker(lines[i]!)) continue;
    const end = scopeEnd(lines, i, level);
    out.push({ heading: i, level, end, blocks: scopeBlocks(lines, i, end, level) });
  }
  return out;
}
