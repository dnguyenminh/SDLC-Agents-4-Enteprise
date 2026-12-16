/**
 * The write-path guards of the KB vector store — SA4E-467 integration tests.
 *
 * B2 (RE-A-2) + M9 + M12 against a REAL PostgreSQL with pgvector. The suite
 * runs inside its OWN schema (the production tables are never touched).
 *
 * The B2 branch is tested against a REAL database (not a mock): the guard
 * reads the distinct models of the searchable corpus and aborts the write
 * with ZERO writes.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pino from 'pino';
import { createPgFixture, type PgFixture } from './pg-fixture.js';
import { NO_PG_REASON, requireDependency } from './skip-guard.js';

const logger = pino({ level: 'silent' });
const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

let fixture: PgFixture | null = null;

/** Insert a searchable row (an embedding + a model). */
async function insertSearchable(model: string, entryId: number): Promise<void> {
  await fixture!.client.query(
    `INSERT INTO knowledge_vectors (entry_id, vector, embedding, model, dimensions, content_hash,
        source, backend_kind, needs_reindex, provenance_source, provenance_confidence)
     VALUES ($1, $2, $3::vector, $4, 384, 'hash', 'documents/SA4E-467', 'onnx', FALSE,
        'legacy_bytea_converted', 'measured')`,
    [entryId, Buffer.alloc(384 * 4), `[${new Array(384).fill('0.1').join(',')}]`, model],
  );
}

/**
 * Create the `pending_tasks` table INSIDE the fixture schema.
 *
 * The table is qualified with the schema name: the search path also contains
 * `public` (the UAT table) ⇒ an unqualified CREATE would be skipped
 * (`IF NOT EXISTS` sees the visible relation) and the test would run against
 * the UAT table.
 */
async function createPendingTasks(schema: string, withContentHash = true): Promise<void> {
  await fixture!.client.query(
    `CREATE TABLE IF NOT EXISTS "${schema}".pending_tasks (
       id SERIAL PRIMARY KEY, task_type TEXT, entry_id INTEGER, status TEXT, payload TEXT,
       retry_count INTEGER DEFAULT 0, max_retries INTEGER DEFAULT 3, priority INTEGER DEFAULT 0,
       error TEXT, started_at TIMESTAMPTZ, completed_at TIMESTAMPTZ,
       created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()${withContentHash ? ', content_hash TEXT' : ''})`);
}

describe('SA4E-467 B2/M9/M12 the write-path guards (real PostgreSQL + pgvector)', () => {
  beforeAll(async () => {
    fixture = await createPgFixture();
    if (!fixture) logger.warn('[SA4E-467] no PostgreSQL with pgvector is reachable — the suite is skipped');
  }, 120_000);

  afterAll(async () => {
    await fixture?.cleanup();
    fixture = null;
  });

  it('B2 — the drain guard REFUSES a write into a corpus of another model (zero writes)', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await pg.client.query('TRUNCATE knowledge_vectors');
    await insertSearchable('other/model-v1', 1);
    const { assertModelSpace } = await import(
      '../../../../../scripts/kb-vector-store/lib/guard/model-space.mjs');
    const before = await pg.client.query('SELECT COUNT(*)::int AS c FROM knowledge_vectors');
    await expect(assertModelSpace(pg.client, MODEL, logger)).rejects.toMatchObject({
      code: 'KB_VECTOR_MODEL_MISMATCH',
    });
    const after = await pg.client.query('SELECT COUNT(*)::int AS c FROM knowledge_vectors');
    expect(after.rows[0].c).toBe(before.rows[0].c);
  });

  it('B2 — the drain guard PASSES when the corpus model is the active model', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await pg.client.query('TRUNCATE knowledge_vectors');
    await insertSearchable(MODEL, 2);
    const { assertModelSpace } = await import(
      '../../../../../scripts/kb-vector-store/lib/guard/model-space.mjs');
    const guard = await assertModelSpace(pg.client, MODEL, logger);
    expect(guard.ok).toBe(true);
    expect(guard.corpusModels).toEqual([MODEL]);
  });

  it('B2 — a QUARANTINED row (no embedding) does not create a second space', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await pg.client.query('TRUNCATE knowledge_vectors');
    await pg.client.query(
      `INSERT INTO knowledge_vectors (entry_id, model, dimensions, content_hash, backend_kind,
          needs_reindex, provenance_source)
       VALUES (3, 'sin-hash-fallback', 384, 'hash', 'hash', TRUE, 'legacy_bytea_hash_space')`);
    const { assertModelSpace } = await import(
      '../../../../../scripts/kb-vector-store/lib/guard/model-space.mjs');
    const guard = await assertModelSpace(pg.client, MODEL, logger);
    expect(guard.ok).toBe(true);
    expect(guard.corpusModels).toEqual([]);
  });

  it('M9 — the requeue feature-detects pending_tasks.content_hash', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    const { hasPendingTaskContentHash } = await import(
      '../../../../../scripts/kb-vector-store/lib/migrate/migrate-apply.mjs');
    await createPendingTasks(pg.schema, true);
    expect(await hasPendingTaskContentHash({ client: pg.client })).toBe(true);
    await pg.client.query(`ALTER TABLE "${pg.schema}".pending_tasks DROP COLUMN content_hash`);
    expect(await hasPendingTaskContentHash({ client: pg.client })).toBe(false);
  });

  it('M12 — the DDL creates the columns and the index is built AFTER the backfill', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    const { applyDdl, buildAnnIndex } = await import(
      '../../../../../scripts/kb-vector-store/lib/migrate/migrate-apply.mjs');
    // The index is dropped in the FIXTURE schema only — the search path also
    // contains `public` (the pgvector type must stay resolvable) ⇒ an
    // unqualified DROP would hit the UAT index of the public schema.
    await pg.client.query(`DROP INDEX IF EXISTS "${pg.schema}"."idx_kv_embedding_hnsw"`);
    await applyDdl({ client: pg.client });
    const before = await pg.client.query(
      "SELECT COUNT(*)::int AS c FROM pg_indexes WHERE indexname = 'idx_kv_embedding_hnsw' AND schemaname = current_schema()");
    expect(before.rows[0].c).toBe(0);
    const result = await buildAnnIndex({ client: pg.client });
    expect(result.indexRebuiltAfterBackfill).toBe(true);
    expect(result.action).toBe('created');
    const after = await pg.client.query(
      "SELECT COUNT(*)::int AS c FROM pg_indexes WHERE indexname = 'idx_kv_embedding_hnsw' AND schemaname = current_schema()");
    expect(after.rows[0].c).toBe(1);
    const rebuilt = await buildAnnIndex({ client: pg.client });
    expect(rebuilt.action).toBe('reindexed');
  }, 120_000);

  it('M10 — a FAILED task carries no completed_at (the real drain path)', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await createPendingTasks(pg.schema, true);
    const inserted = await pg.client.query(
      `INSERT INTO "${pg.schema}".pending_tasks (task_type, entry_id, status, payload)
       VALUES ('VECTOR_EMBEDDING', 1, 'PENDING', '{"text":"x"}') RETURNING id`);
    const id = inserted.rows[0].id;
    const { processBatch, makeRunner } = await import(
      '../../../../../scripts/kb-vector-store/lib/drain/drain-tasks.mjs');
    const report = { completed: 0, failed: 0, deadLettered: 0, errors: [] as unknown[] };
    // The embedder fails ⇒ the task lands in the FAILED branch (the unknown
    // error class ⇒ `retry_with_backoff`, NOT a dead-letter).
    await processBatch(
      { client: pg.client },
      makeRunner(pg.client),
      async () => { throw new Error('boom'); },
      [{ id, entry_id: 1, payload: '{"text":"x"}', retry_count: 0, max_retries: 3 }],
      report,
      { concurrency: 1, logger, model: MODEL },
    );
    expect(report.failed).toBe(1);
    const row = await pg.client.query(
      `SELECT status, completed_at, retry_count FROM "${pg.schema}".pending_tasks WHERE id = $1`, [id]);
    expect(row.rows[0].status).toBe('FAILED');
    expect(row.rows[0].completed_at).toBeNull();
    expect(Number(row.rows[0].retry_count)).toBe(1);
  });
});
