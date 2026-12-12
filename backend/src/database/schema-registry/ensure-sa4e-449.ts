/**
 * SA4E-449 — Idempotent schema bootstrap for per-file index status tracking.
 *
 * Creates `index_file_status` table (plus indexes) if it does not exist.
 * DDL is engine-aware (SQLite vs PostgreSQL) and safe to call on every boot.
 *
 * Adapter-parameterized (same pattern as ensureEngineV6Pg / ensureEngineIndexSchema):
 * the server bootstrap passes the global adapter, the engine migration runner
 * passes its own adapter. Every connection that owns the engine schema therefore
 * owns the SA4E-449 tables too — otherwise the indexer fails with
 * "no such table: index_file_status" on a DB built through runMigrations().
 */

import pino from 'pino';
import type { DatabaseAdapter, DatabaseEngine } from '../adapters/DatabaseAdapter.js';

const logger = pino({ name: 'sa4e-449-schema' });

/** Ensure SA4E-449 tables exist on the given adapter. Idempotent + safe on every boot. */
export async function ensureSa4e449Tables(adapter: DatabaseAdapter): Promise<void> {
  const ddl = buildSa4e449Ddl(adapter.getEngine());
  try {
    await adapter.execAsync(ddl);
    logger.info('[sa4e-449] index_file_status table ensured');
  } catch (err) {
    logger.error({ err }, '[sa4e-449] failed to ensure index_file_status table');
    throw err;
  }
}

/** Timestamp column type: PostgreSQL keeps the timezone, SQLite uses plain TIMESTAMP. */
function timestampType(engine: DatabaseEngine): string {
  return engine === 'postgresql' ? 'TIMESTAMP WITH TIME ZONE' : 'TIMESTAMP';
}

/** index_file_status table DDL (idempotent). */
function tableDdl(tsType: string): string {
  return `CREATE TABLE IF NOT EXISTS index_file_status (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    relative_path TEXT NOT NULL,
    checksum TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING','INDEXING','INDEXED','FAILED','SYNCED')),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    indexed_at ${tsType},
    synced_at ${tsType},
    created_at ${tsType} NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at ${tsType} NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, project_id, relative_path)
);`;
}

/** index_file_status index DDL (idempotent). */
function indexDdl(): string {
  return `CREATE INDEX IF NOT EXISTS idx_ifs_project_status ON index_file_status(project_id, status);
CREATE INDEX IF NOT EXISTS idx_ifs_user_project ON index_file_status(user_id, project_id);
CREATE INDEX IF NOT EXISTS idx_ifs_checksum ON index_file_status(checksum);
CREATE INDEX IF NOT EXISTS idx_ifs_updated_at ON index_file_status(updated_at);`;
}

/** Full SA4E-449 DDL for the target engine (table + indexes). */
function buildSa4e449Ddl(engine: DatabaseEngine): string {
  const tsType = timestampType(engine);
  return `${tableDdl(tsType)}\n${indexDdl()}`;
}
