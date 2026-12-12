/**
 * SA4E-445 — models for worker findings stored in the KB.
 *
 * Worker output is ingested as KB type WORKER_FINDING (hidden from normal
 * searches by the backend). The parent session keeps only a small INDEX of
 * those KB ids — never the findings text — and recalls on demand.
 */
import { z } from 'zod';

/** KB knowledge type for raw/unverified worker output (backend hides it by default). */
export const WORKER_FINDING_KB_TYPE = 'WORKER_FINDING';

/** Source prefix of review-round findings: worker-findings/{sessionId}/… */
export const WORKER_FINDINGS_SOURCE = 'worker-findings';

/** Source prefix of verifier verdicts: worker-verdicts/{sessionId}/… */
export const WORKER_VERDICTS_SOURCE = 'worker-verdicts';

/** Parent tool that recalls stored findings (exempt from the headroom brake). */
export const WORKER_FINDINGS_RECALL_TOOL = 'worker_findings_recall';

/** Who produced a worker result and in which delegation round. */
export interface WorkerFindingMeta {
  /** Parent (coordinator) tab id — the session the findings belong to. */
  sessionId: string;
  role: string;
  /** Worker title / scope (e.g. "dev-agent → backend/src"). */
  scope: string;
  /** Delegation round (1 = review, 2+ = retry/verify). */
  round: number;
  verifier: boolean;
  /**
   * SA4E-445 A4 — the worker TAB id. It is the discriminator that keeps the
   * KB source of two workers of the same round distinct when the scope is
   * empty (five `qa-agent` workers shared ONE source and overwrote each
   * other's KB entry).
   */
  workerTabId?: string;
  /**
   * SA4E-445 Z5: the KB id of the OUTBOUND task brief assigned to this
   * worker (the claim-check pointer). It is written into the index row so
   * the session purge can delete the task brief together with the reply.
   */
  taskKbId?: number | null;
  /**
   * SA4E-445 Z5/Z3: the number of host-verified structured findings this
   * worker submitted (the `submit_finding` tool accepted them).
   */
  verifiedCount?: number;
}

/** One row of the parent's findings index (pointer to a KB entry). */
export const WorkerFindingIndexEntrySchema = z.object({
  /** KB entry id, or null when the KB ingest failed (see error). */
  kbId: z.number().int().nullable(),
  role: z.string(),
  scope: z.string(),
  round: z.number().int().min(1),
  verifier: z.boolean(),
  /** Length of the stored findings text. */
  chars: z.number().int().min(0),
  createdAt: z.string(),
  error: z.string().optional(),
  /** SA4E-445 X3: local disk copy (survives a KB outage). */
  localPath: z.string().optional(),
  /**
   * SA4E-445 Z5: the worker TAB that produced this row. It is the 1-1
   * correlation key — the old heuristic (scope + round) mixed up two workers
   * of the same round and the coordinator blamed the wrong author (#650296).
   */
  workerTabId: z.string().optional(),
  /** SA4E-445 Z5: the KB id of the OUTBOUND task brief (the claim-check). */
  taskKbId: z.number().int().nullable().optional(),
  /** SA4E-445 Z5: how many findings of this worker passed the host verification. */
  verifiedCount: z.number().int().min(0).optional(),
  /**
   * SA4E-445 PHẦN 16 (`II3`) — how many findings the worker DECLARED
   * (`FINDINGS: <n>`, the report protocol sentinel).
   *
   * It is the machine-readable fact the coordinator's per-scope table is
   * built from: a scope that declared 3 findings and was never verified is
   * `UNVERIFIED` — NOT a gap and NOT a confirmed defect. Without this field
   * the coordinator had to re-read the prose and got 3 of 8 rows wrong.
   */
  declaredCount: z.number().int().min(0).optional(),
  /**
   * SA4E-445 JJ26: whether the findings have been verified against the real workspace.
   * Set by verifyFinding() during KB ingest. True when all declared findings
   * pass verification; false when unverified or pending.
   */
  verified: z.boolean().optional(),
  /**
   * SA4E-445 JJ26: system-check marker from verifyFinding.
   * When verified===false, contains '[SYSTEM-CHECK UNVERIFIED ...]'.
   * When verified===true, is undefined (no check needed).
   * When no verifier ran, contains '[SYSTEM-CHECK PENDING ...]'.
   */
  systemCheck: z.string().optional(),
});

export type WorkerFindingIndexEntry = z.infer<typeof WorkerFindingIndexEntrySchema>;

/** Persisted index file shape. */
export const WorkerFindingsIndexFileSchema = z.object({
  entries: z.array(WorkerFindingIndexEntrySchema),
});
