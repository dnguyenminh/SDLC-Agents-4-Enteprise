/**
 * SA4E-445 v2.6 — spawn-side adapter: turn one finished worker into a KB
 * finding + index row. Shared by the blocking and async spawn paths so both
 * store worker output identically.
 */
import { logger } from '../../logger.js';
import type { WorkerFindingIndexEntry } from '../session-host/worker-findings-types.js';
import { ingestWorkerFindings } from './worker-findings-kb.js';
import { workerLedgerEntries } from './worker-findings-ledger-entries.js';

/** Round/verifier hints carried by a spawned worker (absent → round 1 reviewer). */
export interface WorkerRoundHints {
  round?: number;
  isVerifier?: boolean;
  /**
   * SA4E-445 Z5: the KB id of the OUTBOUND task brief (the claim-check
   * pointer). It is written into the index row so the session purge deletes
   * the task brief together with the reply.
   */
  taskKbId?: number | null;
  /**
   * SA4E-445 Z5/Z3: the number of host-verified findings of this worker.
   */
  verifiedCount?: number;
}

/**
 * Store a worker's reply for the coordinator.
 * Index-write failures are logged and returned as null — the caller then
 * reports the worker as a gap instead of pretending the findings were kept.
 * @param callerTabId - Coordinator tab (owns the findings index)
 * @param workspaceRoot - Coordinator workspace
 * @param hints - Delegation round + verifier flag + claim-check pointers
 * @param role - Worker role
 * @param title - Worker title / scope
 * @param reply - Worker reply text
 * @param workerTabId - SA4E-445 A4/Z5: the worker tab id (the 1-1 correlation key)
 */
export async function storeWorkerFindings(
  callerTabId: string,
  workspaceRoot: string,
  hints: WorkerRoundHints,
  role: string,
  title: string,
  reply: string,
  workerTabId?: string,
): Promise<WorkerFindingIndexEntry | null> {
  const meta = {
    sessionId: callerTabId, role, scope: title,
    round: hints.round && hints.round > 0 ? Math.floor(hints.round) : 1,
    verifier: hints.isVerifier === true,
    ...(workerTabId ? { workerTabId } : {}),
    taskKbId: hints.taskKbId ?? null,
    verifiedCount: hints.verifiedCount ?? 0,
  };
  try {
    // SA4E-445 Q3: cross-check the report against the WORKER's own evidence
    // ledger (keyed by workerTabId). No ledger ⇒ null ⇒ fail-open, no crash.
    const ledgerEntries = workerLedgerEntries(workerTabId, workspaceRoot);
    return await ingestWorkerFindings(meta, workspaceRoot, reply, ledgerEntries);
  } catch (err) {
    logger.error('[WorkerFindingsStore] could not record worker findings', { callerTabId, role, title, error: String(err) });
    return null;
  }
}
