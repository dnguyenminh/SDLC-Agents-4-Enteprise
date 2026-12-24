/**
 * The R7 probe — the REAL unique violation (AC‑B.13.3) — SA4E-468.
 *
 * TDD §7.4.5: the proof that the dedupe index really blocks a duplicate is a
 * REAL PostgreSQL error (`23505` + the constraint `idx_pending_tasks_dedupe`),
 * NOT a `pg_indexes` catalogue row — a catalogue row is a SCHEMA fact, not a
 * BEHAVIOUR fact.
 *
 * The probe runs TWO independent transactions and BOTH are ALWAYS rolled back
 * (SA4E-468 R7.1 / D33):
 *   1. the COLLIDING HASH — the canonical hash is written on the FIRST row,
 *      then the SAME hash is written on the SECOND row ⇒ the partial unique
 *      index rejects the second write ⇒ the REAL violation is raised;
 *   2. the COLLIDING INSERT — the canonical hash is written on the FIRST row,
 *      then a NEW live row that duplicates `(entry_id, task_type, content_hash)`
 *      is inserted ⇒ the index rejects the INSERT ⇒ the REAL violation is
 *      raised (TDD AC‑B.13.3 — "the INSERT must fail with the real 23505").
 *
 * D33 (R7.1): a transaction that ends WITHOUT a violation MUST still be rolled
 * back. The old code re-threw only on a real violation ⇒ a group that was
 * already resolved (its victim is `FAILED` ⇒ outside the partial index
 * predicate) COMMITTED its probe write and the report still claimed
 * `rolledBack: true` ⇒ FALSE evidence + ONE unwanted write. ⇒ every probe
 * transaction goes through `runRolledBackTransaction` (always a ROLLBACK) and
 * the report MEASURES the outcome (`rolledBack`).
 *
 * The report NEVER claims a violation that did not happen: `collisionObserved`
 * is TRUE only when a REAL unique violation of the dedupe index was captured;
 * a group that is already resolved reports `collisionObserved: false` with a
 * reason (the index had nothing to reject) — the evidence is never inflated.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { canonicalHashOf, HASH_PREFIX_LENGTH } from './backlog-hash-groups.js';
import { countPendingTasks } from './backlog-hash-global.js';
import { countLiveWithoutHash, type HashScope } from './backlog-hash-rows.js';
import {
  emptyViolation, executedExperiments, isCollidableNow, readGroupHashes,
  runCollidingHashProbe, runCollidingInsertProbe, type ProbeViolation,
} from './backlog-hash-probe-experiments.js';
import {
  assertNoLeak, assertRolledBack, probeReason, type ProbeCounts,
} from './backlog-hash-probe-guard.js';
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
  const hashesBefore = await readGroupHashes(db, group);
  const collidable = await isCollidableNow(db, group);
  const update = await runCollidingHashProbe(db, group);
  const insert = collidable ? await runCollidingInsertProbe(db, group) : emptyViolation(false);
  const after = await snapshotCounts(db, scope);
  const hashesAfter = await readGroupHashes(db, group);
  assertRolledBack(group, update, insert);
  assertNoLeak(group, before, after, hashesBefore, hashesAfter);
  return buildExecutedProbe(empty, { group, before, after, collidable, update, insert });
}
/** The measured outcome of the two probe experiments of one group. */
interface ExecutedProbe {
  group: CanonicalGroup;
  before: ProbeCounts;
  after: ProbeCounts;
  collidable: boolean;
  update: ProbeViolation;
  insert: ProbeViolation;
}
/** The probe report of a probe that RAN — it never claims a violation that did not happen. */
function buildExecutedProbe(empty: DedupeIndexProbe, run: ExecutedProbe): DedupeIndexProbe {
  const { group, before, after, collidable, update, insert } = run;
  const collisionObserved = update.collisionObserved || insert.collisionObserved;
  return {
    ...empty,
    ...violationFields(update, insert),
    attempted: true,
    collisionObserved,
    rowsBefore: before.rows,
    rowsAfter: after.rows,
    liveWithoutHashBefore: before.withoutHash,
    liveWithoutHashAfter: after.withoutHash,
    rolledBack: executedExperiments(update, insert).every((exp) => exp.rolledBack),
    groupKey: group.key,
    hashPrefix: group.hash.slice(0, HASH_PREFIX_LENGTH),
    reason: probeReason(collisionObserved, collidable, update, insert),
  };
}
/** The unique-violation facts captured by the UPDATE experiment (primary) and the INSERT experiment. */
function violationFields(update: ProbeViolation, insert: ProbeViolation) {
  return {
    uniqueViolation: update.uniqueViolation || insert.uniqueViolation,
    driverCode: update.driverCode ?? insert.driverCode,
    constraint: update.constraint ?? insert.constraint,
    message: update.message ?? insert.message,
    insertViolation: insert.uniqueViolation,
    insertDriverCode: insert.driverCode,
    insertConstraint: insert.constraint,
    insertMessage: insert.message,
  };
}
/** The counts that prove the probe left no write behind. */
async function snapshotCounts(
  db: DatabaseAdapter, scope: HashScope,
): Promise<ProbeCounts> {
  return {
    rows: await countPendingTasks(db),
    withoutHash: await countLiveWithoutHash(db, scope),
  };
}

/** A probe that did not run. */
function emptyProbe(enabled: boolean): DedupeIndexProbe {
  return {
    enabled, attempted: false, uniqueViolation: false, collisionObserved: false,
    driverCode: null, constraint: null, message: null,
    insertViolation: false, insertDriverCode: null, insertConstraint: null, insertMessage: null,
    rowsBefore: 0, rowsAfter: 0, liveWithoutHashBefore: 0, liveWithoutHashAfter: 0,
    rolledBack: false, groupKey: null, hashPrefix: null, reason: null,
  };
}
