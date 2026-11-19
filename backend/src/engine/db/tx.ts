/**
 * SA4E-411 DEV-FIX-1 — withTransaction: a REAL transaction for engine code.
 *
 * SQLite path: BEGIN IMMEDIATE at depth 0, SAVEPOINT when nested.
 * Non-SQLite (PostgreSQL/MySQL) path: AsyncLocalStorage tracks per-call-chain
 * tx state so depth 0 uses db.transactionAsync() (single dedicated PG client)
 * and nested calls reuse the SAME client via SAVEPOINT (no second connection,
 * no FK visibility failure, no pool deadlock).
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';

interface NonSqliteTxState {
  db: QueryDatabaseAdapter;
  depth: number;
  callbacks: Array<() => void>;
}

const sqliteDepthByDb = new WeakMap<object, number>();
const sqliteCallbacksByDb = new WeakMap<object, Array<() => void>>();
const nonSqliteTxStore = new AsyncLocalStorage<NonSqliteTxState>();

function isSqlite(db: QueryDatabaseAdapter): boolean {
  const engine = (db as unknown as { getEngine?: () => string }).getEngine?.();
  return engine === 'sqlite';
}

function invokeCallbacks(list: Array<() => void>): void {
  for (const fn of list) {
    try { fn(); } catch { /* non-fatal post-commit listener */ }
  }
}

function flushSqliteCallbacks(db: QueryDatabaseAdapter): void {
  const queued = sqliteCallbacksByDb.get(db);
  sqliteCallbacksByDb.delete(db);
  if (queued) invokeCallbacks(queued);
}

/** Run `fn` immediately when outside a tx, or right after the outermost tx commits. */
export function afterCommit(db: QueryDatabaseAdapter, fn: () => void): void {
  const active = nonSqliteTxStore.getStore();
  if (active && active.db === db) {
    active.callbacks.push(fn);
    return;
  }
  if ((sqliteDepthByDb.get(db) ?? 0) === 0) {
    try { fn(); } catch { /* non-fatal post-commit listener */ }
    return;
  }
  const list = sqliteCallbacksByDb.get(db) ?? [];
  list.push(fn);
  sqliteCallbacksByDb.set(db, list);
}

async function runNestedSavepoint<T>(
  db: QueryDatabaseAdapter,
  state: NonSqliteTxState,
  fn: () => Promise<T>,
): Promise<T> {
  const savepoint = `sp_tx_${state.depth}`;
  await db.execAsync(`SAVEPOINT ${savepoint}`);
  state.depth += 1;
  try {
    const result = await fn();
    state.depth -= 1;
    await db.execAsync(`RELEASE SAVEPOINT ${savepoint}`);
    return result;
  } catch (err) {
    state.depth -= 1;
    await db.execAsync(`ROLLBACK TO SAVEPOINT ${savepoint}`);
    await db.execAsync(`RELEASE SAVEPOINT ${savepoint}`);
    throw err;
  }
}

async function runNonSqliteTx<T>(db: QueryDatabaseAdapter, fn: () => Promise<T>): Promise<T> {
  const active = nonSqliteTxStore.getStore();
  if (active && active.db === db) return runNestedSavepoint(db, active, fn);
  const state: NonSqliteTxState = { db, depth: 1, callbacks: [] };
  const result = await nonSqliteTxStore.run(state, () => db.transactionAsync(fn));
  invokeCallbacks(state.callbacks);
  return result;
}

export async function withTransaction<T>(db: QueryDatabaseAdapter, fn: () => Promise<T>): Promise<T> {
  if (!isSqlite(db)) return runNonSqliteTx(db, fn);
  const depth = sqliteDepthByDb.get(db) ?? 0;
  const savepoint = `sp_tx_${depth}`;
  await db.execAsync(depth === 0 ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${savepoint}`);
  sqliteDepthByDb.set(db, depth + 1);
  try {
    const result = await fn();
    sqliteDepthByDb.set(db, depth);
    await db.execAsync(depth === 0 ? 'COMMIT' : `RELEASE ${savepoint}`);
    if (depth === 0) flushSqliteCallbacks(db);
    return result;
  } catch (err) {
    sqliteDepthByDb.set(db, depth);
    if (depth === 0) sqliteCallbacksByDb.delete(db);
    await db.execAsync(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);
    throw err;
  }
}
