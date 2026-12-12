/**
 * Migration runner — sequential, versioned schema migrations.
 * Each migration is applied once and tracked in schema_version table.
 * SA4E-53: Uses QueryDatabaseAdapter instead of a raw Database handle.
 * Versioned step implementations (V1–V4) live in ./migration-steps.js;
 * the V5 multi-tenant step lives in ./migration-v5.js.
 * Idempotent re-applied ensures live in ./migration-ensures.js.
 */

import pino from 'pino';
import type { DatabaseAdapter, QueryDatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { ensureSa4e449Tables } from '../../database/schema-registry/ensure-sa4e-449.js';
import { SCHEMA_V1 } from './schema.js';
import { applyMigrationV5 } from './migration-v5.js';
import { applyMigrationV6 } from './migration-v6.js';
import { applyMigrationV7 } from './migration-v7.js';
import { applyMigrationV8 } from './migration-v8.js';
import {
  applyGraphMigrationsSync,
  applyMemorySchema,
  applyMigration,
  applyMigrationV2,
  applyMigrationV4,
  type Migration,
} from './migration-steps.js';
import {
  ensureBodyEmbeddingsUpsertIndex,
  hasTable,
  hasV6ThroughV8Tables,
  migrateAddFilesProvenanceColumns,
  migrateAddMcpToolsServerColumn,
} from './migration-ensures.js';

// Backward-compatible re-exports: these helpers moved to ./migration-ensures.js
// (file-size split) but stay importable from migrations.js.
export {
  ensureBodyEmbeddingsUpsertIndex,
  migrateAddFilesProvenanceColumns,
  migrateAddMcpToolsServerColumn,
} from './migration-ensures.js';

const logger = pino({ name: 'migrations' });

const MIGRATIONS: Migration[] = [
  { version: 1, description: 'Initial schema with FTS5', sql: SCHEMA_V1 },
];

/** Get current schema version from database. */
export async function getCurrentVersion(db: QueryDatabaseAdapter): Promise<number> {
  try {
    const row = await db.getAsync<{ v: number | null }>(
      'SELECT MAX(version) as v FROM schema_version',
    );
    return row?.v ?? 0;
  } catch {
    return 0;
  }
}

/** Run all pending migrations sequentially. */
export async function runMigrations(db: DatabaseAdapter, legacyProjectId: string = 'default'): Promise<void> {
  await applyIdempotentEnsures(db);

  const current = await getCurrentVersion(db);
  const pending = MIGRATIONS.filter(m => m.version > current);

  if (pending.length === 0 && current >= 8 && await hasV6ThroughV8Tables(db)) {
    logger.error('[migrations] Schema up to date');
    return;
  }

  await applyPendingMigrations(db, pending, current, legacyProjectId);
}

/**
 * Idempotent ensures re-applied on EVERY run — they must run BEFORE the
 * versioned-migration early return so already-migrated DBs get them too.
 */
async function applyIdempotentEnsures(db: DatabaseAdapter): Promise<void> {
  // Idempotent memory schema execution
  await applyMemorySchema(db);

  // SA4E-42 (PT-01): additive `server` column on mcp_tools.
  await migrateAddMcpToolsServerColumn(db);

  // Provenance columns on files (registerFilesForIndex INSERTs them).
  // Fresh DBs built from SCHEMA_V1 pre-fix lack them because V5's recreate
  // returns early when project_id already exists — so ensure unconditionally.
  await migrateAddFilesProvenanceColumns(db);

  // SA4E-336: repair the body_embeddings upsert index BEFORE the early return so
  // already-migrated DBs (the ones actually failing) get fixed too.
  await ensureBodyEmbeddingsUpsertIndex(db);

  // SA4E-449: per-file index status table. The indexer writes to it on every
  // full-index run, so it belongs to the ENGINE schema bootstrap (not only to
  // the server boot path) — a DB built through runMigrations (DatabaseManager,
  // integration tests) otherwise has no index_file_status table.
  await ensureSa4e449Schema(db);
}

/** Apply the versioned migration steps that are still pending. */
async function applyPendingMigrations(
  db: DatabaseAdapter, pending: Migration[], current: number, legacyProjectId: string,
): Promise<void> {
  await applyPendingVersions(db, pending);
  await applyLegacyVersions(db, current, legacyProjectId);
  await applyV6ThroughV8(db, current);

  // SA4E-336: fresh DBs create body_embeddings in the V3 block above (and V5
  // backfills project_id) — index them once the table definitely exists.
  await ensureBodyEmbeddingsUpsertIndex(db);
}

/** Apply the versioned schema migrations that are still pending. */
async function applyPendingVersions(db: DatabaseAdapter, pending: Migration[]): Promise<void> {
  for (const migration of pending) {
    logger.error(`[migrations] Applying v${migration.version}: ${migration.description}`);
    await applyMigration(db, migration);
  }
}

/** Apply the V2..V5 migrations (columns / graph / memory / multi-tenant). */
async function applyLegacyVersions(
  db: DatabaseAdapter, current: number, legacyProjectId: string,
): Promise<void> {
  // Always run V2 column migration (idempotent)
  if (current < 2) {
    await applyMigrationV2(db);
  }

  await applyGraphMigrationsIfNeeded(db, current);

  // Run V4 memory table recreation
  if (current < 4) {
    await applyMigrationV4(db);
  }

  // Run V5 multi-tenant isolation (SA4E-41)
  if (current < 5) {
    await applyMigrationV5(db, legacyProjectId);
  }
}

/** Run V3 graph migrations (KSA-145/153/169) — idempotent. */
async function applyGraphMigrationsIfNeeded(db: DatabaseAdapter, current: number): Promise<void> {
  if (current >= 3) return;
  try {
    await applyGraphMigrationsSync(db);
  } catch (err) {
    logger.error({ err }, '[migrations] V3 graph migration error (graceful):');
  }
}

/** Run V6/V7/V8 engine migrations (16K snapshot model + agent/SSE/staged-patch). */
async function applyV6ThroughV8(db: DatabaseAdapter, current: number): Promise<void> {
  // Run V6 16K data model (SA4E-413) — additive snapshot/revision tables
  if (current < 6 || !(await hasTable(db, 'chat_session'))) {
    await applyMigrationV6(db);
  }

  // Run V7 (SA4E-411 DEV-FIX-1) — agent_event / nullable sfr_id for DBs already at v6 + trigger hardening
  if (current < 7 || !(await hasTable(db, 'agent_event'))) {
    await applyMigrationV7(db);
  }

  // SA4E-411 DEV-FIX-2: per-run SSE event sequence (agent_event.run_seq)
  if (current < 8 || !(await hasTable(db, 'staged_patch'))) {
    await applyMigrationV8(db);
  }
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
