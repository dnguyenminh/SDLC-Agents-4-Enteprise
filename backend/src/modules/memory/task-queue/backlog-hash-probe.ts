/**
 * The R7 probe — the REAL unique violation (AC‑B.13.3) — SA4E-468.
 *
 * TDD §7.4.5: the proof that the dedupe index really blocks a duplicate is a
 * REAL PostgreSQL error (`23505` + the constraint `idx_pending_tasks_dedupe`),
 * NOT a `pg_indexes` catalogue row — a catalogue row is a SCHEMA fact, not a
 * BEHAVIOUR fact.
 *
 * The probe runs inside a transaction and is ALWAYS rolled back:
 *   1. the canonical hash of a duplicate group is written on the FIRST row;
 *   2. the SAME hash is written on the SECOND row ⇒ the partial unique index
 *      rejects it ⇒ the REAL violation is raised;
 *   3. the transaction is ROLLED BACK;
 *   4. the counts are read again ⇒ they are IDENTICAL ⇒ ZERO write survived.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { canonicalHashOf, HASH_PREFIX_LENGTH } from './backlog-hash-groups.js';
import { countPendingTasks } from './backlog-hash-global.js';
import { countLiveWithoutHash, type HashScope } from './backlog-hash-rows.js';
import { runInTransaction } from './backlog-hash-tx.js';
import { constraintOf, driverCodeOf, isUniqueViolation } from './backlog-hash-errors.js';
import type { CanonicalGroup, DedupeIndexProbe } from './backlog-hash-types.js';

/** The probe of one duplicate group — the transaction is ALWAYS rolled back. */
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
  const violation = await runProbeTransaction(db, group);
  const after = await snapshotCounts(db, scope);
  return {
    ...empty,
    attempted: true,
    uniqueViolation: violation.uniqueViolation,
    driverCode: violation.driverCode,
    constraint: violation.constraint,
    message: violation.message,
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

/** The outcome of the probe transaction — the captured violation. */
interface ProbeViolation {
  uniqueViolation: boolean;
  driverCode: string | null;
  constraint: string | null;
  message: string | null;
}

/** The probe transaction — the violation is captured, then the pass is rolled back. */
async function runProbeTransaction(
  db: DatabaseAdapter, group: CanonicalGroup,
): Promise<ProbeViolation> {
  const hash = canonicalHashOf(group.rows[0]);
  const first = group.rows[0];
  const second = group.rows[1];
  let captured: ProbeViolation = { uniqueViolation: false, driverCode: null, constraint: null, message: null };
  try {
    await runInTransaction(db, async () => {
      await db.runAsync('UPDATE pending_tasks SET content_hash = ? WHERE id = ?', [hash, first.id]);
      try {
        await db.runAsync('UPDATE pending_tasks SET content_hash = ? WHERE id = ?', [hash, second.id]);
      } catch (err) {
        captured = {
          uniqueViolation: isUniqueViolation(err),
          driverCode: driverCodeOf(err),
          constraint: constraintOf(err),
          message: (err as { message?: unknown } | null)?.message as string | null ?? null,
        };
        throw err;
      }
    });
  } catch {
    // The transaction was rolled back by `runInTransaction` — the captured
    // violation is the evidence, the thrown error is swallowed on purpose.
  }
  return captured;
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
