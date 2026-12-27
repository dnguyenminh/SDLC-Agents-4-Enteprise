/**
 * The R7 transaction — the ATOMIC pass — SA4E-468.
 *
 * TDD §7.4.3: a unique violation (`23505`) raised while the backfill writes
 * the hashes ⇒ the pass is ROLLED BACK ⇒ ZERO writes survive the rollback.
 *
 * PostgreSQL uses the adapter's `transactionAsync` (it pins ONE client, so
 * BEGIN/COMMIT/ROLLBACK really share a session). SQLite has no async
 * transaction in the adapter, so the explicit BEGIN/COMMIT/ROLLBACK statements
 * are issued — that is what makes the rollback PROVABLE in the local tests.
 *
 * SA4E-468 R7.1 (D33) — `runRolledBackTransaction`: a transaction that is used
 * as a PROBE must be rolled back UNCONDITIONALLY. The old probe re-threw only
 * when the index really rejected the write ⇒ the "no violation" path COMMITTED
 * its probe write and the report still claimed `rolledBack: true` (FALSE
 * evidence + ONE unwanted write). The helper below always terminates the
 * transaction with a ROLLBACK and REPORTS whether it really happened.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import pino from 'pino';
const logger = pino({ name: 'backlog-hash-tx' });

/** Run `fn` inside a transaction — COMMIT on success, ROLLBACK on any failure. */
export async function runInTransaction<T>(
  db: DatabaseAdapter, fn: () => Promise<T>,
): Promise<T> {
  if (db.getEngine() !== 'sqlite') return db.transactionAsync(fn);
  await db.execAsync('BEGIN');
  try {
    const result = await fn();
    await db.execAsync('COMMIT');
    return result;
  } catch (err) {
    await db.execAsync('ROLLBACK').catch((rollbackErr) => logger.error({ err: rollbackErr }, '[backlog-hash-tx] ROLLBACK failed'));
    throw err;
  }
}

/** The outcome of a transaction that is ALWAYS rolled back. */
export interface RolledBackOutcome<T> {
  /** The value returned by `fn` — `null` when `fn` threw. */
  readonly value: T | null;
  /** The error raised by `fn` — `null` when `fn` completed. */
  readonly error: unknown;
  /** Was the transaction REALLY rolled back? */
  readonly rolledBack: boolean;
}

/** The sentinel that forces the ROLLBACK of a client-scoped transaction. */
class ForcedRollback extends Error {
  constructor() {
    super('the transaction was rolled back on purpose');
    this.name = 'ForcedRollback';
  }
}

/** The one sentinel instance — it is caught by identity, never by message. */
const FORCED_ROLLBACK = new ForcedRollback();

/**
 * Run `fn` inside a transaction that is ALWAYS rolled back.
 *
 * The transaction NEVER commits — not when `fn` succeeds and not when `fn`
 * throws. The outcome reports the error of `fn` (the evidence of a unique
 * violation) AND whether the rollback really happened (`rolledBack`), so the
 * caller never has to assume it (SA4E-468 R7.1 / D33).
 */
export async function runRolledBackTransaction<T>(
  db: DatabaseAdapter, fn: () => Promise<T>,
): Promise<RolledBackOutcome<T>> {
  if (db.getEngine() === 'sqlite') return runRolledBackSqlite(db, fn);
  return runRolledBackClient(db, fn);
}

/**
 * The SQLite path — the explicit BEGIN / ROLLBACK statements.
 *
 * The ROLLBACK is issued even when `fn` completed normally ⇒ the "no
 * violation" path can never commit.
 */
async function runRolledBackSqlite<T>(
  db: DatabaseAdapter, fn: () => Promise<T>,
): Promise<RolledBackOutcome<T>> {
  await db.execAsync('BEGIN');
  let value: T | null = null;
  let error: unknown = null;
  try {
    value = await fn();
  } catch (err) {
    error = err;
  }
  const rolledBack = await issueRollback(db);
  return { value, error, rolledBack };
}

/**
 * The client-scoped path (PostgreSQL / MySQL).
 *
 * The adapter pins ONE client, so its `transactionAsync` would COMMIT a
 * successful callback. The sentinel is thrown at the END of the callback —
 * whatever `fn` did — ⇒ the adapter always takes its ROLLBACK branch and
 * never reaches its COMMIT.
 */
async function runRolledBackClient<T>(
  db: DatabaseAdapter, fn: () => Promise<T>,
): Promise<RolledBackOutcome<T>> {
  let value: T | null = null;
  let error: unknown = null;
  let rolledBack = false;
  try {
    await db.transactionAsync(async () => {
      try {
        value = await fn();
      } catch (err) {
        error = err;
      }
      throw FORCED_ROLLBACK;
    });
  } catch (err) {
    if (err === FORCED_ROLLBACK) rolledBack = true;
  }
  return { value, error, rolledBack };
}

/** Issue the ROLLBACK — `true` only when the statement really succeeded. */
async function issueRollback(db: DatabaseAdapter): Promise<boolean> {
  try {
    await db.execAsync('ROLLBACK');
    return true;
  } catch (err) {
    logger.error({ err }, '[backlog-hash-tx] ROLLBACK failed — reported as not rolled back');
    return false;
  }
}
