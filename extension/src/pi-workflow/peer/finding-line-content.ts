/**
 * SA4E-445 fix #5 — LINE verification for worker findings.
 *
 * Two line-level questions the file-level check could not answer:
 *
 *  A. BOUNDS — a cited `file:12-20` is only real when the file has at least
 *     20 lines. (Catches "line 200-265 of a 36-line file".)
 *
 *  B. CONTENT — the cited line range must contain the evidence the finding
 *     quotes. UAT 2026-11-26 (6 worker tabs): every report that cited lines
 *     was WRONG — `indexer-http.ts:104-105` (the code is at 110),
 *     `indexer-http.ts:102-109` (112), `indexer-http.ts:111` (118),
 *     `withWorkbench.ts:41-43` (39). The file-level check only asked "does
 *     the file exist and is the line inside it?" → every drifted citation
 *     PASSED and reached the coordinator as a verified finding.
 *
 * The content verdict needs POSITIVE evidence on BOTH sides:
 *   - at least one quoted span exists in the file but NOT in the cited range;
 *   - NO quoted span exists inside the cited range.
 *
 * Fail-safe rules (a legitimate finding is NEVER downgraded):
 *   - a span that is nowhere in the file is INCONCLUSIVE (never a verdict);
 *   - a finding that claims an ABSENCE ("missing test for X") is SKIPPED —
 *     the cited line is then EXPECTED not to contain X;
 *   - one correctly anchored span keeps the citation supported.
 */
import * as fs from 'node:fs';
import { citesOf, type Range } from './finding-citations.js';
import { resolveCiteAbs } from './finding-cite-path.js';
import { anchorsOf, matchLines, readSource, type Source } from './source-matcher.js';
import { stripCrossValidationBlock } from './worker-report-shape.js';

/**
 * Absence claims — the cited line is EXPECTED to lack the claimed symbol.
 * Only used to SUPPRESS a check, never to trigger one.
 */
const ABSENCE_RE = new RegExp([
  '\\b(?:missing|lacks?|lacking|absent|untested|not tested|not covered|gap)\\b',
  '\\bno\\s+(?:test|tests|coverage|test\\s+case|test\\s+cases|assertion|assertions|check|checks|validation|error handling|guard)\\b',
  '\\b(?:thiếu|chưa\\s+(?:có|kiểm\\s+thử|được\\s+kiểm\\s+thử))\\b',
  '\\bkhông\\s+có\\s+(?:test|kiểm\\s+thử|coverage|phủ|assertion|check|validation)\\b',
].join('|'), 'i');

/** The bound check of one cited file. */
export interface BoundCheck {
  /** `path:end-line` — the citation that does not fit the file. */
  ref: string;
  /** False when the cited line is beyond the end of the file. */
  found: boolean;
}

/** The drift verdict of one cited file. */
export interface LineContentCheck {
  /** `path:start-end` — the citation that drifted. */
  ref: string;
  /** False when the cited range does not contain the quoted evidence. */
  found: boolean;
  /** Why it drifted (undefined = the citation is fine). */
  reason?: string;
}

/** Number of lines in a file (0 when unreadable; a trailing newline is not a line). */
function countLines(abs: string): number {
  try {
    const parts = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
    return parts.length;
  } catch { return 0; }
}

/** Max lines a single cited range may cover (a cited range must stay cheap). */
const MAX_RANGE_SPAN = 2000;

/** Every line number covered by the cited ranges (a huge range is clamped). */
function citedLines(ranges: Range[]): Set<number> {
  const out = new Set<number>();
  for (const r of ranges) {
    const end = Math.min(r.end, r.start + MAX_RANGE_SPAN);
    for (let n = r.start; n <= end; n++) out.add(n);
  }
  return out;
}

/** `104-105` / `84,108,120` — the citation label. */
function label(ranges: Range[]): string {
  return ranges.map((r) => (r.start === r.end ? `${r.start}` : `${r.start}-${r.end}`)).join(',');
}

/** Y6: a line that is blank or a comment (never executable evidence). */
function isCommentOrBlankLine(line: string): boolean {
  return /^\s*(?:$|\/\/|\/\*|\*|\*\/|#)/.test(line);
}

/** The raw lines of a file (empty when unreadable). */
function fileLines(abs: string): string[] {
  try { return fs.readFileSync(abs, 'utf8').split(/\r?\n/); } catch { return []; }
}

/** Y6: the reason a citation is fabricated (code exists nowhere / cited lines are comments). */
function fabricatedReason(anchors: string[], cited: Set<number>, lines: string[], totalHits: number): string | undefined {
  if (anchors.length === 0 || totalHits > 0) return undefined;
  if (cited.size > 0 && [...cited].every((n) => isCommentOrBlankLine(lines[n - 1] ?? ''))) {
    return `cited line(s) are comments/blank and do not contain \`${anchors[0]}\``;
  }
  return `quoted code \`${anchors[0]}\` does not exist anywhere in this file`;
}

/** The drift verdict of one cited file (undefined = the citation is supported). */
function findDrift(src: Source, anchors: string[], cited: Set<number>, lines: string[]): string | undefined {
  let anchored = 0;
  let totalHits = 0;
  let drifted: string | undefined;
  for (const anchor of anchors) {
    const hits = matchLines(src, anchor);
    if (hits.length === 0) continue;
    totalHits += hits.length;
    if (hits.some((h) => cited.has(h))) { anchored++; continue; }
    drifted ??= `the cited line(s) do not contain \`${anchor}\` (found at line(s) ${hits.join(', ')})`;
  }
  return anchored === 0 ? (fabricatedReason(anchors, cited, lines, totalHits) ?? drifted) : undefined;
}

/** The drift checks of ONE block (one finding). */
function checkBlock(block: string, root: string, siblings: readonly string[]): LineContentCheck[] {
  if (ABSENCE_RE.test(block)) return [];
  // SA4E-445 W3: a REFUTED block is a verifier rejecting a finding — the
  // cited lines from Round 1 legitimately don't contain the claimed evidence.
  if (/\bREFUTED\b/i.test(block)) return [];
  const anchors = anchorsOf(block);
  if (anchors.length === 0) return [];
  const out: LineContentCheck[] = [];
  for (const cite of citesOf(block)) {
    const abs = resolveCiteAbs(root, cite.rel, siblings);
    if (!abs) continue;
    const src = readSource(abs);
    if (!src) continue;
    const reason = findDrift(src, anchors, citedLines(cite.ranges), fileLines(abs));
    if (reason) out.push({ ref: `${cite.rel}:${label(cite.ranges)}`, found: false, reason });
  }
  return out;
}

/**
 * Check every cited line range against the evidence the finding quotes.
 *
 * The text is split into blocks (one finding per block) so a claim about a
 * missing test never suppresses — or is suppressed by — another finding.
 *
 * @param text - The finding text (a single finding or a whole worker report)
 * @param root - Workspace root (repo root)
 * @param siblings - The files that DID resolve (a bare name is disambiguated
 *   by their folder — SA4E-445 vá 4 (P2))
 */
export function checkLineContent(
  text: string, root: string, siblings: readonly string[] = [],
): LineContentCheck[] {
  const body = stripCrossValidationBlock(text ?? '');
  if (!body.trim()) return [];
  const blocks = body.split(/\n\s*\n+/).map((b) => b.trim()).filter(Boolean);
  return blocks.flatMap((b) => checkBlock(b, root, siblings));
}

/**
 * Line-aware bound checks: a cited `file:start-end` is only real when the
 * file has at least `end` lines.
 *
 * @param text - The finding text
 * @param root - Workspace root (repo root)
 * @param siblings - The files that DID resolve (a bare name is disambiguated
 *   by their folder — SA4E-445 vá 4 (P2))
 */
export function checkLineBounds(
  text: string, root: string, siblings: readonly string[] = [],
): BoundCheck[] {
  const out: BoundCheck[] = [];
  for (const cite of citesOf(text)) {
    const abs = resolveCiteAbs(root, cite.rel, siblings);
    if (!abs) continue;
    const end = Math.max(...cite.ranges.map((r) => r.end));
    out.push({ ref: `${cite.rel}:${end}`, found: countLines(abs) >= end });
  }
  return out;
}
