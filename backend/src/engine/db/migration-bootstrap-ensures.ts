/**
 * Idempotent schema/index ensures that are re-applied on EVERY migration run.
 *
 * Split out of migrations.ts (BR-18 file-size split) so both files stay within
 * the 200-line standard. These run BEFORE the versioned-migration early return:
 * an already-migrated DB still needs the additive columns/indexes they install.
 */

import pino from 'pino';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { ensureSa4e449Tables } from '../../database/schema-registry/ensure-sa4e-449.js';
import { applyMemorySchema } from './migration-steps.js';
import {
  ensureBodyEmbeddingsUpsertIndex,
  migrateAddFilesProvenanceColumns,
  migrateAddMcpToolsServerColumn,
} from './migration-ensures.js';
import { ensureRelationshipKindConstraint } from './ensure-relationship-kind.js';
import { ensureRefIsolationSchema } from '../../modules/memory/refs/ref-isolation-schema-ensure.js';

const logger = pino({ name: 'migrations' });

/**
 * Idempotent ensures re-applied on EVERY run — they must run BEFORE the
 * versioned-migration early return so already-migrated DBs get them too.
 */
export async function applyIdempotentEnsures(db: DatabaseAdapter): Promise<void> {
  await applySchemaEnsures(db);
  await applyIndexEnsures(db);
}

/** Schema-level ensures (columns + tables) re-applied on every run. */
async function applySchemaEnsures(db: DatabaseAdapter): Promise<void> {
  // Idempotent memory schema execution
  await applyMemorySchema(db);

  // SA4E-42 (PT-01): additive `server` column on mcp_tools.
  await migrateAddMcpToolsServerColumn(db);

  // Provenance columns on files (registerFilesForIndex INSERTs them).
  // Fresh DBs built from SCHEMA_V1 pre-fix lack them because V5's recreate
  // returns early when project_id already exists — so ensure unconditionally.
  await migrateAddFilesProvenanceColumns(db);

  // SA4E-449: per-file index status table. The indexer writes to it on every
  // full-index run, so it belongs to the ENGINE schema bootstrap (not only to
  // the server boot path) — a DB built through runMigrations (DatabaseManager,
  // integration tests) otherwise has no index_file_status table.
  await ensureSa4e449Schema(db);

  // SA4E-481: git-branch/worktree ref_name, archived_at, repo_key, audit table.
  await ensureRefIsolationSchema(db);
}

/** Index-level ensures re-applied on every run (before the early return). */
async function applyIndexEnsures(db: DatabaseAdapter): Promise<void> {
  // SA4E-336: repair the body_embeddings upsert index BEFORE the early return so
  // already-migrated DBs (the ones actually failing) get fixed too.
  await ensureBodyEmbeddingsUpsertIndex(db);

  // SA4E-454: rebuild an existing SQLite `relationships` table that still carries
  // the OLD 6-value kind CHECK (SQLite cannot ALTER a CHECK constraint). Runs
  // BEFORE the versioned-migration early return so already-migrated DBs are fixed.
  await ensureRelationshipKindConstraint(db);
}

/**
 * SA4E-449 — ensure `index_file_status` exists on this engine DB.
 *
 * Non-fatal (like applyMemorySchema) so a DDL problem never blocks the rest of
 * the engine schema; the server bootstrap path still calls ensureSa4e449Tables()
 * directly and therefore keeps its original fail-fast behaviour.
 */
async function ensureSa4e449Schema(db: DatabaseAdapter): Promise<void> {
  try {
    await ensureSa4e449Tables(db);
  } catch (err) {
    logger.warn({ err }, '[migrations] SA4E-449: index_file_status ensure failed (graceful)');
  }
}
