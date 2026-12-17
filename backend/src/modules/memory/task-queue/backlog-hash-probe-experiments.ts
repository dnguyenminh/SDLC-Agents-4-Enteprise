/**
 * The R7 probe EXPERIMENTS — the two colliding writes — SA4E-468.
 *
 * SA4E-468 R7.1 (D33). Every experiment runs inside a transaction that is
 * ALWAYS rolled back (`runRolledBackTransaction`): the experiment must NEVER
 * commit, not even on the "the index did not reject anything" path.
 *
 * The two experiments:
 *   1. the COLLIDING HASH — the second write of the group's hash on the
 *      group's second row ⇒ the partial unique index rejects it;
 *   2. the COLLIDING INSERT — a NEW live row that duplicates the group's
 *      `(entry_id, task_type, content_hash)` ⇒ the index rejects it (TDD
 *      AC‑B.13.3).
 *
 * The INSERT experiment only runs when the group is STILL collidable (two live
 * rows): a group that was already resolved (its victim is `FAILED` ⇒ outside
 * the partial index predicate) can not collide any more ⇒ the probe reports
 * the truth instead of fabricating a collision.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { canonicalHashOf } from './backlog-hash-groups.js';
import { runRolledBackTransaction } from './backlog-hash-tx.js';
import { constraintOf, driverCodeOf, isDedupeIndexViolation, isUniqueViolation } from './backlog-hash-errors.js';
import type { CanonicalGroup } from './backlog-hash-types.js';

/** The outcome of one probe transaction — the captured violation. */
export interface ProbeViolation {
  /** Was the transaction really executed? */
  executed: boolean;
  /** Did the transaction hit a unique violation at all? */
  uniqueViolation: boolean;
  /** Did the transaction hit the DEDUPE INDEX (the evidence we publish)? */
  collisionObserved: boolean;
  /** The raw driver code — `23505` on PostgreSQL. */
  driverCode: string | null;
  /** The constraint the index reported. */
  constraint: string | null;
  /** The raw error message of the violation. */
  message: string | null;
  /** Was the transaction REALLY rolled back? */
  rolledBack: boolean;
}

/** The probe #1 — the colliding HASH: the second write of the same hash. */
export async function runCollidingHashProbe(
  db: DatabaseAdapter, group: CanonicalGroup,
): Promise<ProbeViolation> {
  const hash = canonicalHashOf(group.rows[0]);
  const [first, second] = group.rows;
  const outcome = await runRolledBackTransaction(db, async () => {
    await db.runAsync('UPDATE pending_tasks SET content_hash = ? WHERE id = ?', [hash, first.id]);
    await db.runAsync('UPDATE pending_tasks SET content_hash = ? WHERE id = ?', [hash, second.id]);
  });
  return { ...captureViolation(outcome.error), executed: true, rolledBack: outcome.rolledBack };
}

/** The probe #2 — the colliding INSERT (TDD AC‑B.13.3). */
export async function runCollidingInsertProbe(
  db: DatabaseAdapter, group: CanonicalGroup,
): Promise<ProbeViolation> {
  const hash = canonicalHashOf(group.rows[0]);
  const first = group.rows[0];
  const outcome = await runRolledBackTransaction(db, async () => {
    await db.runAsync('UPDATE pending_tasks SET content_hash = ? WHERE id = ?', [hash, first.id]);
    await db.runAsync(
      `INSERT INTO pending_tasks (task_type, entry_id, status, payload, project_id, content_hash)
       VALUES (?, ?, 'PENDING', ?, ?, ?)`,
      [first.task_type, first.entry_id, first.payload ?? '{}', first.project_id, hash],
    );
  });
  return { ...captureViolation(outcome.error), executed: true, rolledBack: outcome.rolledBack };
}

/** Capture the raw driver error — the evidence of the index. */
function captureViolation(err: unknown): Omit<ProbeViolation, 'executed' | 'rolledBack'> {
  return {
    uniqueViolation: isUniqueViolation(err),
    collisionObserved: isDedupeIndexViolation(err),
    driverCode: driverCodeOf(err),
    constraint: constraintOf(err),
    message: (err as { message?: unknown } | null)?.message as string | null ?? null,
  };
}

/** The neutral violation — the probe did not hit the index. */
export function emptyViolation(executed: boolean): ProbeViolation {
  return {
    executed, uniqueViolation: false, collisionObserved: false,
    driverCode: null, constraint: null, message: null, rolledBack: false,
  };
}

/** The experiments that really ran — the skipped one is never counted. */
export function executedExperiments(
  update: ProbeViolation, insert: ProbeViolation,
): ProbeViolation[] {
  return [update, insert].filter((experiment) => experiment.executed);
}

/**
 * Is the group STILL collidable?
 *
 * A group whose rows are no longer all live (the victim was resolved to
 * `FAILED` ⇒ outside the partial index predicate) can NOT collide any more ⇒
 * the probe does not fabricate a collision for it — it reports the truth.
 */
export async function isCollidableNow(
  db: DatabaseAdapter, group: CanonicalGroup,
): Promise<boolean> {
  if (group.hash === '') return false;
  const ids = group.rows.map((row) => row.id);
  const placeholders = ids.map(() => '?').join(', ');
  const row = await db.getAsync<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM pending_tasks
      WHERE id IN (${placeholders}) AND status IN ('PENDING', 'PROCESSING')`,
    ids,
  );
  return Number(row?.cnt ?? 0) >= 2;
}

/** The `content_hash` of the probed rows — the invariant of "ZERO write". */
export async function readGroupHashes(
  db: DatabaseAdapter, group: CanonicalGroup,
): Promise<(string | null)[]> {
  const ids = group.rows.map((row) => row.id);
  const placeholders = ids.map(() => '?').join(', ');
  const rows = await db.allAsync<{ id: number; content_hash: string | null }>(
    `SELECT id, content_hash FROM pending_tasks WHERE id IN (${placeholders}) ORDER BY id`,
    ids,
  );
  const byId = new Map(rows.map((row) => [row.id, row.content_hash]));
  return ids.map((id) => byId.get(id) ?? null);
}
