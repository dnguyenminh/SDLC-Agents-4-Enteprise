/**
 * SA4E-445 K1 — incomplete summary with verified read files.
 *
 * Returns the incomplete synthesis format when the worker has verified reads
 * but no conclusions. This is used in finalizeResult as a last resort after
 * verified findings and thinking fallback have been considered.
 *
 * The format follows the blueprint (L4875-4877):
 *   [INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]
 *   FILES READ (verified on disk): <path1> (lines 1-58/58), <path2> (lines 1-42/42), … (N files)
 *
 * Uses the single source of truth for file + range information:
 *   verifiedReadFilesWithRanges + mergeRanges (from worker-read-coverage.ts).
 * NO FINDINGS: 0 is embedded in the string — the coordinator controls that
 * via JJ22+Q5 protocol sentinel, not this helper.
 *
 * @returns The incomplete summary string, or undefined if no verified reads exist.
 */
import { WorkerLoopState } from './worker-work-loop-types.js';
import type { WorkerLoopSessionContext } from './worker-work-loop-types.js';
import { verifiedReadFilesWithRanges } from './worker-read-coverage.js';
import { mergeRanges } from './worker-read-coverage.js';

const INCOMPLETE_SYNTHESIS_HEADER =
  '[INCOMPLETE SYNTHESIS — worker stopped before concluding; NOT verified clean]';

/** Format the verified read files for the incomplete summary (max 6 files per blueprint). */
function formatFilesRead(ranges: ReadFileRange[]): string {
  const fileEntries = ranges.slice(0, 6).map((r) => {
    const merged = mergeRanges(r.ranges);
    const first = merged[0];
    const startLine = first ? first.start : 1;
    const endLine = first ? first.end : r.totalLines;
    const total = r.totalLines;
    return `${r.path} (lines ${startLine}-${endLine}/${total})`;
  });
  return `${fileEntries.join(', ')} (${ranges.length} files)`;
}

interface ReadFileRange {
  path: string;
  ranges: { start: number; end: number }[];
  totalLines: number;
}

export function incompleteSummaryWithReadFiles(
  state: WorkerLoopState,
  sessionCtx?: WorkerLoopSessionContext,
): string | undefined {
  const { sessionId, workspaceRoot } = sessionCtx ?? {};
  if (!sessionId || !workspaceRoot) return undefined;

  // Single source of truth for file + range information
  const ranges = verifiedReadFilesWithRanges(sessionId, workspaceRoot);
  if (ranges.length === 0) return undefined;

  return `${INCOMPLETE_SYNTHESIS_HEADER}\nFILES READ (verified on disk): ${formatFilesRead(ranges)}`;
}