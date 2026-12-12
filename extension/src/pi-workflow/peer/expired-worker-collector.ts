/**
 * SA4E-445 fix #4a — collect the result of a worker whose blocking wait expired.
 *
 * UAT 2026-11-26 (tabs 852623b9 / 8cae5559): the blocking spawn waits
 * `BLOCKING_SPAWN_TIMEOUT_MS` (10 min). A worker that needs longer is settled
 * with PEER_006 — the child KEEPS running, but the spawn path only stored the
 * findings when `!sendResult.error && sendResult.reply`. The result of every
 * worker slower than 10 minutes was therefore THROWN AWAY: no KB entry, no
 * index row, no notice. The coordinator reported the scope as "not covered"
 * although the worker had produced a full report minutes later.
 *
 * The collector closes that hole: when the blocking wait expires, the task is
 * awaited in the BACKGROUND (NO_TIMEOUT — a worker works until it is done)
 * and its reply is stored + announced as soon as it becomes terminal.
 */
import type { PeerBus } from './bus.js';
import type { PeerTabManager } from './tab-types.js';
import { NO_TIMEOUT } from './constants.js';
import { closeSpawnedWorker } from './tab-cleanup.js';
import { storeWorkerFindings, type WorkerRoundHints } from './worker-findings-store.js';
import { getAgentRuns } from './agent-runs.js';
import { emitReplyEnvelope } from './reply-envelope-emitter.js';
import { verifiedFindingsCount } from './verified-findings-store.js';
import { readWorkerFindingsIndex } from '../session-host/worker-findings-index.js';
import { formatFindingsIndex } from './worker-findings-kb.js';
import { sessionStatusResolver } from './worker-findings-status.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import { finishWorkerRun, killWorkerRun } from './agent-run-claim.js';
import { recordWorkerFiles } from './agent-run-files.js';
import { logger } from '../../logger.js';

/** Prefix of the notice the coordinator receives when the worker lands late. */
export const LATE_WORKER_NOTICE = '[Worker finished after the blocking wait expired]';

/** The UI row of a late worker whose report carried nothing to store. */
const GAP_ROW = '- GAP — no findings returned';

/** Everything the collector needs to finish the worker's bookkeeping. */
export interface ExpiredWorkerCollector {
  bus: PeerBus;
  callerTabId: string;
  workspaceRoot: string;
  workerTabId: string;
  taskId: string;
  role: string;
  title: string;
  hints: WorkerRoundHints;
  /** Headless workers are closed after the collection; visible ones stay. */
  headless: boolean;
  tabManager?: PeerTabManager;
  /** SA4E-445 fix #7: the agent-run id (the run is closed when the reply lands). */
  runId?: string;
}

/** Announce the late result to the coordinator (best-effort). */
async function notifyCoordinator(c: ExpiredWorkerCollector, row: string): Promise<void> {
  emitProgress(c, row);
  if (c.bus.entryOf(c.callerTabId)?.status === 'busy') return;
  // SA4E-445 W5: include the session's kbIds + synthesis directive so the
  // coordinator recalls the new finding and merges it — not explore files.
  const kpIds = readWorkerFindingsIndex(c.callerTabId, c.workspaceRoot)
    .map((e) => e.kbId).filter((id): id is number => id !== null);
  const directive = kpIds.length > 0
    ? `\n\n[SYSTEM DIRECTIVE] Recall the newly finished entry via worker_findings_recall(query, ids:[${kpIds.join(',')}]), merge it with all previously confirmed findings, and write the updated consolidated report. Do NOT drop findings from other scopes and do NOT explore files yourself.`
    : '';
  try {
    await c.bus.send(c.workerTabId, c.callerTabId, `${LATE_WORKER_NOTICE}\n${row}${directive}`, 'async', 'agent');
  } catch (err) {
    logger.warn('[ExpiredWorkerCollector] could not notify the coordinator', {
      callerTabId: c.callerTabId, role: c.role, error: String(err),
    });
  }
}

/** The UI status notification of the late result (never creates a peer turn). */
function emitProgress(c: ExpiredWorkerCollector, row: string): void {
  try {
    c.bus.emit('peer:progress', {
      tabId: c.callerTabId, workerTabId: c.workerTabId, role: c.role, title: c.title,
      message: `${LATE_WORKER_NOTICE}\n${row}`,
    });
  } catch { /* a notification must never break the collector */ }
}

/** Close the agent run of the late worker (the scope becomes free again). */
function closeLateRun(c: ExpiredWorkerCollector, reply: string): void {
  recordWorkerFiles(c.runId, c.workerTabId, c.workspaceRoot, reply);
  finishWorkerRun(c.runId);
}

/**
 * SA4E-445 fix #7 — the late worker ended WITHOUT a report: the agent DIED.
 *
 * The run MUST be released here — otherwise the scope stays owned forever and
 * neither the parent (recreate once) nor a later legitimate review of that
 * scope can ever claim it (the claim would be refused as DUPLICATE_SCOPE).
 */
function releaseDeadLateRun(c: ExpiredWorkerCollector, reason: string): void {
  recordWorkerFiles(c.runId, c.workerTabId, c.workspaceRoot);
  killWorkerRun(c.runId, reason);
}

/** The index row of the late worker, with the machine-readable scope status. */
function lateRow(c: ExpiredWorkerCollector, entry: WorkerFindingIndexEntry): string {
  // SA4E-445 PHẦN 16 (`II3`): the row carries `declared` + `STATUS` so the
  // coordinator COPIES the facts instead of re-deriving them from the prose.
  return formatFindingsIndex([entry], sessionStatusResolver(c.callerTabId, c.workspaceRoot));
}

/** Store the late findings in the KB (the claim-check row of the worker). */
async function storeLateFindings(
  c: ExpiredWorkerCollector, reply: string,
): Promise<WorkerFindingIndexEntry | null> {
  const run = c.runId ? getAgentRuns().get(c.runId) : undefined;
  // SA4E-445 Z5: the index row carries the claim-check pointers + the Z3
  // counter, and the envelope is emitted for the UI hydration plane.
  const entry = await storeWorkerFindings(c.callerTabId, c.workspaceRoot, {
    round: c.hints.round,
    isVerifier: c.hints.isVerifier === true,
    taskKbId: run?.taskKbId ?? null,
    verifiedCount: verifiedFindingsCount(c.callerTabId, c.workspaceRoot, c.workerTabId),
  }, c.role, c.title, reply, c.workerTabId);
  if (c.runId) {
    await emitReplyEnvelope({
      bus: c.bus, parentTabId: c.callerTabId, workerTabId: c.workerTabId,
      taskId: c.taskId, runId: c.runId, status: 'completed', entry,
      workspaceRoot: c.workspaceRoot, text: reply,
    });
  }
  return entry;
}

/** Store the late findings and wake the coordinator only for a REAL report. */
async function storeAndAnnounce(c: ExpiredWorkerCollector, reply: string): Promise<void> {
  const entry = await storeLateFindings(c, reply);
  // SA4E-445 U3: a GAP (no structured finding / KB failure) is a UI status
  // only. Waking the coordinator with an empty report made it run a whole
  // peer turn — and that turn hung on the approval gate (UAT 2026-11-28).
  if (!entry || entry.error) {
    emitProgress(c, entry ? lateRow(c, entry) : GAP_ROW);
    return;
  }
  await notifyCoordinator(c, lateRow(c, entry));
}

/** Await the worker, store its findings and announce them to the coordinator. */
async function collectAndNotify(c: ExpiredWorkerCollector): Promise<void> {
  const result = await c.bus.deps.tasks.awaitTerminal(c.taskId, NO_TIMEOUT);
  const reply = result.state === 'completed' ? (result.reply ?? '') : '';
  if (!reply) {
    logger.warn('[ExpiredWorkerCollector] late worker produced no reply', {
      callerTabId: c.callerTabId, role: c.role, state: result.state,
    });
    releaseDeadLateRun(c, result.error?.message ?? `late worker ended with state=${result.state}`);
    return;
  }
  closeLateRun(c, reply);
  await storeAndAnnounce(c, reply);
}

/**
 * Await the expired worker's task in the background, store its findings and
 * tell the coordinator. Never throws — a failure is logged, not propagated.
 */
export async function collectExpiredWorker(c: ExpiredWorkerCollector): Promise<void> {
  try {
    await collectAndNotify(c);
  } catch (err) {
    logger.warn('[ExpiredWorkerCollector] late worker result lost', {
      callerTabId: c.callerTabId, role: c.role, error: String(err),
    });
    // SA4E-445 V7: release the dead run so the scope is not locked forever.
    try { releaseDeadLateRun(c, String(err)); } catch { /* best-effort */ }
  } finally {
    if (c.headless) {
      try { await closeSpawnedWorker(c.bus, c.tabManager, c.workerTabId, c.workspaceRoot); } catch { /* best-effort */ }
    }
  }
}
