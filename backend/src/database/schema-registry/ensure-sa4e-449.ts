/**
 * SA4E-449 — Idempotent schema bootstrap for per-file index status tracking.
 *
 * Creates `index_file_status` table (plus indexes) if it does not exist.
 * DDL is engine-aware (SQLite vs PostgreSQL) and safe to call on every boot.
 * Called once at server startup, after SA4E-101 tables.
 */

import pino from 'pino';
import { getDbAdapter, getActiveEngine } from '../../admin/db/core.js';

const logger = pino({ name: 'sa4e-449-schema' });

/** Ensure SA4E-449 tables exist. Idempotent and safe to call on every boot. */
export async function ensureSa4e449Tables(): Promise<void> {
  const engine = getActiveEngine();
  const tsType = engine === 'postgresql' ? 'TIMESTAMP WITH TIME ZONE' : 'TIMESTAMP';
  const adapter = getDbAdapter();

  const ddl = `
CREATE TABLE IF NOT EXISTS index_file_status (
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
);

CREATE INDEX IF NOT EXISTS idx_ifs_project_status ON index_file_status(project_id, status);
CREATE INDEX IF NOT EXISTS idx_ifs_user_project ON index_file_status(user_id, project_id);
CREATE INDEX IF NOT EXISTS idx_ifs_checksum ON index_file_status(checksum);
CREATE INDEX IF NOT EXISTS idx_ifs_updated_at ON index_file_status(updated_at);
`;

  try {
    await adapter.execAsync(ddl);
    logger.info('[sa4e-449] index_file_status table ensured');
  } catch (err) {
    logger.error({ err }, '[sa4e-449] failed to ensure index_file_status table');
    throw err;
  }
}