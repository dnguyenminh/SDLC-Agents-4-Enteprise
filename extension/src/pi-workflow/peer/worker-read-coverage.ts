/**
 * SA4E-445 FIX — the READ COVERAGE of one worker session.
 *
 * The evidence ledger records every read WITH its `start_line`/`end_line`, so
 * the host knows exactly which lines the worker already holds. Two features
 * need that map and neither had it:
 *
 *   1. the compaction digest could only name FILES (the worker re-read the
 *      same file 7.6× — UAT 2026-11-29, tab `5b3ef1f3`);
 *   2. the doom-loop guard compared the FULL `(tool,args)` key, so
 *      `file.ts:1-63` and `file.ts:64-188` were two different calls and no
 *      detector ever saw the re-read.
 *
 * This module is the single source of truth for "which lines are covered".
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { LedgerEntry } from './evidence-ledger';
import { loadLedger, existingFilesWithFoundTrue, buildReadFileRange } from './worker-read-coverage-ranges.js';

/**
 * ONE inclusive line range.
 */
export interface LineRange {
  start: number;
  end: number;
}

/** A file read range with its total line count. */
export interface ReadFileRange {
  path: string;
  ranges: LineRange[];
  totalLines: number;
}

/** Merge overlapping/adjacent ranges (sorted, non-overlapping). */
export function mergeRanges(ranges: readonly LineRange[]): LineRange[] {
  const sorted = ranges.filter((r) => r.end >= r.start).sort((a, b) => a.start - b.start);
  const out: LineRange[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end + 1) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
}

/** The gaps a file still has (within 1..totalLines; empty when totalLines is 0). */
export function missingRanges(covered: readonly LineRange[], totalLines: number): LineRange[] {
  const merged = mergeRanges(covered);
  const gaps: LineRange[] = [];
  let cursor = 1;
  for (const r of merged) {
    if (r.start > cursor) gaps.push({ start: cursor, end: r.start - 1 });
    cursor = Math.max(cursor, r.end + 1);
  }
  if (totalLines > 0 && cursor <= totalLines) gaps.push({ start: cursor, end: totalLines });
  return gaps;
}

/** True when every line of `target` is already inside `covered`. */
export function isFullyCovered(covered: readonly LineRange[], target: LineRange): boolean {
  const merged = mergeRanges(covered);
  return merged.some((r) => r.start <= target.start && r.end >= target.end);
}

/** The range actually returned for a requested range, clamped to file size. */
export function effectiveRange(range: LineRange, totalLines: number): LineRange | undefined {
  if (totalLines <= 0) return range;
  if (range.start > totalLines) return undefined;
  return { start: range.start, end: Math.min(range.end, totalLines) };
}

/** Clamp every range to the file size (drops ranges past the end). */
export function clampRanges(ranges: readonly LineRange[], totalLines: number): LineRange[] {
  const out: LineRange[] = [];
  for (const r of ranges) {
    const effective = effectiveRange(r, totalLines);
    if (effective) out.push(effective);
  }
  return out;
}

/** The read ranges of every file, keyed by the lower-cased path. */
export function coveredRangesByFile(entries: readonly LedgerEntry[], workspaceRoot?: string): Map<string, LineRange[]> {
  const map = new Map<string, LineRange[]>();
  for (const e of entries) {
    if (e.kind !== 'file-read' || !e.file) continue;
    const start = Number(e.lineStart ?? 1);
    const end = Number(e.lineEnd ?? 0);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    const last = end > 0 ? end : (workspaceRoot ? fileLineCount(workspaceRoot, e.file) : 0);
    if (last < start) continue;
    const key = e.file.toLowerCase();
    const list = map.get(key) ?? [];
    list.push({ start, end: last });
    map.set(key, list);
  }
  return map;
}

/** The number of lines of a file on disk (0 when it cannot be read or is empty). */
export function fileLineCount(workspaceRoot: string, file: string): number {
  try {
    const raw = fs.readFileSync(path.resolve(workspaceRoot, file), 'utf8');
    if (raw === '') return 0;
    const lines = raw.split('\n');
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    return lines.length;
  } catch {
    return 0;
  }
}

/**
 * SA4E-445 PHẦN 18 (P5) — 1 nguồn sự thật cho "worker đã đọc file nào + dải dòng thực tế".
 *
 * Trả về mảng [{ path, ranges, totalLines }] đã lọc:
 *   - found === true từ ledger entry
 *   - file tồn tại trên disk (clamp theo fileLineCount)
 *   - range clamp theo effectiveRange/clampRanges
 *
 * Cả 4 builder sau đây đều tái sử dụng hàm này:
 *   - verifiedReadFiles (worker-work-loop-merge.ts)
 *   - toolTraceLines (worker-work-loop-merge.ts)
 *   - filesRead (worker-compaction-block-sections.ts)
 *   - coverageLines (worker-compaction-block-sections.ts)
 */
export function verifiedReadFilesWithRanges(
  sessionId: string,
  workspaceRoot: string,
): ReadFileRange[] {
  const ledger = loadLedger(sessionId, workspaceRoot);
  const entries = ledger.entries;
  const map = coveredRangesByFile(entries, workspaceRoot);
  const existingFiles = existingFilesWithFoundTrue(entries, workspaceRoot);
  return readRangesFromLedger(entries, map, existingFiles, workspaceRoot);
}

/** Build the verified read-file ranges from the ledger map (SA4E-445 P5). */
function readRangesFromLedger(
  entries: readonly LedgerEntry[],
  map: Map<string, LineRange[]>,
  existingFiles: Set<string>,
  workspaceRoot: string,
): ReadFileRange[] {
  const out: ReadFileRange[] = [];
  for (const [key, ranges] of map.entries()) {
    const entry = entries.find(
      (e) => e.kind === 'file-read' && e.file && e.file.toLowerCase() === key,
    );
    if (!entry || entry.found !== true) continue;

    const ledgerPath = entry.file ?? key;
    if (!existingFiles.has(ledgerPath)) continue;

    const range = buildReadFileRange(ledgerPath, ranges, workspaceRoot);
    if (range) out.push(range);
  }
  return out;
}

/** One-line coverage description of a file ("read 1-186 (186 lines; missing: none)"). */
export function describeCoverage(file: string, covered: readonly LineRange[], totalLines: number): string {
  const merged = mergeRanges(covered);
  const read = merged.map((r) => `${r.start}-${r.end}`).join(', ') || 'nothing';
  const gaps = missingRanges(merged, totalLines);
  // SA4E-445 P2: when totalLines === 0 we do not know the file size ⇒ missing
  // is 'unknown', not 'none' ('none' means we verified every line exists).
  const missing = totalLines === 0 ? 'unknown' : (gaps.length ? gaps.map((r) => `${r.start}-${r.end}`).join(', ') : 'none');
  const size = totalLines > 0 ? `${totalLines} lines` : 'size unknown';
  return `${file} — read ${read} (${size}; missing: ${missing})`;
}