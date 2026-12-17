/**
 * The R7 report — the shipped `BacklogDrainReport` shape + the R7 fields.
 *
 * TDD §10.2 (the SHIPPED `BacklogDrainReport` is the normative base — F‑M2)
 * + §7.4.4 (the R7 plan / report schema).
 *
 * The R7 report carries EVERY field of the shipped drain report (the same
 * names, the same meaning) so the two payloads can be compared field by field,
 * plus the R7 counters. The R7 batch never re-queues ⇒ `requeued` is always 0
 * and `allowContextOverflow` is always false — the report DECLARES both.
 */
import type { RequeueCandidateWindow } from './PendingTaskRepositoryRequeueRows.js';
import type {
  DedupeIndexProbe, HardStopGroup, ResolvedDuplicateGroup, SelfResolvingPair,
} from './backlog-hash-types.js';

/** The progress of one R7 pass. */
export interface BacklogHashPass {
  pass: number;
  /** The live rows read in the pass. */
  scanned: number;
  /** The duplicate groups resolved in the pass. */
  resolvedDuplicates: number;
  /** The rows whose `content_hash` was (or would be) written. */
  hashedRows: number;
  /** The rows whose payload does not parse ⇒ the hash stays empty. */
  skippedUnhashable: number;
  /** The collision groups still unresolved after the pass. */
  remainingDuplicateGroups: number;
  /** The pass was cut by the budget ⇒ more work remains. */
  budgetExhausted: boolean;
  /** Always 0 — R7 never re-queues. */
  requeued: number;
  /** The rows moved to FAILED with the dead-letter marker. */
  deadLettered: number;
  skippedTerminal: number;
  skippedContextOverflow: number;
  skippedDuplicateLive: number;
  byClass: Record<string, number>;
}

/** The summary of one view of the live rows (the scope or the global context). */
export interface ScopeSummary {
  liveRows: number;
  canonicalGroups: number;
  duplicateGroups: number;
  duplicateRows: number;
  multiRowEntryGroups: number;
  selfResolvingPairs: number;
  hardStopGroupCount: number;
  hardStopGroups: HardStopGroup[];
}

/** The report of an R7 run (PLAN or APPLY). */
export interface BacklogHashReport {
  // ── the shipped BacklogDrainReport shape (TDD §10.2) ──────────────────
  mode: 'PLAN' | 'APPLY';
  projectScope: string;
  taskTypes: string[];
  passes: BacklogHashPass[];
  requeued: number;
  deadLettered: number;
  skippedTerminal: number;
  skippedContextOverflow: number;
  skippedDuplicateLive: number;
  skippedUnhashable: number;
  failedByClass: Record<string, number>;
  failedDeadLettered: number;
  failedNonTerminal: number;
  pendingByType: Record<string, number>;
  backlogDeferred: number;
  duplicateLiveTasks: number;
  liveRowsWithoutHash: number;
  candidates: RequeueCandidateWindow;
  allowContextOverflow: boolean;
  measuredAt: string;
  // ── the R7 fields (TDD §7.4.4) ───────────────────────────────────────
  /** The live rows read in the pass. */
  scanned: number;
  /** The live rows of the scope. */
  liveRows: number;
  /** The distinct canonical groups of the scope. */
  canonicalGroups: number;
  /** The collision groups (the canonical groups with more than one live row). */
  duplicateGroups: number;
  /** The live rows that belong to a collision group. */
  duplicateRows: number;
  /** The distinct `(entry_id, task_type)` groups covered by a collision. */
  duplicateEntryGroups: number;
  /** The `(entry_id, task_type)` groups with more than one live row. */
  multiRowEntryGroups: number;
  /** The multi-row entry groups that are neither a collision nor self-resolving. */
  unclassifiedMultiRowGroups: number;
  /** The groups moved to FAILED in this pass. */
  resolvedDuplicates: number;
  /** The collision groups still unresolved after this pass. */
  remainingDuplicateGroups: number;
  /** The rows whose `content_hash` was (or would be) written. */
  hashedRows: number;
  /** The TDD §7.4.4 alias of `hashedRows`. */
  hashed: number;
  /** The rows whose payload does not parse ⇒ the hash stays empty. */
  unhashable: number;
  /** The self-resolving pairs — same `(entry_id, task_type)`, DIFFERENT hash. */
  selfResolvingPairs: number;
  /** The self-resolving pairs, row by row (the evidence of R7‑6). */
  selfResolvingPairDetails: SelfResolvingPair[];
  /** The GLOBAL view (every project, every task type) — the CONTEXT of D28. */
  globalScope: ScopeSummary;
  /** The pass was cut by the budget ⇒ more work remains. */
  budgetExhausted: boolean;
  /** Rows remain ⇒ the batch must be run again. */
  nextAttemptRequired: boolean;
  /** The resolved groups — the survivor and the moved row. */
  groupsResolved: ResolvedDuplicateGroup[];
  /** The HARD-STOP groups (> 2 live rows) — never empty in a successful run. */
  hardStopGroups: HardStopGroup[];
  /** The GLOBAL count of the live rows without a hash (every project, every type). */
  globalLiveRowsWithoutHash: number;
  /** The global residual broken down by project (D‑SEC‑02 — the mutation is scoped). */
  globalLiveRowsWithoutHashByProject: Record<string, number>;
  /** The global residual broken down by task type. */
  globalLiveRowsWithoutHashByTaskType: Record<string, number>;
  /** `COUNT(*) FROM pending_tasks` — the invariant of R7‑4. */
  pendingTasksRowCount: number;
  /** The declared policy — R7 never touches `context_overflow`. */
  contextOverflowPolicy: string;
  /** The declared hash policy — recipe A, computed in Node. */
  hashPolicy: string;
  /** The probe evidence — the REAL unique violation (AC‑B.13.3). */
  probe: DedupeIndexProbe;
}
