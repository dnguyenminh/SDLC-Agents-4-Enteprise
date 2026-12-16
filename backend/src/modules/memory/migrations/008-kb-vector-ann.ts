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
import {
  MIGRATE_008_ANN_INDEX_STATEMENTS,
  MIGRATE_008_IVFFLAT_STATEMENTS,
  MIGRATE_008_STATEMENTS,
} from './008-kb-vector-ann-ddl.js';
import {
  compareSemver,
  exec,
  KbVectorMigrationError,
  MIN_PG_MAJOR,
  MIN_PGVECTOR,
  parsePgMajor,
  PGVECTOR_ERRORS,
  readExtensionVersion,
} from './008-kb-vector-ann-guard.js';

export {
  compareSemver,
  exec,
  IDEMPOTENT_SQLSTATES,
  KbVectorMigrationError,
  MIN_PG_MAJOR,
  MIN_PGVECTOR,
  parsePgMajor,
  PGVECTOR_ERRORS,
  readExtensionVersion,
} from './008-kb-vector-ann-guard.js';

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
   * missing.
   *
   * G-6 (TDD v3.0) — the DEFAULT is `false` and the STARTUP ensure keeps it
   * `false`: the creation of an extension is a DBA action, never a side effect
   * of the server boot. A target without pgvector therefore fails with
   * `KB_VECTOR_EXTENSION_MISSING` (the startup-ensure code) — the script
   * pre-flight keeps its own code, `KB_VECTOR_NO_PGVECTOR`.
   */
  readonly createExtensionIfMissing?: boolean;
  /** Run the ivfflat fallback index (only when HNSW is unavailable). */
  readonly useIvfflatFallback?: boolean;
  /**
   * Build the ANN index in the SAME run (M12).
   *
   * The startup ensure passes `false`: the index must be built AFTER the
   * backfill and the re-embed, never on an empty table (TDD §4.3 N6).
   */
  readonly buildAnnIndex?: boolean;
}

/** Compare two `major.minor.patch` strings; returns <0, 0, >0. */
/**
 * The DDL statements of the migration, in execution order (TDD §4.3).
 *
 * M12 (TDD §4.3 N6): the HNSW index is **NOT** part of this list. The index
 * must be built (or REINDEXed) AFTER the backfill and the re-embed — an
 * index created on an empty table and filled row-by-row holds a weaker graph
 * ⇒ the published recall would be pessimistic (see
 * `MIGRATE_008_ANN_INDEX_STATEMENTS`).
 */
export {
  HNSW_INDEX_NAME,
  MIGRATE_008_ANN_INDEX_STATEMENTS,
  MIGRATE_008_IVFFLAT_STATEMENTS,
  MIGRATE_008_STATEMENTS,
} from './008-kb-vector-ann-ddl.js';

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
  if (!extVersion && options.createExtensionIfMissing === true) {
    // G-6 — ONLY the explicit DBA path creates the extension.
    await exec(adapter, 'CREATE EXTENSION IF NOT EXISTS vector');
    extVersion = await readExtensionVersion(adapter);
  }
  if (!extVersion) {
    // G-6 — the startup ensure NEVER creates the extension ⇒ a target without
    // pgvector fails with `KB_VECTOR_EXTENSION_MISSING` (the DBA must install
    // it out-of-band). `KB_VECTOR_NO_PGVECTOR` stays the code of the explicit
    // creation path that still did not yield a usable extension.
    const creationAttempted = options.createExtensionIfMissing === true;
    throw new KbVectorMigrationError(
      creationAttempted ? PGVECTOR_ERRORS.NO_PGVECTOR : PGVECTOR_ERRORS.EXTENSION_MISSING,
      creationAttempted
        ? 'kb-vector-ann: the pgvector extension is missing — install it before migrating'
        : 'kb-vector-ann: the pgvector extension is missing — the startup ensure never creates it '
          + '(a DBA action): install pgvector out-of-band and restart',
      { database, pgVersion },
    );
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
  // M12: the ANN index is built AFTER the backfill and the re-embed
  // (`buildKbVectorAnnIndex`). The startup ensure therefore only guarantees
  // the columns and the operational indexes — it never creates the index on
  // an empty table.
  if (options.buildAnnIndex !== false) {
    statements.push(...(await buildKbVectorAnnIndex(adapter, {
      useIvfflatFallback: options.useIvfflatFallback,
    })));
  }

  return { pgVersion, pgMajor, pgvectorVersion: extVersion, database, statements };
}

/**
 * M12 — build (or rebuild) the ANN index AFTER the backfill.
 *
 * The index is created when it does not exist and REINDEXed when the startup
 * ensure already created it. `ANALYZE` closes the sequence.
 */
export async function buildKbVectorAnnIndex(
  adapter: DatabaseAdapter,
  options: { useIvfflatFallback?: boolean } = {},
): Promise<string[]> {
  const executed: string[] = [];
  for (const sql of MIGRATE_008_ANN_INDEX_STATEMENTS) {
    await exec(adapter, sql);
    executed.push(sql.trim().split('\n')[0]);
  }
  if (options.useIvfflatFallback) {
    for (const sql of MIGRATE_008_IVFFLAT_STATEMENTS) {
      await exec(adapter, sql);
      executed.push(sql.trim().split('\n')[0]);
    }
  }
  return executed;
}
