/**
 * 009-pending-task-backlog — the backlog migration — SA4E-468 (TDD §7.1.3).
 *
 * Idempotent by construction: every statement is `IF NOT EXISTS` or a
 * column-add that tolerates an existing column. The backfill is SAFE: a row
 * whose payload cannot be parsed keeps the empty hash, and the empty hash is
 * EXCLUDED from the partial unique index — a broken payload can never block
 * the queue and can never lose data.
 *
 * The runner lives here; the DDL lives in `009-pending-task-backlog-ddl.ts`
 * and the backfill in `009-pending-task-backlog-backfill.ts` (the 200-line
 * gate — BR-18).
 *
 * OWNED BY SA4E-468. Registered in the memory-module migration runner
 * (`memory-db-bootstrap.ts`, TDD §10.7.4 H-2).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../database/dialect/DialectHelper.js';
import pino from 'pino';
import { backfillContentHash } from './009-pending-task-backlog-backfill.js';
import {
  addColumnStatements, BACKLOG_INDEX_STATEMENTS, DEDUPE_INDEX_NAME,
} from './009-pending-task-backlog-ddl.js';

export {
  addColumnStatements, BACKLOG_COLUMNS, BACKLOG_INDEX_STATEMENTS,
  DEDUPE_INDEX_NAME, ERROR_CLASS_INDEX_NAME, NEXT_ATTEMPT_INDEX_NAME,
} from './009-pending-task-backlog-ddl.js';
export { backfillContentHash } from './009-pending-task-backlog-backfill.js';

const logger = pino({ name: 'migration-009' });

/** The default number of rows the backfill hashes per run. */
export const DEFAULT_BACKFILL_LIMIT = 20_000;

/** The options of the migration. */
export interface Migrate009Options {
  /** The number of rows to hash (default `DEFAULT_BACKFILL_LIMIT`). */
  readonly backfillLimit?: number;
  /** The task type the backfill covers (default `CODE_ENRICHMENT`). */
  readonly backfillTaskType?: string;
  /** Set `false` to skip the backfill (the columns + the indexes only). */
  readonly backfill?: boolean;
}

/** The measured outcome of one migration run. */
export interface PendingTaskBacklogMigrationResult {
  readonly engine: string;
  readonly database: string;
  readonly columnsAdded: string[];
  readonly indexesCreated: string[];
  readonly backfilled: number;
  readonly backfillSkipped: number;
  readonly dedupeIndexReady: boolean;
  readonly statements: string[];
}

/** Run the 009 migration — idempotent, safe, cross-engine. */
export async function migrate009PendingTaskBacklog(
  db: DatabaseAdapter, options: Migrate009Options = {},
): Promise<PendingTaskBacklogMigrationResult> {
  const dialect = new DialectHelper(db.getEngine());
  const statements: string[] = [];
  const columnsAdded = await addMissingColumns(db, await readColumns(db, dialect), statements); // 1) the columns
  const backfill = options.backfill === false ? { backfilled: 0, backfillSkipped: 0 } : await runBackfill(db, options); // 2)
  const indexesCreated = await createIndexes(db, statements); // 3) the indexes
  const dedupeIndexReady = await hasIndex(db, dialect, DEDUPE_INDEX_NAME);
  if (!dedupeIndexReady) {
    throw new Error(`[migration-009] the dedupe index ${DEDUPE_INDEX_NAME} is not present after the migration — refusing to report success`);
  }
  return {
    engine: db.getEngine(),
    database: await readDatabase(db),
    columnsAdded,
    indexesCreated,
    ...backfill,
    dedupeIndexReady,
    statements,
  };
}
/** The backfill — the hash of the pre-existing CODE_ENRICHMENT rows (bounded by `backfillLimit`). */
function runBackfill(db: DatabaseAdapter, options: Migrate009Options) {
  const limit = Math.max(0, Math.trunc(options.backfillLimit ?? DEFAULT_BACKFILL_LIMIT));
  return backfillContentHash(db, options.backfillTaskType ?? 'CODE_ENRICHMENT', limit);
}
/** Add the missing columns (an already-existing column from a concurrent run is tolerated). */
async function addMissingColumns(db: DatabaseAdapter, before: Set<string>, statements: string[]): Promise<string[]> {
  const added: string[] = [];
  for (const sql of addColumnStatements(db.getEngine())) {
    const column = columnOf(sql);
    if (before.has(column)) continue;
    try {
      await db.execAsync(sql);
      added.push(column);
      statements.push(sql.trim().split('\n')[0]);
    } catch (err) {
      if (!isDuplicateColumn(err)) throw err;
    }
  }
  return added;
}
/** Create the indexes — the dedupe index is the safety net of the create path (its failure fails the migration). */
async function createIndexes(db: DatabaseAdapter, statements: string[]): Promise<string[]> {
  const created: string[] = [];
  for (const sql of BACKLOG_INDEX_STATEMENTS) {
    try {
      await db.execAsync(sql);
      created.push(indexNameOf(sql));
      statements.push(sql.trim().split('\n')[0]);
    } catch (err) {
      handleIndexFailure(sql, err);
    }
  }
  return created;
}
/**
 * An index that cannot be created: the DEDUPE index is the safety net of the
 * create path (AC-B.4) — its failure FAILS the migration (SA4E-468 G6). The
 * two dashboard/backoff indexes only speed up reads: logged, not fatal.
 */
function handleIndexFailure(sql: string, err: unknown): void {
  const name = indexNameOf(sql);
  if (name === DEDUPE_INDEX_NAME) {
    throw new Error(`[migration-009] cannot create the dedupe index ${name}: ${(err as Error).message}`);
  }
  logger.warn({ err, index: name }, '[migration-009] a non-critical index could not be created');
}

/** The columns of `pending_tasks` in the live schema. */
async function readColumns(db: DatabaseAdapter, dialect: DialectHelper): Promise<Set<string>> {
  const rows = await db.allAsync<{ name: string }>(dialect.columnExistsQuery('pending_tasks'));
  return new Set(rows.map((row) => row.name));
}

/** The measured database name (`''` when the engine has no such function). */
async function readDatabase(db: DatabaseAdapter): Promise<string> {
  try {
    const row = await db.getAsync<{ db: string }>('SELECT current_database() AS db');
    return row?.db ?? '';
  } catch (err) {
    // SQLite has no current_database(): the name stays empty, the cause is logged.
    logger.debug({ err }, '[migration-009] current_database() is not available');
    return '';
  }
}

/**
 * Does the named index exist in the CURRENT schema?
 *
 * SA4E-468 D34: the PostgreSQL branch is bound to `current_schema()` — a
 * schema-blind detect is satisfied by the index of ANOTHER schema (a false
 * positive) and reports `dedupeIndexReady` as READY when the current schema
 * has no such index. `current_schema()` is the FIRST EXISTING schema of the
 * search path (the resolution target of an unqualified name) and is NULL
 * when the search path resolves to no schema ⇒ the comparison matches NO row
 * ⇒ the index is reported MISSING ⇒ the caller fails closed (there is NO
 * schema-blind fallback).
 *
 * Exported for the D34 multi-schema IT — the feature-detect is the unit under
 * test (the migration cannot reach it with an undetermined schema: it stops
 * at the column detect).
 */
export async function hasIndex(db: DatabaseAdapter, dialect: DialectHelper, name: string): Promise<boolean> {
  try {
    if (dialect.engine === 'postgresql') {
      const row = await db.getAsync<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM pg_indexes WHERE indexname = ? AND schemaname = current_schema()`, [name],
      );
      return Number(row?.cnt ?? 0) > 0;
    }
    const row = await db.getAsync<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'index' AND name = ?`, [name],
    );
    return Number(row?.cnt ?? 0) > 0;
  } catch (err) {
    // Fail closed (the index is reported MISSING) but never silent.
    logger.warn({ err, index: name }, '[migration-009] the index probe failed — reported as missing');
    return false;
  }
}

/** The column name of an `ALTER TABLE ... ADD COLUMN` statement. */
function columnOf(sql: string): string {
  const match = /ADD COLUMN(?: IF NOT EXISTS)?\s+(\w+)/i.exec(sql);
  return match ? match[1] : '';
}

/** The index name of a `CREATE INDEX` statement. */
function indexNameOf(sql: string): string {
  const match = /CREATE\s+(?:UNIQUE\s+)?INDEX(?:\s+IF\s+NOT\s+EXISTS)?\s+(\w+)/i.exec(sql);
  return match ? match[1] : '';
}

/** Is the error a "the column already exists" error? */
function isDuplicateColumn(err: unknown): boolean {
  const message = String((err as Error)?.message ?? err).toLowerCase();
  return message.includes('duplicate column') || message.includes('already exists');
}
