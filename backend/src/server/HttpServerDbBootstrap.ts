/**
 * Startup database bootstrap (extracted from HttpServer.start()).
 * SA4E-101: persistent index-status tables, migrations, stale-op recovery and
 * periodic cleanup scheduling. Failures are non-fatal: progress reporting
 * degrades gracefully (in-memory) instead of blocking server start.
 */

import { getDbAdapter } from '../admin/db/core.js';
import { ensureEngineIndexSchema } from '../database/schema-registry/ensure-engine-schema.js';
import { ensureSa4e101Tables } from '../database/schema-registry/ensure-sa4e-101.js';
import { ensureSa4e300Cleanup } from '../database/schema-registry/ensure-sa4e-300.js';
import { ensureSa4e302UniqueGraphEdges } from '../database/schema-registry/ensure-sa4e-302.js';
import { ensureSa4e303DropUnusedTables } from '../database/schema-registry/ensure-sa4e-303.js';
import { ensureSa4e449Tables } from '../database/schema-registry/ensure-sa4e-449.js';
import {
  runStartupInterruptDetection,
  startInterruptDetectionScheduler,
} from '../engine/indexer/startup-interrupt-detector.js';
import { runMigrations } from '../engine/db/migrations.js';
import { runGraphMigrations } from '../engine/graph/migrator.js';
import { ensurePostgresIndexSchema } from '../database/migration/pg-schema-ensure.js';
import { ensureEngineV6Pg } from '../database/schema-registry/ensure-engine-v6-pg.js';
import { DialectHelper } from '../database/dialect/DialectHelper.js';
import { CleanupScheduler } from '../engine/indexer/cleanup-scheduler.js';
import type { Logger } from 'pino';

/**
 * Run all startup DB work: schema ensure, migrations, pending_tasks rebuild,
 * stale-op interrupt detection and cleanup scheduler start.
 * @returns the started CleanupScheduler (caller owns stopping it), if any.
 */
export async function runDbBootstrap(logger: Logger): Promise<CleanupScheduler | undefined> {
  try {
    await ensureStartupSchema(logger);
    await recoverInterruptedOperations();
    await ensureCleanupSchema();
    const cleanupScheduler = new CleanupScheduler();
    cleanupScheduler.start();
    return cleanupScheduler;
  } catch (err) {
    logger.error(
      { err },
      '[startup] SA4E-101/449 persistence init failed — progress will not survive restart',
    );
    return undefined;
  }
}

/** Startup schema: engine schema + engine migrations + SA4E-101/449 tables. */
async function ensureStartupSchema(logger: Logger): Promise<void> {
  await ensureEngineIndexSchema();
  await runEngineMigrations(logger);
  await ensureSa4e101Tables();
  await ensureSa4e449Tables(getDbAdapter());
}

/** Stale-op interrupt detection + periodic re-arm. */
async function recoverInterruptedOperations(): Promise<void> {
  await runStartupInterruptDetection();
  // Periodic re-arm: the boot pass above runs once, so an operation
  // killed <60s before the restart used to stay `running` forever.
  startInterruptDetectionScheduler();
}

/** Legacy cleanup + graph-edge uniqueness + unused-table ensures. */
async function ensureCleanupSchema(): Promise<void> {
  await ensureSa4e300Cleanup();
  await ensureSa4e302UniqueGraphEdges();
  await ensureSa4e303DropUnusedTables();
}

/** Engine-specific migrations: SQLite rebuilds pending_tasks; PG ensures schema. */
async function runEngineMigrations(logger: Logger): Promise<void> {
  const adapter = getDbAdapter();
  const engine = adapter.getEngine();
  if (engine === 'sqlite') {
    await runMigrations(adapter, process.env.CODE_INTEL_PROJECT_ID || 'default');
    await runGraphMigrations(adapter);
    await rebuildPendingTasksWithoutFk(adapter, logger);
  } else if (engine === 'postgresql') {
    await ensurePostgresIndexSchema(adapter);
    await ensureEngineV6Pg(adapter);
  }
}

/** SA4E-171/266: pending_tasks shape without the FK to knowledge_entries. */
const PENDING_TASKS_NO_FK_DDL = `
      CREATE TABLE IF NOT EXISTS pending_tasks_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        task_type TEXT NOT NULL,
        entry_id INTEGER NOT NULL,
        status TEXT NOT NULL,
        payload TEXT,
        error TEXT,
        error_message TEXT,
        retry_count INTEGER DEFAULT 0,
        max_retries INTEGER DEFAULT 3,
        project_id TEXT,
        priority INTEGER DEFAULT 0,
        created_at TEXT,
        started_at TEXT,
        completed_at TEXT,
        updated_at TEXT,
        claimed_at TEXT,
        dead_lettered_at TEXT,
        content_hash TEXT DEFAULT '',
        next_attempt_at TEXT,
        error_class TEXT,
        UNIQUE (id)
      )
    `;

/**
 * The columns of `pending_tasks` — the FULL set.
 *
 * SA4E-468 (N6): the list was missing `dead_lettered_at`, `error_message`,
 * `updated_at` and `claimed_at` ⇒ the SQLite rebuild (it runs on EVERY
 * startup) DROPPED them ⇒ `markDeadLettered` failed closed ⇒ the dead-letter
 * did not work on SQLite at all. The three backlog columns of the migration
 * `009-pending-task-backlog` are listed too — the rebuild must not drop them.
 */
const PENDING_TASKS_COLUMNS = [
  'id', 'task_type', 'entry_id', 'status', 'payload', 'error', 'error_message',
  'retry_count', 'max_retries', 'project_id', 'priority', 'created_at',
  'started_at', 'completed_at', 'updated_at', 'claimed_at', 'dead_lettered_at',
  'content_hash', 'next_attempt_at', 'error_class',
];

/**
 * SA4E-171: Recreate pending_tasks without FK to knowledge_entries (SQLite cannot DROP CONSTRAINT)
 * SA4E-266 §3.1: Use INSERT OR REPLACE for atomic migration — no data loss on crash
 * SA4E-468 (N6): the copy is COLUMN-AWARE — only the columns the live table
 * actually has are copied, so a legacy table (without the 009 columns) is
 * migrated without losing the new schema and without failing the rebuild.
 */
export async function rebuildPendingTasksWithoutFk(
  adapter: ReturnType<typeof getDbAdapter>, logger: Logger,
): Promise<void> {
  try {
    const existing = await readPendingTaskColumns(adapter);
    const copyColumns = PENDING_TASKS_COLUMNS.filter((column) => existing.has(column));
    const columnList = copyColumns.join(', ');
    await adapter.allAsync<any>(`SELECT ${columnList} FROM pending_tasks`);
    await adapter.execAsync(PENDING_TASKS_NO_FK_DDL);
    await adapter.runAsync(
      `INSERT OR REPLACE INTO pending_tasks_new (${columnList}) SELECT ${columnList} FROM pending_tasks`,
      []
    );
    await adapter.execAsync(`DROP TABLE IF EXISTS pending_tasks`);
    await adapter.execAsync(`ALTER TABLE pending_tasks_new RENAME TO pending_tasks`);
    logger.info({ columns: copyColumns.length }, '[startup] pending_tasks migrated with INSERT OR REPLACE');
  } catch (e) {
    logger.warn({ e }, '[startup] pending_tasks migration failed');
  }
}

/** The columns the live `pending_tasks` table actually has. */
async function readPendingTaskColumns(
  adapter: ReturnType<typeof getDbAdapter>,
): Promise<Set<string>> {
  const dialect = new DialectHelper(adapter.getEngine());
  const rows = await adapter.allAsync<{ name: string }>(
    dialect.columnExistsQuery('pending_tasks'),
  );
  return new Set(rows.map((row) => row.name));
}
