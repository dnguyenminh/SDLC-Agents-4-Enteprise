/**
 * SA4E-411 DEV-FIX-1 — Migration V7 (additive; V6 history is NOT edited).
 *
 * Why V7: V6 was edited in place after release (agent_event added, code_chunk.sfr_id
 * made nullable). Runner only applies V6 when version < 6, so DBs already at v6 never
 * received those changes. V7 brings every v6 DB to the same shape:
 *  - agent_event table (IF NOT EXISTS)
 *  - code_chunk.sfr_id nullable (table rebuild when the legacy NOT NULL is detected)
 *  - same-snapshot ownership triggers that V6 lacked (413-B1)
 *  - snapshot immutability triggers (SEC-09)
 * Idempotent: safe to re-run.
 */

import type { QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import pino from 'pino';
import { buildV7TriggerSql } from './migration-v7-triggers.js';
import { withTransaction } from './tx.js';

const logger = pino({ name: 'migration-v7' });

const AGENT_EVENT_DDL = `
CREATE TABLE IF NOT EXISTS agent_event (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id   TEXT NOT NULL,
  agent_run_id TEXT NOT NULL REFERENCES agent_run(id),
  type         TEXT NOT NULL,
  payload_json TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_16k_aevent_run ON agent_event(agent_run_id, id);
`;

const CODE_CHUNK_V7_DDL = `
CREATE TABLE code_chunk_v7 (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL,
  snapshot_id TEXT NOT NULL REFERENCES code_index_snapshot(id),
  symbol_id   TEXT REFERENCES code_symbol(id),
  sfr_id      TEXT REFERENCES source_file_revision(id),
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  start_line  INTEGER NOT NULL CHECK (start_line >= 0),
  end_line    INTEGER NOT NULL CHECK (end_line >= start_line),
  content_ref TEXT,
  token_count INTEGER CHECK (token_count IS NULL OR token_count >= 0),
  UNIQUE (snapshot_id, sfr_id, chunk_index)
);`;

const CODE_CHUNK_INDEXES = `
CREATE INDEX IF NOT EXISTS idx_16k_chunk_snapshot ON code_chunk(snapshot_id);
CREATE INDEX IF NOT EXISTS idx_16k_chunk_symbol   ON code_chunk(symbol_id);
CREATE INDEX IF NOT EXISTS idx_16k_chunk_sfr      ON code_chunk(sfr_id);
CREATE TRIGGER IF NOT EXISTS trg_16k_chunk_symbol_i
BEFORE INSERT ON code_chunk WHEN NEW.symbol_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'SA4E-413: code_chunk.symbol_id must belong to the same snapshot')
  WHERE NOT EXISTS (SELECT 1 FROM code_symbol s WHERE s.id = NEW.symbol_id AND s.snapshot_id = NEW.snapshot_id);
END;
CREATE TRIGGER IF NOT EXISTS trg_16k_chunk_symbol_u
BEFORE UPDATE OF symbol_id ON code_chunk WHEN NEW.symbol_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'SA4E-413: code_chunk.symbol_id must belong to the same snapshot')
  WHERE NOT EXISTS (SELECT 1 FROM code_symbol s WHERE s.id = NEW.symbol_id AND s.snapshot_id = NEW.snapshot_id);
END;`;

/** True when a legacy v6 DB still has `code_chunk.sfr_id NOT NULL`. */
async function chunkSfrIsNotNull(db: QueryDatabaseAdapter): Promise<boolean> {
  const cols = await db.allAsync<{ name: string; notnull: number }>(`PRAGMA table_info(code_chunk)`);
  return cols.some((c) => c.name === 'sfr_id' && c.notnull === 1);
}

/**
 * SQLite cannot DROP NOT NULL: rebuild (12-step procedure). foreign_keys must be OFF
 * (no-op inside a transaction) so dropping the parent does not cascade-check code_embedding.
 * Errors propagate — withTransaction rolls the rebuild back.
 */
async function rebuildCodeChunkNullableSfr(db: QueryDatabaseAdapter): Promise<void> {
  await db.execAsync('PRAGMA foreign_keys = OFF; PRAGMA legacy_alter_table = ON;');
  try {
    await withTransaction(db, async () => {
      await db.execAsync(`DROP TABLE IF EXISTS code_chunk_v7;${CODE_CHUNK_V7_DDL}`);
      await db.execAsync(`INSERT INTO code_chunk_v7 SELECT id, project_id, snapshot_id, symbol_id, sfr_id,
        chunk_index, start_line, end_line, content_ref, token_count FROM code_chunk`);
      await db.execAsync('DROP TABLE code_chunk; ALTER TABLE code_chunk_v7 RENAME TO code_chunk;');
      await db.execAsync(CODE_CHUNK_INDEXES);
    });
  } finally {
    await db.execAsync('PRAGMA legacy_alter_table = OFF; PRAGMA foreign_keys = ON;');
  }
}

/** Apply V7. Additive/idempotent; never touches legacy F2 tables. */
export async function applyMigrationV7(db: QueryDatabaseAdapter): Promise<void> {
  try {
    await db.execAsync(AGENT_EVENT_DDL);
    if (await chunkSfrIsNotNull(db)) await rebuildCodeChunkNullableSfr(db);
    await db.execAsync(buildV7TriggerSql());
    await db.runAsync('INSERT OR REPLACE INTO schema_version (version) VALUES (?)', [7]);
    logger.info('[migrations] V7: agent_event, nullable code_chunk.sfr_id, ownership + immutability triggers');
  } catch (err) {
    logger.error({ err }, '[migrations] V7 error:');
    throw err;
  }
}
