/**
 * SA4E-411 DEV-FIX-1 — withTransaction: a REAL transaction for engine code.
 *
 * Root cause: SqliteAdapter.transactionAsync is a pass-through (`return fn()`),
 * so "wrapping in transactionAsync" gave no atomicity on the default SQLite
 * engine. Other engines keep using their native transactionAsync.
 * SQLite path: BEGIN IMMEDIATE at depth 0, SAVEPOINT when nested; any error
 * rolls back and is RE-THROWN (never swallowed — code-standards).
 */

import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';

/** Nesting depth per adapter instance (JS is single-threaded per adapter). */
const depthByDb = new WeakMap<object, number>();

function isSqlite(db: QueryDatabaseAdapter): boolean {
  const engine = (db as unknown as { getEngine?: () => string }).getEngine?.();
  return engine === 'sqlite';
}

export async function withTransaction<T>(db: QueryDatabaseAdapter, fn: () => Promise<T>): Promise<T> {
  if (!isSqlite(db)) return db.transactionAsync(fn);
  const depth = depthByDb.get(db) ?? 0;
  const savepoint = `sp_tx_${depth}`;
  await db.execAsync(depth === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${savepoint}`);
  depthByDb.set(db, depth + 1);
  try {
    const result = await fn();
    depthByDb.set(db, depth);
    await db.execAsync(depth === 0 ? 'COMMIT' : `RELEASE ${savepoint}`);
    return result;
  } catch (err) {
    depthByDb.set(db, depth);
    await db.execAsync(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);
    throw err;
  }
}
