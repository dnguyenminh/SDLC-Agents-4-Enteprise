/**
 * 008-kb-vector-ann-guard — the version gate of the pgvector migration.
 *
 * SA4E-467 (TDD §4.3, §4.8.2.1 P-2 / P-3 / P-4). The gate runs BEFORE any
 * DDL: an engine without a usable pgvector never receives a partial schema.
 *
 * The helpers live in their own module so the migration file keeps its size
 * budget.
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';

/** The minimum PostgreSQL major version this migration depends on (TDD §4.3). */
export const MIN_PG_MAJOR = 12;

/** The minimum pgvector version (the `vector(N)` type + HNSW). */
export const MIN_PGVECTOR = '0.5.0';

/**
 * The SQLSTATE codes meaning "already exists / nothing to do". `42P01` (undefined
 * table) is deliberately NOT here: a missing table is a real failure, never idempotent.
 */
export const IDEMPOTENT_SQLSTATES = new Set(['42P07', '42710', '42701']);

/** The machine-readable abort codes (TDD §4.8.2.1). */
export const PGVECTOR_ERRORS = {
  NO_PGVECTOR: 'KB_VECTOR_NO_PGVECTOR',
  PGVECTOR_TOO_OLD: 'KB_VECTOR_PGVECTOR_TOO_OLD',
  UNSUPPORTED_PG_VERSION: 'KB_VECTOR_UNSUPPORTED_PG_VERSION',
  /**
   * G-6 (TDD v3.0) — the `vector` extension is MISSING and the caller did not
   * ask for its creation.
   *
   * The startup ensure NEVER creates an extension (a DBA action, executed
   * out-of-band) ⇒ a target without pgvector fails with THIS code.
   * `KB_VECTOR_NO_PGVECTOR` stays the code of the SCRIPT pre-flight (the
   * operator surface) — the two codes are deliberately distinct.
   */
  EXTENSION_MISSING: 'KB_VECTOR_EXTENSION_MISSING',
} as const;

/** A migration abort carrying a machine-readable code (TDD §5.5). */
export class KbVectorMigrationError extends Error {
  constructor(readonly code: string, message: string, readonly measured: Record<string, unknown> = {}) {
    super(message);
    this.name = 'KbVectorMigrationError';
  }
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
