/**
 * The model-space guard on the THREE write paths — SA4E-467 integration tests.
 *
 * TDD v3.0 §13.5 G-2 (the W-1 … W-5 matrix) + §4.6.5.
 *
 * The SAME scenario is replayed on EACH of the three write paths: a corpus
 * whose distinct `model` ≠ the active model ⇒ the write is REFUSED ⇒ ZERO
 * rows written (`COUNT(*)` is unchanged — the anti-partial-write assertion).
 * The suite runs against a REAL PostgreSQL with pgvector (the DB is never
 * mocked) inside its OWN schema (the production tables are never touched).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pino from 'pino';
import type { Client } from 'pg';
import { createPgFixture, type PgFixture } from './pg-fixture.js';
import { createPendingTasks, insertVectorTask } from './pg-fixture-tasks.js';
import { NO_PG_REASON, requireDependency } from './skip-guard.js';
import { vectorRuntimeMetrics } from '../ann-circuit-breaker.js';
import { persistLiveEmbedding } from '../vector-writer.js';

const logger = pino({ level: 'silent' });
const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const OTHER_MODEL = 'other/model-v1';

let fixture: PgFixture | null = null;

/** A 384-dim vector (the ONNX width). */
function onnxVector(): number[] {
  return new Array(384).fill(0).map((_, i) => Math.sin(i * 0.01));
}

/** The pgvector literal of a 384-dim vector. */
function literal(): string {
  return `[${new Array(384).fill('0.1').join(',')}]`;
}

/** Insert a searchable row (an embedding + a model). */
async function insertSearchable(client: Client, model: string, entryId: number): Promise<void> {
  await client.query(
    `INSERT INTO knowledge_vectors (entry_id, vector, embedding, model, dimensions, content_hash,
        source, backend_kind, needs_reindex, provenance_source, provenance_confidence)
     VALUES ($1, $2, $3::vector, $4, 384, 'hash', 'documents/SA4E-467', 'onnx', FALSE,
         'legacy_bytea_converted', 'measured')`,
    [entryId, Buffer.alloc(384 * 4), literal(), model],
  );
}

/** The row count of the table (the anti-partial-write measurement). */
async function rowCount(client: Client): Promise<number> {
  const res = await client.query('SELECT COUNT(*)::int AS c FROM knowledge_vectors');
  return Number(res.rows[0].c);
}

/** One planned backfill row (the shape `applyRows` writes). */
function planRow(entryId: number, model: string) {
  return {
    entryId,
    bytes: Buffer.alloc(384 * 4),
    embedding: literal(),
    model,
    dimensions: 384,
    contentHash: 'a'.repeat(64),
    source: 'documents/SA4E-467',
    backendKind: 'onnx',
    needsReindex: false,
    provenanceSource: 'legacy_bytea_converted',
    provenanceConfidence: 'measured',
  };
}

describe('SA4E-467 G-2 the model-space guard on the three write paths (real PostgreSQL)', () => {
  beforeAll(async () => {
    fixture = await createPgFixture();
    if (!fixture) logger.warn('[SA4E-467] no PostgreSQL with pgvector is reachable — the suite is skipped');
  }, 120_000);

  afterAll(async () => {
    await fixture?.cleanup();
    fixture = null;
  });

  it('W-1 — the migration backfill aborts BEFORE the first write (zero rows)', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await pg.client.query('TRUNCATE knowledge_vectors');
    await insertSearchable(pg.client, OTHER_MODEL, 1);
    const { applyBackfill } = await import(
      '../../../../../scripts/kb-vector-store/lib/migrate/migrate-backfill.mjs');
    const before = await rowCount(pg.client);
    await expect(applyBackfill(
      { client: pg.client },
      [planRow(2, MODEL)],
      500,
      { activeModel: MODEL, logger },
    )).rejects.toMatchObject({ code: 'KB_VECTOR_MODEL_MISMATCH' });
    expect(await rowCount(pg.client)).toBe(before);
    const planned = await pg.client.query(
      'SELECT COUNT(*)::int AS c FROM knowledge_vectors WHERE entry_id = 2');
    expect(Number(planned.rows[0].c)).toBe(0);
  });

  it('W-2 — the drain refuses a task whose model ≠ the corpus model (zero write)', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await pg.client.query('TRUNCATE knowledge_vectors');
    await insertSearchable(pg.client, MODEL, 1);
    await createPendingTasks(pg.client, pg.schema, true);
    const taskId = await insertVectorTask(pg.client, pg.schema, 7, 'text');
    const { makeRunner, processBatch } = await import(
      '../../../../../scripts/kb-vector-store/lib/drain/drain-tasks.mjs');
    const report = { completed: 0, failed: 0, deadLettered: 0, errors: [] as unknown[] };
    const before = await rowCount(pg.client);
    await processBatch(
      { client: pg.client },
      makeRunner(pg.client),
      async () => onnxVector(),
      [{ id: taskId, entry_id: 7, payload: '{"text":"text"}', retry_count: 0, max_retries: 3 }],
      report,
      { concurrency: 1, logger, model: OTHER_MODEL },
    );
    expect(await rowCount(pg.client)).toBe(before);
    expect(report.completed).toBe(0);
    expect(JSON.stringify(report.errors)).toContain('KB_VECTOR_MODEL_MISMATCH');
  });

  it('W-3 — the live writer refuses a model mismatch (zero write + the counter)', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await pg.client.query('TRUNCATE knowledge_vectors');
    await insertSearchable(pg.client, OTHER_MODEL, 1);
    const { makeRunner } = await import(
      '../../../../../scripts/kb-vector-store/lib/drain/drain-tasks.mjs');
    const runner = makeRunner(pg.client);
    const before = await rowCount(pg.client);
    const skippedBefore = vectorRuntimeMetrics.snapshot().skipped.model_mismatch;
    await expect(persistLiveEmbedding(runner, logger, {
      entryId: 99, vector: onnxVector(), modelId: MODEL, text: 'summary content',
    })).rejects.toMatchObject({ code: 'KB_VECTOR_MODEL_MISMATCH' });
    expect(await rowCount(pg.client)).toBe(before);
    const written = await pg.client.query(
      'SELECT COUNT(*)::int AS c FROM knowledge_vectors WHERE entry_id = 99');
    expect(Number(written.rows[0].c)).toBe(0);
    expect(vectorRuntimeMetrics.snapshot().skipped.model_mismatch).toBe(skippedBefore + 1);
  });

  it('W-5a — the backfill WRITES when the model matches the corpus', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await pg.client.query('TRUNCATE knowledge_vectors');
    const { applyBackfill } = await import(
      '../../../../../scripts/kb-vector-store/lib/migrate/migrate-backfill.mjs');
    const backfill = await applyBackfill(
      { client: pg.client },
      [planRow(2, MODEL)],
      500,
      { activeModel: MODEL, logger },
    );
    expect(backfill.ok).toBe(true);
    // M12 / T+3-4 — the backfill closes with the index rebuild + the ANALYZE.
    expect(backfill.annIndex.indexRebuiltAfterBackfill).toBe(true);
    const written = await pg.client.query(
      'SELECT model, dimensions FROM knowledge_vectors WHERE entry_id = 2');
    expect(written.rowCount).toBe(1);
    expect(written.rows[0].model).toBe(MODEL);
  });

  it('W-5c — the live writer WRITES when the model matches the corpus', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    await pg.client.query('TRUNCATE knowledge_vectors');
    const { makeRunner } = await import(
      '../../../../../scripts/kb-vector-store/lib/drain/drain-tasks.mjs');
    const runner = makeRunner(pg.client);
    await persistLiveEmbedding(runner, logger, {
      entryId: 42, vector: onnxVector(), modelId: MODEL, text: 'summary content',
    });
    const written = await pg.client.query(
      'SELECT model, embedding IS NOT NULL AS has_embedding, needs_reindex FROM knowledge_vectors WHERE entry_id = 42');
    expect(written.rowCount).toBe(1);
    expect(written.rows[0].model).toBe(MODEL);
    expect(written.rows[0].has_embedding).toBe(true);
    expect(written.rows[0].needs_reindex).toBe(false);
  });
});
