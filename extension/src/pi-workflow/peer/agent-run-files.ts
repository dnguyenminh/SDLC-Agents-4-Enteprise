/**
 * SA4E-445 fix #7 — feed the files a worker actually READ into its agent run.
 *
 * The registry exposes `filesCovered` through `peer_agents` and the retry
 * brief lists them under "ALREADY CHECKED BY THE PREVIOUS ATTEMPT". Without a
 * producer the field would always be 0 and the retry brief would again be a
 * near-copy of the original (UAT 2026-11-27: 3104 → 3202 chars, same files
 * re-read, same death).
 *
 * Two sources, both cheap and fail-safe:
 *   - the worker's evidence ledger — the tool calls it REALLY made (the
 *     ledger is keyed by the worker TAB id, see adapter-session-turns.ts);
 *   - the file:line citations of its reply — what it really looked at.
 *
 * JJ27 fix:
 *   1. filesFromLedger only returns files with verified reads (found=true && contentHash exists)
 *   2. recordWorkerFiles only falls back to filesFromReply when ledger is empty
 *   3. Paths are canonicalized to relative POSIX and deduplicated (no bare name + full path duplicates)
 */
import { loadLedger } from './evidence-ledger.js';
import { extractCitations } from './finding-citations.js';
import { getAgentRuns } from './agent-runs.js';
import { canonicalPath } from './worker-path-key.js';

/** The files a worker read (from its evidence ledger) — ONLY verified reads. */
export function filesFromLedger(workerTabId: string, workspaceRoot: string): string[] {
  if (!workerTabId || !workspaceRoot) return [];
  try {
    const ledger = loadLedger(workerTabId, workspaceRoot);
    const files = new Set<string>();
    for (const entry of ledger.entries) {
      // JJ27: only keep verified file reads with contentHash (excludes ENOENT/failed reads)
      if (entry.kind === 'file-read' && entry.found === true && entry.file && entry.contentHash) {
        files.add(canonicalPath(entry.file));
      }
    }
    return [...files];
  } catch {
    return [];
  }
}

/** The files a worker cited in its reply (fallback when the ledger is empty). */
export function filesFromReply(reply: string): string[] {
  if (!reply) return [];
  try {
    return extractCitations(reply).files.map(canonicalPath);
  } catch {
    return [];
  }
}

/** Record the files a worker covered into its run (the retry narrows from it). */
export function recordWorkerFiles(
  runId: string | undefined,
  workerTabId: string,
  workspaceRoot: string,
  reply?: string,
): void {
  if (!runId) return;
  const ledgerFiles = filesFromLedger(workerTabId, workspaceRoot);
  // JJ27: only fallback to filesFromReply when ledger is empty
  const files = ledgerFiles.length > 0
    ? ledgerFiles
    : filesFromReply(reply ?? '');
  if (files.length === 0) return;
  getAgentRuns().recordFiles(runId, files);
}
