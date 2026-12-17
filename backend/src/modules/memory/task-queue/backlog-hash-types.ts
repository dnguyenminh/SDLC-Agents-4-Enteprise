/**
 * The R7 types — resolve duplicate-live → backfill `content_hash` — SA4E-468.
 *
 * TDD §7.4 (the R7 batch). The R7 batch makes the partial unique index
 * `idx_pending_tasks_dedupe` EFFECTIVE: today every live row carries
 * `content_hash = ''` ⇒ the index protects nothing (D14).
 *
 * The canonical group key is `(entry_id, task_type, canonical_hash)` where the
 * hash is computed IN NODE with the SHIPPED recipe A
 * (`computeContentHashFromStored` — TDD §7.4.1, F‑m2). The DB column is EMPTY
 * on every live row until the backfill runs ⇒ it can never be the grouping key.
 *
 * OWNED BY SA4E-468.
 */

/** A live row of the R7 scope (`PENDING` / `PROCESSING`). */
export interface LiveHashRow {
  id: number;
  entry_id: number;
  task_type: string;
  payload: string | null;
  content_hash: string | null;
  project_id: string | null;
  created_at: string | null;
}

/** The canonical group — `(entry_id, task_type, canonical hash)`. */
export interface CanonicalGroup {
  /** The group key — `<entry_id>|<task_type>|<hash>`. */
  key: string;
  entryId: number;
  taskType: string;
  /** The canonical hash — `''` when the stored payload does not parse. */
  hash: string;
  /** The live rows of the group (ordered by id). */
  rows: LiveHashRow[];
}

/** A resolved duplicate group — one survivor kept, one row moved to FAILED. */
export interface ResolvedDuplicateGroup {
  id: string;
  entry_id: number;
  task_type: string;
  /** The first chars of the canonical hash — the report never leaks the full hash. */
  hashPrefix: string;
  survivorId: number;
  movedId: number;
}

/** A HARD-STOP group — more than 2 live rows share the canonical key (F‑m13). */
export interface HardStopGroup {
  id: string;
  entry_id: number;
  task_type: string;
  hashPrefix: string;
  size: number;
  rowIds: number[];
}

/** A self-resolving pair — the same `(entry_id, task_type)` but a DIFFERENT hash. */
export interface SelfResolvingPair {
  entry_id: number;
  task_type: string;
  rowIds: number[];
}

/** The options of an R7 run. */
export interface BacklogHashOptions {
  /** REQUIRED — the project scope of the mutation (D‑SEC‑02). */
  projectScope: string;
  /** The bound of one pass — the number of duplicate GROUPS resolved (default 10). */
  limit?: number;
  /** The task-type scope (default: the two types 468 owns — C‑7). */
  taskTypes?: readonly string[];
  /** The clock — injectable for a deterministic test. */
  now?: Date;
}

/** The probe evidence — the REAL unique violation (AC‑B.13.3). */
export interface DedupeIndexProbe {
  /** Was the probe requested? */
  enabled: boolean;
  /** Was a probe actually attempted (a duplicate group must exist)? */
  attempted: boolean;
  /** Did the probe hit the real unique violation? */
  uniqueViolation: boolean;
  /**
   * Was a REAL unique violation of the DEDUPE INDEX observed?
   *
   * TRUE only when the probe captured a driver error whose code is `23505`
   * (PostgreSQL) or `SQLITE_CONSTRAINT*` (SQLite) AND whose constraint
   * identifies `idx_pending_tasks_dedupe` (the index name on PostgreSQL, the
   * `(entry_id, task_type, content_hash)` column list on SQLite).
   *
   * FALSE when the probe ran but the index had NOTHING to reject — e.g. the
   * group was already resolved (its victim is `FAILED` ⇒ outside the partial
   * index predicate). The report then explains it in `reason`: the evidence is
   * NEVER inflated, and the index is NEVER reported as failed (SA4E‑468 R7.1 /
   * D33).
   */
  collisionObserved: boolean;
  /** The raw driver code — `23505` on PostgreSQL. */
  driverCode: string | null;
  /** The constraint the index reported — `idx_pending_tasks_dedupe` on PostgreSQL. */
  constraint: string | null;
  /** The raw error message of the violation. */
  message: string | null;
  /** Did the COLLIDING INSERT (TDD AC‑B.13.3) hit the index? */
  insertViolation: boolean;
  /** The raw driver code of the colliding INSERT. */
  insertDriverCode: string | null;
  /** The constraint the colliding INSERT reported. */
  insertConstraint: string | null;
  /** The raw error message of the colliding INSERT. */
  insertMessage: string | null;
  /** `COUNT(*) FROM pending_tasks` before the probe. */
  rowsBefore: number;
  /** `COUNT(*) FROM pending_tasks` after the ROLLBACK. */
  rowsAfter: number;
  /** The live rows without a hash before the probe. */
  liveWithoutHashBefore: number;
  /** The live rows without a hash after the ROLLBACK. */
  liveWithoutHashAfter: number;
  /**
   * Was the probe transaction REALLY rolled back?
   *
   * MEASURED — never hardcoded (SA4E‑468 R7.1 / D33): it is TRUE only when
   * every executed probe transaction was really terminated by a ROLLBACK. A
   * transaction that did NOT roll back is a fail-closed refusal
   * (`KB_BACKLOG_PROBE_WRITE_LEAK`), never a report.
   */
  rolledBack: boolean;
  /** The canonical group the probe used. */
  groupKey: string | null;
  hashPrefix: string | null;
  /** Why the probe did not run (when it did not). */
  reason: string | null;
}
