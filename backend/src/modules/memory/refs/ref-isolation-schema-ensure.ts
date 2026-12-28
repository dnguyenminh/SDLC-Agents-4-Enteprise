/**
 * SA4E-481: Boot-time idempotent schema ensure for SQLite and PostgreSQL.
 * Covers ADR-02 (COALESCE sentinel index), ADR-03 (archived_at), ADR-05 (repo_key),
 * ADR-06 (append-only kb_ref_finalize_audit + triggers), SEC-06 (allowlist), SEC-07, SEC-08.
 */
import pino from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import {
  CHUNK_MIGRATION_NAME,
  CHUNK_MIGRATION_VERSION,
  buildCanonicalVersion10Statements,
  buildChunkSchemaStatements,
} from '../migrations/010-add-knowledge-chunk-ddl.js';
import { computeChunkSchemaChecksum } from '../migrations/chunk/ChunkSchemaLedger.js';

const logger = pino({ name: 'ref-isolation-schema-ensure' });

/** Allowlist for internal SQLite ALTER TABLE helper (SEC-06). */
const ALLOWED_TABLES = new Set(['knowledge_entries', 'knowledge_chunk', 'repository']);

/** Safely execute a non-fatal DDL statement. */
async function execQuiet(db: DatabaseAdapter, sql: string, label: string): Promise<void> {
  try {
    await db.execAsync(sql);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes('duplicate column') && !msg.includes('already exists') && !msg.includes('no such table')) {
      logger.warn({ err, label }, '[ref-schema-ensure] statement warning');
    }
  }
}

/** Add a column on SQLite if missing (table restricted to internal allowlist). */
async function addColumnIfMissingSqlite(
  db: DatabaseAdapter, table: string, colName: string, colType: string,
): Promise<void> {
  if (!ALLOWED_TABLES.has(table)) throw new Error(`Disallowed table in schema ensure: ${table}`);
  try {
    await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${colName} ${colType}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.includes('duplicate column') && !msg.includes('no such table')) throw err;
  }
}

/** Install SQLite append-only audit table + triggers (SEC-08). */
async function ensureAuditTableSqlite(db: DatabaseAdapter): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS kb_ref_finalize_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL, ref_name TEXT NOT NULL, merged_into TEXT NOT NULL,
      actor TEXT NOT NULL, trigger_source TEXT NOT NULL,
      verification_source TEXT NOT NULL CHECK (verification_source IN ('git-remote', 'client-git', 'manual-override')),
      merge_status TEXT NOT NULL CHECK (merge_status IN ('merged', 'unverified')),
      merge_commit_sha TEXT, merged_at TEXT, pr_url TEXT, checked_by TEXT,
      override INTEGER NOT NULL DEFAULT 0,
      promote_count INTEGER NOT NULL DEFAULT 0, supersede_count INTEGER NOT NULL DEFAULT 0,
      archive_count INTEGER NOT NULL DEFAULT 0,
      idempotency_key TEXT, payload_hash TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
  await db.execAsync('CREATE INDEX IF NOT EXISTS idx_krfa_project_ref ON kb_ref_finalize_audit(project_id, ref_name, created_at DESC)');
  await db.execAsync('CREATE UNIQUE INDEX IF NOT EXISTS uq_krfa_idempotency_key ON kb_ref_finalize_audit(idempotency_key) WHERE idempotency_key IS NOT NULL');
  await db.execAsync(`CREATE TRIGGER IF NOT EXISTS trg_krfa_no_update BEFORE UPDATE ON kb_ref_finalize_audit BEGIN SELECT RAISE(ABORT, 'kb_ref_finalize_audit is append-only'); END`);
  await db.execAsync(`CREATE TRIGGER IF NOT EXISTS trg_krfa_no_delete BEFORE DELETE ON kb_ref_finalize_audit BEGIN SELECT RAISE(ABORT, 'kb_ref_finalize_audit is append-only'); END`);
}

/** Install PostgreSQL append-only audit table + trigger (ADR-06). */
async function ensureAuditTablePostgres(db: DatabaseAdapter): Promise<void> {
  await execQuiet(db, `
    CREATE TABLE IF NOT EXISTS kb_ref_finalize_audit (
      id SERIAL PRIMARY KEY,
      project_id TEXT NOT NULL, ref_name TEXT NOT NULL, merged_into TEXT NOT NULL,
      actor TEXT NOT NULL, trigger_source TEXT NOT NULL,
      verification_source TEXT NOT NULL CHECK (verification_source IN ('git-remote', 'client-git', 'manual-override')),
      merge_status TEXT NOT NULL CHECK (merge_status IN ('merged', 'unverified')),
      merge_commit_sha TEXT, merged_at TIMESTAMPTZ, pr_url TEXT, checked_by TEXT,
      override BOOLEAN NOT NULL DEFAULT FALSE,
      promote_count INTEGER NOT NULL DEFAULT 0, supersede_count INTEGER NOT NULL DEFAULT 0,
      archive_count INTEGER NOT NULL DEFAULT 0,
      idempotency_key TEXT, payload_hash TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `, 'pg:krfa-table');
  await execQuiet(db, 'CREATE INDEX IF NOT EXISTS idx_krfa_project_ref ON kb_ref_finalize_audit(project_id, ref_name, created_at DESC)', 'pg:krfa-idx');
  await execQuiet(db, 'CREATE UNIQUE INDEX IF NOT EXISTS uq_krfa_idempotency_key ON kb_ref_finalize_audit(idempotency_key) WHERE idempotency_key IS NOT NULL', 'pg:krfa-uq');
  await execQuiet(db, `CREATE OR REPLACE FUNCTION deny_krfa_mutation() RETURNS TRIGGER AS $$ BEGIN RAISE EXCEPTION 'kb_ref_finalize_audit is append-only'; END; $$ LANGUAGE plpgsql`, 'pg:krfa-fn');
  await execQuiet(db, 'DROP TRIGGER IF EXISTS trg_krfa_immutable ON kb_ref_finalize_audit', 'pg:krfa-drop-trg');
  await execQuiet(db, 'CREATE TRIGGER trg_krfa_immutable BEFORE UPDATE OR DELETE ON kb_ref_finalize_audit FOR EACH ROW EXECUTE FUNCTION deny_krfa_mutation()', 'pg:krfa-trg');
}

/** Check for legacy PG duplicates / empty strings before creating COALESCE unique index (SEC-07). */
async function warnPgDuplicates(db: DatabaseAdapter): Promise<void> {
  try {
    const empty = await db.getAsync<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM knowledge_entries WHERE project_id = '' OR ref_name = ''`, [],
    );
    if (empty && empty.c > 0) logger.warn({ count: empty.c }, '[ref-schema-ensure] PG has empty-string project_id/ref_name rows');
    const dups = await db.getAsync<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM (SELECT 1 FROM knowledge_entries WHERE source IS NOT NULL GROUP BY COALESCE(project_id,''), COALESCE(ref_name,''), source HAVING COUNT(*) > 1) d`, [],
    );
    if (dups && dups.c > 0) logger.warn({ count: dups.c }, '[ref-schema-ensure] PG has duplicate (project_id, ref_name, source) rows');
  } catch (err) {
    logger.debug({ err }, '[ref-schema-ensure] PG duplicate pre-check skipped');
  }
}

/** Ensure SQLite ref-isolation schema idempotently. */
async function ensureSqlite(db: DatabaseAdapter): Promise<void> {
  await addColumnIfMissingSqlite(db, 'knowledge_entries', 'ref_name', 'TEXT');
  await addColumnIfMissingSqlite(db, 'knowledge_entries', 'archived_at', 'TEXT DEFAULT NULL');
  await execQuiet(db, 'CREATE INDEX IF NOT EXISTS idx_ke_project_ref ON knowledge_entries(project_id, ref_name)', 'sqlite:idx-ke-ref');
  for (const stmt of buildChunkSchemaStatements('sqlite')) {
    await execQuiet(db, stmt, 'sqlite:chunk-ddl');
  }
  const canonical = buildCanonicalVersion10Statements('sqlite');
  const checksum = computeChunkSchemaChecksum(canonical);
  await db.runAsync(
    `INSERT OR IGNORE INTO kb_schema_ledger (version, name, applied_by, backup_ref, statement_count, checksum)
     VALUES (?, ?, 'ref-isolation-schema-ensure', 'sqlite-bootstrap', ?, ?)`,
    [CHUNK_MIGRATION_VERSION, CHUNK_MIGRATION_NAME, canonical.length, checksum],
  ).catch((err) => logger.warn({ err }, '[ref-schema-ensure] ledger seed warning'));
  await addColumnIfMissingSqlite(db, 'knowledge_chunk', 'ref_name', 'TEXT');
  await execQuiet(db, 'CREATE INDEX IF NOT EXISTS idx_kc_project_ref ON knowledge_chunk(project_id, ref_name)', 'sqlite:idx-kc-ref');
  await addColumnIfMissingSqlite(db, 'repository', 'repo_key', 'TEXT');
  await execQuiet(db, 'CREATE UNIQUE INDEX IF NOT EXISTS uq_repository_project_repo_key ON repository(project_id, repo_key) WHERE repo_key IS NOT NULL', 'sqlite:uq-repo-key');
  await ensureAuditTableSqlite(db);
}

/** Ensure PostgreSQL ref-isolation schema idempotently. */
async function ensurePostgres(db: DatabaseAdapter): Promise<void> {
  await execQuiet(db, 'ALTER TABLE knowledge_entries ADD COLUMN IF NOT EXISTS ref_name TEXT', 'pg:ke-ref');
  await execQuiet(db, 'ALTER TABLE knowledge_entries ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ DEFAULT NULL', 'pg:ke-archived-at');
  await execQuiet(db, 'CREATE INDEX IF NOT EXISTS idx_ke_project_ref ON knowledge_entries(project_id, ref_name)', 'pg:idx-ke-ref');
  await warnPgDuplicates(db);
  await execQuiet(db, `CREATE UNIQUE INDEX IF NOT EXISTS uq_ke_proj_ref_source ON knowledge_entries (COALESCE(project_id, ''), COALESCE(ref_name, ''), source) WHERE source IS NOT NULL`, 'pg:uq-ke-ref');
  await execQuiet(db, 'ALTER TABLE knowledge_chunk ADD COLUMN IF NOT EXISTS ref_name TEXT', 'pg:kc-ref');
  await execQuiet(db, 'CREATE INDEX IF NOT EXISTS idx_kc_project_ref ON knowledge_chunk(project_id, ref_name)', 'pg:idx-kc-ref');
  await execQuiet(db, 'ALTER TABLE repository ADD COLUMN IF NOT EXISTS repo_key TEXT', 'pg:repo-key');
  await execQuiet(db, 'CREATE UNIQUE INDEX IF NOT EXISTS uq_repository_project_repo_key ON repository(project_id, repo_key) WHERE repo_key IS NOT NULL', 'pg:uq-repo-key');
  await ensureAuditTablePostgres(db);
}

/** Boot-time idempotent schema ensure for SA4E-481 (SQLite + PostgreSQL). */
export async function ensureRefIsolationSchema(db: DatabaseAdapter): Promise<void> {
  try {
    if (db.getEngine() === 'postgresql') await ensurePostgres(db);
    else await ensureSqlite(db);
  } catch (err) {
    logger.warn({ err }, '[ref-schema-ensure] Ref isolation schema ensure failed (non-fatal)');
  }
}
