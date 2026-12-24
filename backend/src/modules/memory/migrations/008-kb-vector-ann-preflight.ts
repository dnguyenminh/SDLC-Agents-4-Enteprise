/**
 * 008-kb-vector-ann-preflight — the engine/extension pre-flight of the pgvector migration.
 *
 * SA4E-467 (TDD §4.8.2.1 P-2 / P-3 / P-4). Runs BEFORE any DDL: a non-PostgreSQL
 * target, an old PostgreSQL or a missing/old pgvector aborts with zero writes.
 * Split out of `008-kb-vector-ann.ts` (20-line function / 200-line file gates).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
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
/** The measured engine metadata, before any DDL ran. */
export interface PgVectorPreflightInfo {
  pgVersion: string;
  pgMajor: number;
  pgvectorVersion: string;
  database: string;
}
/**
 * Run the version gate.
 * @param adapter the target database (must be PostgreSQL).
 * @param options.createExtensionIfMissing G-6: ONLY the explicit DBA path creates the extension.
 * @throws KbVectorMigrationError with a machine-readable code when the target is unusable.
 */
export async function preflightPgVector(
  adapter: DatabaseAdapter,
  options: { createExtensionIfMissing?: boolean } = {},
): Promise<PgVectorPreflightInfo> {
  assertPostgres(adapter);
  const { pgVersion, pgMajor } = await readPgVersion(adapter);
  const dbRow = await adapter.getAsync<{ db: string }>('SELECT current_database() AS db');
  const database = dbRow?.db ?? '';
  const creationAttempted = options.createExtensionIfMissing === true;
  const extVersion = await ensureExtension(adapter, creationAttempted, { database, pgVersion });
  if (compareSemver(extVersion, MIN_PGVECTOR) < 0) {
    throw new KbVectorMigrationError(
      PGVECTOR_ERRORS.PGVECTOR_TOO_OLD,
      `kb-vector-ann: pgvector ${MIN_PGVECTOR}+ is required (measured ${extVersion})`,
      { pgvectorVersion: extVersion, database, pgVersion },
    );
  }
  return { pgVersion, pgMajor, pgvectorVersion: extVersion, database };
}
/** The PostgreSQL scripts refuse to run against any other engine. */
function assertPostgres(adapter: DatabaseAdapter): void {
  if (adapter.getEngine() === 'postgresql') return;
  throw new KbVectorMigrationError(
    'KB_VECTOR_WRONG_DATABASE',
    'kb-vector-ann: the PostgreSQL scripts refuse to run against a non-PostgreSQL target',
    { engine: adapter.getEngine() },
  );
}
/** Read and gate the PostgreSQL major version. */
async function readPgVersion(adapter: DatabaseAdapter): Promise<{ pgVersion: string; pgMajor: number }> {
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
  return { pgVersion, pgMajor };
}
/**
 * Return the installed pgvector version; create the extension only on the
 * explicit DBA path (G-6). The startup ensure NEVER creates it ⇒ a target
 * without pgvector fails with `KB_VECTOR_EXTENSION_MISSING`; `KB_VECTOR_NO_PGVECTOR`
 * is the code of the explicit creation path that still yielded no usable extension.
 */
async function ensureExtension(
  adapter: DatabaseAdapter, creationAttempted: boolean, measured: { database: string; pgVersion: string },
): Promise<string> {
  let extVersion = await readExtensionVersion(adapter);
  if (!extVersion && creationAttempted) {
    await exec(adapter, 'CREATE EXTENSION IF NOT EXISTS vector');
    extVersion = await readExtensionVersion(adapter);
  }
  if (extVersion) return extVersion;
  throw new KbVectorMigrationError(
    creationAttempted ? PGVECTOR_ERRORS.NO_PGVECTOR : PGVECTOR_ERRORS.EXTENSION_MISSING,
    creationAttempted
      ? 'kb-vector-ann: the pgvector extension is missing — install it before migrating'
      : 'kb-vector-ann: the pgvector extension is missing — the startup ensure never creates it '
        + '(a DBA action): install pgvector out-of-band and restart',
    measured,
  );
}
