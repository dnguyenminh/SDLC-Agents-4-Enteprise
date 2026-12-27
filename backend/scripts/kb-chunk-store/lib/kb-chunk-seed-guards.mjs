/**
 * kb-chunk-seed-guards.mjs — the guard chain of the UAT seed + recall runner.
 *
 * SA4E-461 BR-W2-16 (TDD §5.8.3 point 4). Every refusal is ONE machine-
 * readable code, ZERO writes and a non-zero exit (the seed writes only after
 * the FULL chain passes). The chain reuses the migration-CLI guards
 * (`cli-contract.ts`) and the connection resolution of `kb-chunk-db.mjs`.
 *
 * The seed is UAT-ONLY by design: prod (`sa4e_db`) is refused HARD — even
 * with `KB_CHUNK_ALLOW_PROD` (the recall corpus has no legitimate prod use;
 * the mission constraint is ZERO-WRITE prod).
 */
import { PostgresAdapter } from '../../../src/database/adapters/PostgresAdapter.ts';
import {
  checkTargetDatabase, checkWriteGuards, targetDatabase, PROD_DATABASE,
} from '../../../src/modules/memory/migrations/chunk/cli-contract.ts';
import { EmbeddingService } from '../../../src/engine/parsers/embedding/EmbeddingService.ts';
import { HASH_BACKEND_MODEL } from '../../../src/modules/memory/vector/provenance.ts';
import { readUatConnection } from '../../db/uat-db-lib.mjs';
import { RefusalError } from './kb-chunk-errors.mjs';

/**
 * Resolve the seed connection — the same three channels as `kb-chunk-db.mjs`
 * (DATABASE_URL, PG*, the repo credential store). NEVER a hardcoded host.
 * The database name comes from the URL (channel 1) or the env target
 * (channels 2/3 — default UAT); the target guard still verifies the MEASURED
 * database, so the connection can never drift from the guarded target.
 */
export function resolveSeedConnection(env = process.env) {
  const database = targetDatabase(env);
  if (env.DATABASE_URL) {
    const url = new URL(env.DATABASE_URL);
    return {
      host: url.hostname, port: Number(url.port || 5432),
      username: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
      database: url.pathname.slice(1) || database, ssl: false,
    };
  }
  if (env.PGHOST && env.PGUSER) {
    return {
      host: env.PGHOST, port: Number(env.PGPORT || 5432), username: env.PGUSER,
      password: env.PGPASSWORD ?? '', database: env.PGDATABASE || database, ssl: false,
    };
  }
  const stored = readUatConnection();
  return {
    host: stored.host, port: stored.port, username: stored.username,
    password: stored.password, database, ssl: false,
  };
}

/** The env-only write guards — they run BEFORE any dial (runner pattern). */
export function assertSeedWriteGuards(env = process.env) {
  const guard = checkWriteGuards(env);
  if (!guard.ok) throw new RefusalError(guard.code, guard.reason, { target: targetDatabase(env) });
}

/**
 * Connect + measure `current_database()` + the target guard. An unreachable
 * endpoint is a refusal (KB_CHUNK_NO_DATABASE), never a partial run.
 */
export async function connectSeedDatabase(env = process.env) {
  const config = resolveSeedConnection(env);
  const adapter = new PostgresAdapter(config);
  try {
    await adapter.connect();
  } catch (err) {
    throw new RefusalError('KB_CHUNK_NO_DATABASE',
      `cannot connect to the target database: ${err?.message ?? err}`);
  }
  try {
    const row = await adapter.getAsync('SELECT current_database() AS db');
    const measured = row?.db;
    // HARD prod refusal — the seed corpus is UAT-only (mission zero-write).
    if (measured === PROD_DATABASE) {
      throw new RefusalError('KB_CHUNK_PROD_NOT_ALLOWED',
        `the UAT seed NEVER writes to prod (measured ${PROD_DATABASE}) — KB_CHUNK_ALLOW_PROD does not apply here`);
    }
    const guard = checkTargetDatabase(env, measured);
    if (!guard.ok) throw new RefusalError(guard.code, guard.reason, { measuredDatabase: measured });
    return { adapter, measuredDatabase: measured, database: targetDatabase(env) };
  } catch (err) {
    await adapter.disconnect().catch((e) => console.error('[cleanup] ' + (e?.message ?? e)));
    throw err;
  }
}

/** The 020 prerequisite — the `project_id` column must exist (READ ONLY). */
export async function assertChunk020Applied(adapter) {
  const rows = await adapter.allAsync(
    `SELECT column_name FROM information_schema.columns
      WHERE table_name = 'knowledge_chunk_vector' AND column_name = 'project_id'`,
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new RefusalError('KB_CHUNK_PREREQUISITE_MISSING',
      'migration 020 is not applied — knowledge_chunk_vector.project_id is missing');
  }
}

/**
 * The entry-upsert prerequisite — migration 005's partial unique index
 * `(source, project_id) WHERE source IS NOT NULL` must exist: the shipped
 * `insertEntryRow` pattern UPSERTs on it (a missing index is a raw 42P10).
 */
export async function assertSourceUniqueIndex(adapter) {
  const rows = await adapter.allAsync(
    `SELECT indexname FROM pg_indexes WHERE indexname = 'idx_ke_source_project_unique'`,
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new RefusalError('KB_CHUNK_PREREQUISITE_MISSING',
      'migration 005 is not applied — idx_ke_source_project_unique is missing '
      + '(the entry upsert of the seed relies on it)');
  }
}

/**
 * The ONNX guard (skip pattern `RecallParaphraseVi.test.ts:42-46`): the hash
 * backend would POISON the corpus (QueryEmbedGuard then refuses every query)
 * — refuse LOUD instead of seeding a meaningless corpus.
 */
export async function assertOnnxBackend() {
  const probe = await EmbeddingService.getInstance().generateEmbeddingDetailed('kiểm tra model');
  if (probe.modelId === HASH_BACKEND_MODEL) {
    throw new RefusalError('KB_CHUNK_HASH_BACKEND',
      'the ONNX embedding model is unavailable (hash fallback active) — '
      + 'the seed/recall would be meaningless (skip, never a silent pass)');
  }
  return probe.modelId;
}

/**
 * The conflict pre-check — an entry of the seed sources already exists in the
 * target project ⇒ refuse (run `--cleanup` first). Without it a re-run would
 * collide with `uq_knowledge_chunk_entry_index` (a raw UNIQUE violation).
 */
export async function assertNoSeedConflict(adapter, projectId, sources) {
  const placeholders = sources.map(() => '?').join(', ');
  const rows = await adapter.allAsync(
    `SELECT source FROM knowledge_entries WHERE project_id = ? AND source IN (${placeholders})`,
    [projectId, ...sources],
  );
  if (Array.isArray(rows) && rows.length > 0) {
    throw new RefusalError('KB_CHUNK_SEED_CONFLICT',
      `${rows.length} seeded source(s) already exist in project ${projectId} — run --cleanup first`);
  }
}
