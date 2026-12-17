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
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';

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
    await db.execAsync('ROLLBACK').catch(() => undefined);
    throw err;
  }
}
