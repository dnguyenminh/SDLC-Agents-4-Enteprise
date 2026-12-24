/**
 * The candidate scan helpers of the dead-letter re-queue — SA4E-468.
 * Split out of `PendingTaskRepositoryRequeueRows.ts` (200-line gate).
 */
import { TaskStatus } from './models.js';
import { decideDeadLetter } from './dead-letter.js';
import type {
  FailedCandidate, RequeueCandidateOptions, RequeueCandidateWindow,
} from './PendingTaskRepositoryRequeueRows.js';
/** The SQL filter + params of the candidate scan (marker column and task types are optional). */
export function buildCandidateFilter(
  options: RequeueCandidateOptions, hasMarker: boolean,
): { clauses: string; params: unknown[] } {
  const types = options.taskTypes ?? [];
  const typeClause = types.length > 0 ? `AND task_type IN (${types.map(() => '?').join(', ')})` : '';
  return {
    clauses: `${hasMarker ? 'AND dead_lettered_at IS NULL' : ''} ${typeClause}`,
    params: [TaskStatus.FAILED, options.projectScope, ...types],
  };
}
/** The running totals of one candidate scan. */
export interface ScanState {
  candidates: FailedCandidate[];
  byClass: Record<string, number>;
  scanned: number;
  skippedContextOverflow: number;
}
/** Classify one scanned chunk: overflow rows wait for the explicit re-queue, the rest become candidates up to the limit. */
export function classifyChunk(chunk: FailedCandidate[], state: ScanState, options: RequeueCandidateOptions): void {
  for (const candidate of chunk) {
    const decision = decideDeadLetter(candidate.error);
    if (decision.action === 'requeue_after_fix' && !options.allowContextOverflow) {
      state.skippedContextOverflow += 1;
      continue;
    }
    state.byClass[decision.errorClass] = (state.byClass[decision.errorClass] ?? 0) + 1;
    state.candidates.push(candidate);
    if (state.candidates.length >= options.limit) break;
  }
}
/** The window report of a finished scan. */
export function toWindow(state: ScanState, limit: number, scanCap: number): RequeueCandidateWindow {
  return {
    scanned: state.scanned,
    actionable: state.candidates.length,
    skippedContextOverflow: state.skippedContextOverflow,
    scanTruncated: state.scanned >= scanCap && state.candidates.length < limit,
    byClass: state.byClass,
  };
}
