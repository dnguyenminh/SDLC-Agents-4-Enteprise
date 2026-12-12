/**
 * SA4E-445 — the RESULT of ONE worker of the blocking parallel spawn.
 *
 * Moved out of tab-tools.ts so every file stays inside the 200-line budget
 * (the repo standard: ≤200 lines/file, ≤20 lines/function). The logic is
 * UNCHANGED — it is a move.
 *
 * The four statuses (SA4E-445 fix #7):
 * - 'fulfilled' = the worker delivered a report;
 * - 'rejected'  = the worker DIED (the parent may recreate it once);
 * - 'running'   = the blocking wait expired, the child KEEPS working;
 * - 'skipped'   = NOT spawned — the scope is owned by another live agent.
 *
 * SA4E-445 fix #9: the module also holds the AGGREGATE envelope of the whole
 * blocking spawn (the join strategy + the summary line).
 */
import { wrapPeerReply } from './envelope.js';
import { textResult } from './tool-results.js';
import type { ParallelWorkerResult, SendResult } from './types.js';
import type { NormalizedWorker, SpawnWorkerSpec } from './spawn-types.js';

/** The result of a worker that was NOT spawned (its scope is owned elsewhere). */
export function skippedResult(
  w: NormalizedWorker,
  reason: string,
  scope: string,
  worker: SpawnWorkerSpec,
): ParallelWorkerResult {
  return {
    workerId: 'skipped', tabId: 'skipped', role: w.role, title: w.title, status: 'skipped',
    output: '', error: reason, evidenceIds: [], scope,
    attempt: worker.attempt ?? 1, isVerifier: worker.isVerifier === true,
  };
}

/** The result of a worker whose blocking wait expired (the child lives). */
export function runningResult(
  w: NormalizedWorker,
  runId: string,
  scope: string,
  worker: SpawnWorkerSpec,
  sendResult: SendResult,
  evidenceIds: string[],
  tabId: string,
): ParallelWorkerResult {
  return {
    workerId: tabId, tabId, role: w.role, title: w.title,
    status: 'running', taskId: sendResult.taskId, output: '', evidenceIds,
    scope, attempt: worker.attempt ?? 1,
    isVerifier: worker.isVerifier === true, runId,
    note: 'The child worker is still running (the blocking wait expired). Its result is collected and stored automatically when it finishes — use peer_wait with this taskId if you need it sooner.',
  };
}

/** The result of a worker that DIED (the parent may recreate it once). */
export function rejectedResult(
  w: NormalizedWorker,
  runId: string,
  scope: string,
  worker: SpawnWorkerSpec,
  error: string,
  evidenceIds: string[],
  tabId: string,
): ParallelWorkerResult {
  return {
    workerId: tabId, tabId, role: w.role, title: w.title,
    status: 'rejected', output: '', error, evidenceIds,
    scope, attempt: worker.attempt ?? 1,
    isVerifier: worker.isVerifier === true, runId,
  };
}

/** The result of a worker that delivered its report. */
export function fulfilledResult(
  w: NormalizedWorker,
  runId: string,
  scope: string,
  worker: SpawnWorkerSpec,
  sendResult: SendResult,
  evidenceIds: string[],
  tabId: string,
  taskKbId: number | null = null,
): ParallelWorkerResult {
  return {
    workerId: tabId, tabId, role: w.role, title: w.title, status: 'fulfilled',
    output: sendResult.reply !== undefined ? wrapPeerReply(tabId, sendResult.reply) : '',
    evidenceIds, scope, attempt: worker.attempt ?? 1,
    isVerifier: worker.isVerifier === true, runId, taskKbId,
  };
}

/** The join strategy 'all' turns any rejected worker into an error envelope. */
export function joinAllResult(results: ParallelWorkerResult[]): unknown {
  const rejected = results.filter((r) => r.status === 'rejected');
  if (rejected.length === 0) return undefined;
  return textResult({
    error: {
      code: 'PEER_003',
      message: `Join strategy 'all' failed: ${rejected.length} worker(s) failed: ${rejected.map((r) => r.error).join('; ')}`,
      details: { results },
    },
  });
}

/** The summary line of a finished parallel spawn. */
export function summarize(results: ParallelWorkerResult[]): string {
  const fulfilled = results.filter((r) => r.status === 'fulfilled').length;
  const running = results.filter((r) => r.status === 'running').length;
  const skipped = results.filter((r) => r.status === 'skipped').length;
  const failed = results.length - fulfilled - running - skipped;
  if (running > 0 || skipped > 0) {
    return `Parallel execution completed: ${fulfilled}/${results.length} workers succeeded, ${running} still running (wait with peer_wait), ${skipped} skipped (scope already owned), ${failed} failed.`;
  }
  return `Parallel execution completed: ${fulfilled}/${results.length} workers succeeded (${failed} failed).`;
}
