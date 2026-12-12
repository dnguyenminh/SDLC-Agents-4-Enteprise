/**
 * SA4E-454 M2 (bits H3/H4) — the MERGED evidence of one session.
 *
 * The coordinator has no ledger of its own (its workers do), so BOTH downgrade
 * gates (the Execution Proof Gate and the Line-Coverage Gate) must read the
 * SESSION ledger PLUS every WORKER ledger (the same merge rule as
 * `getVerifiedPaths`, report-system-check-paths.ts). Fail-open: any error
 * yields an empty merge — a gate never throws into the sanitizer.
 */
import { loadLedger, type LedgerEntry } from './evidence-ledger.js';
import { fileLineCount, mergeRanges, type LineRange } from './worker-read-coverage.js';
import { readWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import { basenameOf, normalizePathKey } from './report-system-check-paths.js';

/** The tab ids whose ledgers belong to this session (its OWN id first). */
function ledgerSessionIds(sessionId: string, workspaceRoot: string): string[] {
  const ids = [sessionId];
  try {
    for (const e of readWorkerFindingsIndex(sessionId, workspaceRoot)) {
      if (typeof e.workerTabId === 'string' && e.workerTabId) ids.push(e.workerTabId);
    }
  } catch { /* fail-open: the session ledger alone */ }
  return ids;
}

/** EVERY ledger entry of the session + its workers (in order, fail-open). */
export function mergedLedgerEntries(sessionId: string, workspaceRoot: string): LedgerEntry[] {
  const out: LedgerEntry[] = [];
  for (const id of ledgerSessionIds(sessionId, workspaceRoot)) {
    try {
      out.push(...loadLedger(id, workspaceRoot).entries);
    } catch { /* one corrupt ledger must not kill the merge */ }
  }
  return out;
}

/** The command-exec entries of the session + its workers (execution order). */
export function mergedCommandEntries(sessionId: string, workspaceRoot: string): LedgerEntry[] {
  return mergedLedgerEntries(sessionId, workspaceRoot).filter((e) => e.kind === 'command-exec');
}

/** The merged coverage of ONE file: total covered lines (undefined = never read). */
export interface FileCoverage {
  /** The sum of the merged [start,end] ranges the ledgers recorded. */
  covered: number;
  /** The REAL line count of the file on disk (0 = unknown). */
  total: number;
}

/** The read ranges of EVERY file, keyed by the normalized path (fail-open). */
function readCoverageMap(sessionId: string, workspaceRoot: string): Map<string, LineRange[]> {
  const byFile = new Map<string, LineRange[]>();
  for (const e of mergedLedgerEntries(sessionId, workspaceRoot)) {
    if (e.kind !== 'file-read' || !e.file) continue;
    const k = normalizePathKey(e.file);
    const list = byFile.get(k) ?? [];
    list.push({ start: Number(e.lineStart ?? 1), end: Number(e.lineEnd ?? 0) });
    byFile.set(k, list);
  }
  return byFile;
}

/** The ranges of ONE file: the full key first, then the bare-name basename. */
function rangesForToken(byFile: ReadonlyMap<string, LineRange[]>, token: string): { key: string; ranges: LineRange[] } | undefined {
  const key = normalizePathKey(token);
  if (!key) return undefined;
  const direct = byFile.get(key);
  if (direct) return { key, ranges: direct };
  if (key.includes('/')) return undefined;
  for (const [k, v] of byFile) {
    if (basenameOf(k) === key) return { key: k, ranges: v };
  }
  return undefined;
}

/**
 * The coverage the ledgers record for ONE file token of a report line.
 * The full key matches first; a BARE name matches the basename of a ledger
 * path (the `cast.ts` ⇔ `e2e/src/cast.ts` rule of the path algebra).
 */
export function coverageForFile(sessionId: string, workspaceRoot: string, fileToken: string): FileCoverage | undefined {
  const byFile = readCoverageMap(sessionId, workspaceRoot);
  const hit = rangesForToken(byFile, fileToken);
  if (!hit) return { covered: 0, total: fileLineCount(workspaceRoot, normalizePathKey(fileToken)) };
  // `end <= 0` = a WHOLE-FILE read (FF2) — resolve it to the REAL line count
  // and clamp every range to the file (the JJ24 rule: past-the-end reads none).
  const total = fileLineCount(workspaceRoot, hit.key);
  const resolved = hit.ranges
    .map((r) => ({ start: r.start, end: r.end > 0 ? Math.min(r.end, total) : total }))
    .filter((r) => r.end >= r.start && r.end > 0);
  const covered = mergeRanges(resolved).reduce((sum, r) => sum + (r.end - r.start + 1), 0);
  return { covered, total };
}
