/**
 * The R7 probe — the REAL unique violation (AC‑B.13.3) — SA4E-468.
 *
 * TDD §7.4.5: the proof that the dedupe index really blocks a duplicate is a
 * REAL PostgreSQL error (`23505` + the constraint `idx_pending_tasks_dedupe`),
 * NOT a `pg_indexes` catalogue row — a catalogue row is a SCHEMA fact, not a
 * BEHAVIOUR fact.
 *
 * The probe runs TWO independent transactions and BOTH are ALWAYS rolled back:
 *   1. the COLLIDING HASH — the canonical hash is written on the FIRST row,
 *      then the SAME hash is written on the SECOND row ⇒ the partial unique
 *      index rejects the second write ⇒ the REAL violation is raised;
 *   2. the COLLIDING INSERT — the canonical hash is written on the FIRST row,
 *      then a NEW live row that duplicates `(entry_id, task_type, content_hash)`
 *      is inserted ⇒ the index rejects the INSERT ⇒ the REAL violation is
 *      raised (TDD AC‑B.13.3 — "the INSERT must fail with the real 23505").
 *
 * The counts are read before and after the two transactions ⇒ they are
 * IDENTICAL ⇒ ZERO write survived.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { canonicalHashOf, HASH_PREFIX_LENGTH } from './backlog-hash-groups.js';
import { countPendingTasks } from './backlog-hash-global.js';
import { countLiveWithoutHash, type HashScope } from './backlog-hash-rows.js';
import { runInTransaction } from './backlog-hash-tx.js';
import { constraintOf, driverCodeOf, isUniqueViolation } from './backlog-hash-errors.js';
import type { CanonicalGroup, DedupeIndexProbe } from './backlog-hash-types.js';

/** The probe of one duplicate group — every transaction is ALWAYS rolled back. */
export async function probeDedupeIndex(
  db: DatabaseAdapter,
  scope: HashScope,
  group: CanonicalGroup | null,
  enabled: boolean,
): Promise<DedupeIndexProbe> {
  const empty = emptyProbe(enabled);
  if (!enabled) return { ...empty, reason: 'the probe is OFF (KB_BACKLOG_HASH_PROBE=1 turns it on)' };
  if (!group || group.rows.length < 2) {
    return { ...empty, reason: 'no duplicate group exists in the scope — the index is already effective' };
  }
  const before = await snapshotCounts(db, scope);
  const update = await runCollidingHashProbe(db, group);
  const insert = await runCollidingInsertProbe(db, group);
  const after = await snapshotCounts(db, scope);
  return {
    ...empty,
    attempted: true,
    uniqueViolation: update.uniqueViolation || insert.uniqueViolation,
    driverCode: update.driverCode ?? insert.driverCode,
    constraint: update.constraint ?? insert.constraint,
    message: update.message ?? insert.message,
    insertViolation: insert.uniqueViolation,
    insertDriverCode: insert.driverCode,
    insertConstraint: insert.constraint,
    insertMessage: insert.message,
    rowsBefore: before.rows,
    rowsAfter: after.rows,
    liveWithoutHashBefore: before.withoutHash,
    liveWithoutHashAfter: after.withoutHash,
    rolledBack: true,
    groupKey: group.key,
    hashPrefix: group.hash.slice(0, HASH_PREFIX_LENGTH),
    reason: null,
  };
}

/** The counts that prove the probe left no write behind. */
async function snapshotCounts(
  db: DatabaseAdapter, scope: HashScope,
): Promise<{ rows: number; withoutHash: number }> {
  return {
    rows: await countPendingTasks(db),
    withoutHash: await countLiveWithoutHash(db, scope),
  };
}

/** The outcome of one probe transaction — the captured violation. */
interface ProbeViolation {
  uniqueViolation: boolean;
  driverCode: string | null;
  constraint: string | null;
  message: string | null;
}

/** The probe #1 — the colliding HASH: the second write of the same hash. */
async function runCollidingHashProbe(
  db: DatabaseAdapter, group: CanonicalGroup,
): Promise<ProbeViolation> {
  const hash = canonicalHashOf(group.rows[0]);
  const [first, second] = group.rows;
  let captured = emptyViolation();
  try {
    await runInTransaction(db, async () => {
      await db.runAsync('UPDATE pending_tasks SET content_hash = ? WHERE id = ?', [hash, first.id]);
      try {
        await db.runAsync('UPDATE pending_tasks SET content_hash = ? WHERE id = ?', [hash, second.id]);
      } catch (err) {
        captured = captureViolation(err);
        throw err;
      }
    });
  } catch {
    // The transaction was rolled back by `runInTransaction` — the captured
    // violation is the evidence, the thrown error is swallowed on purpose.
  }
  return captured;
}

/** The probe #2 — the colliding INSERT (TDD AC‑B.13.3). */
async function runCollidingInsertProbe(
  db: DatabaseAdapter, group: CanonicalGroup,
): Promise<ProbeViolation> {
  const hash = canonicalHashOf(group.rows[0]);
  const first = group.rows[0];
  let captured = emptyViolation();
  try {
    await runInTransaction(db, async () => {
      await db.runAsync('UPDATE pending_tasks SET content_hash = ? WHERE id = ?', [hash, first.id]);
      try {
        await db.runAsync(
          `INSERT INTO pending_tasks (task_type, entry_id, status, payload, project_id, content_hash)
           VALUES (?, ?, 'PENDING', ?, ?, ?)`,
          [first.task_type, first.entry_id, first.payload ?? '{}', first.project_id, hash],
        );
      } catch (err) {
        captured = captureViolation(err);
        throw err;
      }
    });
  } catch {
    // The transaction was rolled back — the captured violation is the evidence.
  }
  return captured;
}

/** Capture the raw driver error — the evidence of the index. */
function captureViolation(err: unknown): ProbeViolation {
  return {
    uniqueViolation: isUniqueViolation(err),
    driverCode: driverCodeOf(err),
    constraint: constraintOf(err),
    message: (err as { message?: unknown } | null)?.message as string | null ?? null,
  };
}

/** A probe that did not run. */
function emptyProbe(enabled: boolean): DedupeIndexProbe {
  return {
    enabled,
    attempted: false,
    uniqueViolation: false,
    driverCode: null,
    constraint: null,
    message: null,
    insertViolation: false,
    insertDriverCode: null,
    insertConstraint: null,
    insertMessage: null,
    rowsBefore: 0,
    rowsAfter: 0,
    liveWithoutHashBefore: 0,
    liveWithoutHashAfter: 0,
    rolledBack: false,
    groupKey: null,
    hashPrefix: null,
    reason: null,
  };
}

/** The neutral violation — the probe did not hit the index. */
function emptyViolation(): ProbeViolation {
  return { uniqueViolation: false, driverCode: null, constraint: null, message: null };
}
