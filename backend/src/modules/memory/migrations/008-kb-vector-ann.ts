/**
 * 008-kb-vector-ann — the pgvector / HNSW migration — SA4E-467 (TDD §4.3).
 *
 * Idempotent by construction: every statement is `IF NOT EXISTS` or a
 * column-add that tolerates an existing column. The version gate runs BEFORE
 * any DDL so an engine without a usable pgvector never receives a partial
 * schema (TDD §4.8.2.1 P-3 / P-4).
 *
 * OWNED BY SA4E-467 — the file is listed in the TDD §5.6.1 ownership matrix.
 */

import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';

/** The minimum PostgreSQL major version this migration depends on (TDD §4.3). */
export const MIN_PG_MAJOR = 12;

/** The minimum pgvector version (the `vector(N)` type + HNSW). */
export const MIN_PGVECTOR = '0.5.0';

/** The pgvector SQLSTATE codes meaning "already exists / nothing to do". */
export const IDEMPOTENT_SQLSTATES = new Set(['42P07', '42710', '42701', '42P01']);

/** The machine-readable abort codes (TDD §4.8.2.1). */
export const PGVECTOR_ERRORS = {
  NO_PGVECTOR: 'KB_VECTOR_NO_PGVECTOR',
  PGVECTOR_TOO_OLD: 'KB_VECTOR_PGVECTOR_TOO_OLD',
  UNSUPPORTED_PG_VERSION: 'KB_VECTOR_UNSUPPORTED_PG_VERSION',
} as const;

/** A migration abort carrying a machine-readable code (TDD §5.5). */
export class KbVectorMigrationError extends Error {
  constructor(readonly code: string, message: string, readonly measured: Record<string, unknown> = {}) {
    super(message);
    this.name = 'KbVectorMigrationError';
  }
}

/** The measured engine metadata of one migration run (TDD §4.8.2.1). */
export interface PgVectorMigrationInfo {
  pgVersion: string;
  pgMajor: number;
  pgvectorVersion: string;
  database: string;
  statements: string[];
}

/** The options of the migration. */
export interface Migrate008Options {
  /**
   * Attempt `CREATE EXTENSION IF NOT EXISTS vector` when the extension is
   * missing (the startup path). The CLI pre-flight sets it to `false`: the
   * creation of an extension is a DBA action, never a script side effect.
   */
  readonly createExtensionIfMissing?: boolean;
  /** Run the ivfflat fallback index (only when HNSW is unavailable). */
  readonly useIvfflatFallback?: boolean;
}

/** Compare two `major.minor.patch` strings; returns <0, 0, >0. */
export function compareSemver(a: string, b: string): number {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** The pg major version of a `SELECT version()` result. */
export function parsePgMajor(versionText: string): number {
  const match = /PostgreSQL\s+(\d+)/i.exec(versionText);
  return match ? Number(match[1]) : 0;
}

/** The DDL statements of the migration, in execution order (TDD §4.3). */
export const MIGRATE_008_STATEMENTS: readonly string[] = [
  `ALTER TABLE knowledge_vectors
     ADD COLUMN IF NOT EXISTS embedding vector(384)`,
  `ALTER TABLE knowledge_vectors
     ADD COLUMN IF NOT EXISTS content_hash          TEXT NOT NULL DEFAULT '',
     ADD COLUMN IF NOT EXISTS source                TEXT,
     ADD COLUMN IF NOT EXISTS backend_kind          TEXT NOT NULL DEFAULT 'onnx',
     ADD COLUMN IF NOT EXISTS needs_reindex         BOOLEAN NOT NULL DEFAULT FALSE,
     ADD COLUMN IF NOT EXISTS provenance_source     TEXT,
     ADD COLUMN IF NOT EXISTS provenance_confidence TEXT,
     ADD COLUMN IF NOT EXISTS embedded_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_kv_entry_uidx ON knowledge_vectors(entry_id)`,
  `CREATE INDEX IF NOT EXISTS idx_kv_embedding_hnsw
     ON knowledge_vectors USING hnsw (embedding vector_cosine_ops)
     WITH (m = 16, ef_construction = 64)`,
  `CREATE INDEX IF NOT EXISTS idx_kv_needs_reindex ON knowledge_vectors(needs_reindex)
     WHERE needs_reindex`,
  `CREATE INDEX IF NOT EXISTS idx_kv_model ON knowledge_vectors(model)`,
];

/** The ivfflat fallback statements (TDD §4.3). */
export const MIGRATE_008_IVFFLAT_STATEMENTS: readonly string[] = [
  `CREATE INDEX IF NOT EXISTS idx_kv_embedding_ivfflat
     ON knowledge_vectors USING ivfflat (embedding vector_cosine_ops)
     WITH (lists = 100)`,
  `ANALYZE knowledge_vectors`,
];

/**
 * Run the 008 migration.
 *
 * The version gate runs FIRST (TDD §4.8.2.1 P-2 / P-3 / P-4): a missing or
 * too-old pgvector aborts with zero writes — the schema is never left in a
 * half-migrated state.
 */
export async function migrate008KbVectorAnn(
  adapter: DatabaseAdapter,
  options: Migrate008Options = {},
): Promise<PgVectorMigrationInfo> {
  if (adapter.getEngine() !== 'postgresql') {
    throw new KbVectorMigrationError(
      'KB_VECTOR_WRONG_DATABASE',
      'kb-vector-ann: the PostgreSQL scripts refuse to run against a non-PostgreSQL target',
      { engine: adapter.getEngine() },
    );
  }

  const versionRow = await adapter.getAsync<{ version: string }>('SELECT version() AS version');
  const pgVersion = versionRow?.version ?? '';
  const pgMajor = parsePgMajor(pgVersion);
  if (pgMajor < MIN_PG_MAJOR) {
    throw new KbVectorMigrationError(
      PGVECTOR_ERRORS.UNSUPPORTED_PG_VERSION,
      `kb-vector-ann: PostgreSQL ${MIN_PG_MAJOR}+ is required (measured ${pgVersion})`,
      { pgVersion, pgMajor },
    );
  }

  const dbRow = await adapter.getAsync<{ db: string }>('SELECT current_database() AS db');
  const database = dbRow?.db ?? '';

  let extVersion = await readExtensionVersion(adapter);
  if (!extVersion) {
    if (options.createExtensionIfMissing !== false) {
      await exec(adapter, 'CREATE EXTENSION IF NOT EXISTS vector');
      extVersion = await readExtensionVersion(adapter);
    }
    if (!extVersion) {
      throw new KbVectorMigrationError(
        PGVECTOR_ERRORS.NO_PGVECTOR,
        'kb-vector-ann: the pgvector extension is missing — install it before migrating',
        { database, pgVersion },
      );
    }
  }
  if (compareSemver(extVersion, MIN_PGVECTOR) < 0) {
    throw new KbVectorMigrationError(
      PGVECTOR_ERRORS.PGVECTOR_TOO_OLD,
      `kb-vector-ann: pgvector ${MIN_PGVECTOR}+ is required (measured ${extVersion})`,
      { pgvectorVersion: extVersion, database, pgVersion },
    );
  }

  const statements: string[] = [];
  for (const sql of MIGRATE_008_STATEMENTS) {
    await exec(adapter, sql);
    statements.push(sql.trim().split('\n')[0]);
  }
  if (options.useIvfflatFallback) {
    for (const sql of MIGRATE_008_IVFFLAT_STATEMENTS) {
      await exec(adapter, sql);
      statements.push(sql.trim().split('\n')[0]);
    }
  }
  await exec(adapter, 'ANALYZE knowledge_vectors');
  statements.push('ANALYZE knowledge_vectors');

  return { pgVersion, pgMajor, pgvectorVersion: extVersion, database, statements };
}

/** Read the installed pgvector version (empty string when absent). */
export async function readExtensionVersion(adapter: DatabaseAdapter): Promise<string> {
  const row = await adapter.getAsync<{ extversion: string }>(
    "SELECT extversion FROM pg_extension WHERE extname = 'vector'",
  );
  return row?.extversion ?? '';
}

/**
 * Execute a DDL statement; the "already exists" SQLSTATEs are ignored, every
 * other error is re-thrown so the caller sees the real failure (TDD §5.5).
 */
export async function exec(adapter: DatabaseAdapter, sql: string): Promise<void> {
  try {
    await adapter.runAsync(sql, []);
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code && IDEMPOTENT_SQLSTATES.has(code)) return;
    throw err;
  }
}
