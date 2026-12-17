/**
 * SA4E-445 FIX — the REPEATED-READ guard (path level, line-range aware).
 *
 * WHY (UAT 2026-11-29, tab `5b3ef1f3`): the doom-loop detectors compared the
 * FULL `(tool,args)` key (`file.ts:1-63` and `file.ts:64-188` were two
 * DIFFERENT calls) and `countOutcome` cleared every counter after a SUCCESS
 * (a worker that re-read a range 4× was never flagged).
 *
 * THE THREE RULES (all compare the EFFECTIVE range — the lines the worker
 * REALLY holds, never the range it merely asked for):
 *   1. the SAME effective range was read `MAX_IDENTICAL_READS` times;
 *   2. the requested range is FULLY covered by the lines already read —
 *      `MAX_COVERED_READS` times (SA4E-445 Vòng 6, Trụ cột 2);
 *   3. the requested range starts past the end of the file (the tool returned
 *      NOTHING) — repeated `MAX_IDENTICAL_READS` times.
 *
 * `read_code_block` CLAMPS the request to the file length SILENTLY, so
 * `read_code_block(users.ts, 1, 70)` on a 25-line file returns lines 1-25.
 *
 * The evidence ledger is the source of truth for the COVERAGE; it DEDUPES
 * identical ranges ⇒ the repeat COUNT comes from the guard's own counters.
 */
import type { LedgerEntry } from '../peer/evidence-ledger.js';
import { canonicalPath } from '../peer/worker-path-key.js';
import {
  clampRanges, effectiveRange, fileLineCount, isFullyCovered,
  mergeRanges, missingRanges, type LineRange,
} from '../peer/worker-read-coverage.js';
import type { GuardContext } from './repetitive-guard-context.js';
import { countCoveredRead as countCoveredReadInState } from './repetitive-guard-state.js';
import { markCoveredRead } from './repetitive-guard-covered-tracker.js';
import { consumeEvictedRead } from './evicted-reads-tracker.js';

/** The tools whose args carry a file path + a line range. */
const READ_TOOLS = new Set(['read', 'read_code_block']);

/** The same range read this many times → the worker is looping. */
export const MAX_IDENTICAL_READS = 3;

/**
 * SA4E-445 Vòng 6 (Trụ cột 2) — how many COVERED (subset) re-reads of ONE file
 * are tolerated before the guard trips (see `countCovered`).
 */
export const MAX_COVERED_READS = 3;

/** The trip message of an identical / fully covered re-read. */
export const REPEATED_READ_MESSAGE =
  'REPEATED_READ: You already read these exact lines — do NOT read them again. ' +
  'Use the lines you already have (or read ONLY the missing ranges named below) and move on.';

/** The trip message of a read that returns nothing (the range is past EOF). */
export const READ_THRASH_MESSAGE =
  'READ_THRASH: The lines you requested are past the end of this file — the call returned NOTHING. ' +
  'Read ONLY the ranges that exist (see below), then finish the review.';

/** The file + line range of one read call (undefined for other tools). */
interface ReadTarget {
  path: string;
  start: number;
  end: number;
}

/** Extract the read target of a tool call (path + inclusive line range). */
export function readTargetOf(toolName: string, args: unknown): ReadTarget | undefined {
  if (!READ_TOOLS.has(toolName)) return undefined;
  if (!args || typeof args !== 'object') return undefined;
  const a = args as Record<string, unknown>;
  const raw = a.file_path ?? a.path;
  if (typeof raw !== 'string' || raw.trim().length === 0) return undefined;
  const start = Number(a.start_line ?? a.startLine ?? a.line_start ?? 1);
  const end = Number(a.end_line ?? a.endLine ?? a.line_end ?? 0);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return undefined;
  // SA4E-445 PHẦN 12 (FF3): the canonical path shape (the ledger stores it).
  return { path: canonicalPath(raw), start, end };
}

/** The ledger entries of one file (the coverage the worker already holds). */
function priorReadsOf(entries: readonly LedgerEntry[], target: ReadTarget): LedgerEntry[] {
  const key = target.path.toLowerCase();
  return entries.filter((e) => e.kind === 'file-read' && (e.file ?? '').toLowerCase() === key);
}

/** The ranges the worker already read from that file. */
function rangesOf(entries: readonly LedgerEntry[], total: number): LineRange[] {
  const out: LineRange[] = [];
  for (const e of entries) {
    const start = Number(e.lineStart ?? 1);
    const end = Number(e.lineEnd ?? 0);
    // SA4E-445 PHẦN 12 (FF2): `end <= 0` means "until the end of the file".
    const last = end > 0 ? end : total;
    if (Number.isFinite(start) && Number.isFinite(last) && last >= start) out.push({ start, end: last });
  }
  return out;
}

/** The missing ranges of the file (the text that tells the worker what to read). */
function missingText(workspaceRoot: string, target: ReadTarget, ranges: readonly LineRange[]): string {
  const total = fileLineCount(workspaceRoot, target.path);
  const gaps = missingRanges(mergeRanges(ranges), total);
  // SA4E-445 P2: totalLines === 0 ⇒ the file size is unknown, not "nothing".
  if (total === 0) return 'unknown';
  if (!gaps.length) return 'nothing is missing';
  return gaps.map((g) => `${target.path}:${g.start}-${g.end}`).join(', ');
}

/** Count the reads of ONE effective range (the ledger dedupes them). */
function countIdentical(ctx: GuardContext, target: ReadTarget, effective: LineRange | undefined): number {
  const key = effective
    ? `${target.path.toLowerCase()}:${effective.start}-${effective.end}`
    : `${target.path.toLowerCase()}:void`;
  const seen = (ctx.state.readCounts.get(key) ?? 0) + 1;
  ctx.state.readCounts.set(key, seen);
  return seen;
}

/** The ranges the worker already holds for the file (clamped to its length). */
function coveredRanges(entries: readonly LedgerEntry[], target: ReadTarget, total: number): LineRange[] {
  const prior = priorReadsOf(entries, target);
  return clampRanges(rangesOf(prior, total), total);
}

/** Trip: the requested range is already covered by the live reads. */
function tripCoverage(
  ctx: GuardContext, toolName: string, target: ReadTarget, effective: LineRange, ranges: readonly LineRange[], covered: number,
): boolean {
  const missing = missingText(ctx.workspaceRoot ?? '', target, ranges);
  ctx.trip(toolName, `${REPEATED_READ_MESSAGE} ${target.path}:${effective.start}-${effective.end} is already in your context (read ${covered}×). Missing: ${missing}.`);
  return true;
}

/**
 * Count ONE covered re-read of the file.
 *
 * SA4E-445 Vòng 6 (Trụ cột 2): the counter is SESSION-SCOPED when the session
 * id is known (the production path) — the guard is re-created every turn, so a
 * per-turn counter would forget the previous turns (the guard would become a
 * pass-through). Without a session id the guard state keeps the counter.
 */
function countCovered(ctx: GuardContext, target: ReadTarget): number {
  if (ctx.sessionId) return markCoveredRead(ctx.sessionId, target.path);
  return countCoveredReadInState(ctx.state, target.path);
}

/** Trip when the worker re-reads lines it already has (per FILE counter). */
function checkCoverageTrip(
  ctx: GuardContext, toolName: string, target: ReadTarget, effective: LineRange, ranges: readonly LineRange[],
): boolean {
  const covered = countCovered(ctx, target);
  if (covered < MAX_COVERED_READS) return false;
  tripCoverage(ctx, toolName, target, effective, ranges, covered);
  return true;
}

/** Trip: the same range was read too many times (or the range is past EOF). */
function tripIdentical(
  ctx: GuardContext, toolName: string, target: ReadTarget, effective: LineRange | undefined, identical: number, total: number,
): boolean {
  if (!effective) {
    ctx.trip(toolName, `${READ_THRASH_MESSAGE} ${target.path} has ${total} line(s); the requested ${target.start}-${target.end} does not exist.`);
    return true;
  }
  ctx.trip(toolName, `${REPEATED_READ_MESSAGE} ${target.path}:${effective.start}-${effective.end} was read ${identical}×.`);
  return true;
}

/**
 * Trip when the worker re-reads lines it already has.
 *
 * SA4E-445 Part 18 — `priorEntries` is the ledger SNAPSHOT taken BEFORE this
 * result was recorded: a read must never be "covered" by itself.
 *
 * SA4E-445 Vòng 6 (Trụ cột 2) — a read past EOF returns NOTHING; SA4E-445 AA1
 * allows ONE recovery read after an eviction and it RETURNS BEFORE the covered
 * counter (it is not a loop); a covered SUB-SET read trips from the
 * `MAX_COVERED_READS`-th repetition.
 *
 * dot 8.6 Muc 1 — the recovery read is consumed BEFORE any counting: a
 * legitimate re-read of a range the compaction/eviction removed counts
 * neither as an identical nor as a covered repeat. Inside ONE epoch the loops
 * still trip exactly as before (the marker only exists after an eviction).
 */
export function tripOnRepeatedRead(
  ctx: GuardContext, toolName: string, args: unknown, failed: boolean,
  priorEntries?: readonly LedgerEntry[],
): boolean {
  if (failed || !ctx.ledger) return false;
  const target = readTargetOf(toolName, args);
  if (!target) return false;
  const total = fileLineCount(ctx.workspaceRoot ?? '', target.path);
  const effective = effectiveRange({ start: target.start, end: target.end }, total);
  if (effective && consumeEvictedRead(ctx.sessionId, target.path, effective)) return false;
  const identical = countIdentical(ctx, target, effective);
  if (identical >= MAX_IDENTICAL_READS) return tripIdentical(ctx, toolName, target, effective, identical, total);
  if (!effective) return false;
  if (identical >= 2) return false;
  const ranges = coveredRanges(priorEntries ?? ctx.ledger.entries, target, total);
  if (!ranges.length || !isFullyCovered(ranges, effective)) return false;
  return checkCoverageTrip(ctx, toolName, target, effective, ranges);
}
