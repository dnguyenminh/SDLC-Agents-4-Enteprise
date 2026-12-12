/**
 * Idempotent schema ensures that are re-applied on EVERY migration run.
 *
 * Split out of migrations.ts (BR-18 file-size split) so both files stay within
 * the 200-line standard. These run BEFORE the versioned-migration early return:
 * an already-migrated DB still needs the additive columns/indexes they install.
 */

import pino from 'pino';
import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { getExistingColumns } from './migration-steps.js';

const logger = pino({ name: 'migrations' });

/**
 * SA4E-42 — add the `server` scoping column to `mcp_tools` for existing DBs.
 * Uses column existence probe instead of a swallow-all catch.
 */
export async function migrateAddMcpToolsServerColumn(db: QueryDatabaseAdapter): Promise<void> {
  const existing = await getExistingColumns(db, 'mcp_tools');
  if (!existing.has('server')) {
    await db.execAsync('ALTER TABLE mcp_tools ADD COLUMN server TEXT');
    logger.error('[migrations] SA4E-42: added mcp_tools.server column');
  }
  await db.execAsync('CREATE INDEX IF NOT EXISTS idx_mcp_tools_server ON mcp_tools(server)');
}

/**
 * Add file-provenance columns to `files` for existing DBs.
 * Uses column existence probe instead of a swallow-all catch.
 */
export async function migrateAddFilesProvenanceColumns(db: QueryDatabaseAdapter): Promise<void> {
  const existing = await getExistingColumns(db, 'files');
  let added = 0;
  for (const col of ['file_created_at TEXT', 'file_author TEXT', 'file_version TEXT']) {
    const name = col.split(' ')[0];
    if (!existing.has(name)) {
      await db.execAsync(`ALTER TABLE files ADD COLUMN ${col}`);
      added++;
    }
  }
  if (added > 0) logger.error(`[migrations] Added ${added} provenance columns to files`);
}

/**
 * SA4E-336 — `symbol_sync_error` root-cause repair.
 *
 * SQLite built `body_embeddings` with UNIQUE(symbol_id, chunk_index) (V3 DDL and
 * the graph migrator), but PegaSymbolSync.storeBodyEmbedding upserts with
 * ON CONFLICT(project_id, symbol_id, chunk_index). SQLite rejects a conflict
 * target that matches no unique index at statement prepare, so EVERY Pega rule
 * sync threw "ON CONFLICT clause does not match any PRIMARY KEY or UNIQUE
 * constraint" and surfaced as `symbol_sync_error` in bulk-check. PostgreSQL
 * already carries this index (SA4E-104, pg-schema-ensure) — SQLite needs the
 * mirror. Safe on existing rows: (symbol_id, chunk_index) uniqueness implies the
 * wider key is unique too. Probe-based and idempotent; SQLite-only (this runner
 * is only invoked for engine === 'sqlite').
 */
export async function ensureBodyEmbeddingsUpsertIndex(db: QueryDatabaseAdapter): Promise<void> {
  const cols = await getExistingColumns(db, 'body_embeddings');
  if (cols.size === 0) return; // table not created yet (V3 / graph migrator create it)
  if (!cols.has('project_id')) {
    // Table predates V5 and V5 never ran — add the scope column the upsert writes.
    await db.execAsync(`ALTER TABLE body_embeddings ADD COLUMN project_id TEXT NOT NULL DEFAULT ''`);
    logger.error('[migrations] SA4E-336: added body_embeddings.project_id');
  }
  if (await hasBodyEmbeddingsUpsertIndex(db)) return;
  await db.execAsync(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_body_embeddings_upsert
     ON body_embeddings(project_id, symbol_id, chunk_index)`,
  );
  logger.error('[migrations] SA4E-336: added body_embeddings(project_id, symbol_id, chunk_index) unique index');
}

/** True when a table exists in the SQLite schema. */
export async function hasTable(db: QueryDatabaseAdapter, name: string): Promise<boolean> {
  const row = await db.getAsync<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`, [name]);
  return row?.name === name;
}

/** True when the V6/V7/V8 engine tables are present. */
export async function hasV6ThroughV8Tables(db: QueryDatabaseAdapter): Promise<boolean> {
  return (await hasTable(db, 'chat_session')) && (await hasTable(db, 'agent_event')) && (await hasTable(db, 'staged_patch'));
}

/** True when a unique index over exactly (project_id, symbol_id, chunk_index) exists. */
async function hasBodyEmbeddingsUpsertIndex(db: QueryDatabaseAdapter): Promise<boolean> {
  const indexes = await db.allAsync<{ name: string; unique: number }>(
    `PRAGMA index_list('body_embeddings')`,
  );
  for (const idx of indexes) {
    if (idx.unique !== 1) continue;
    const cols = await db.allAsync<{ name: string }>(`PRAGMA index_info('${idx.name}')`);
    if (cols.map((c) => c.name).join(',') === 'project_id,symbol_id,chunk_index') return true;
  }
  return false;
}
