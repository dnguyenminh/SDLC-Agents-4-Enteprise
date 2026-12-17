/**
 * P1 — a QUARANTINED live write CLEARS the stale pgvector value — SA4E-467.
 *
 * The bug: `withPgVector` depended on `pgVector !== null` ⇒ a quarantined
 * write (`needs_reindex = true`) OMITTED the `embedding` column ⇒ the
 * `ON CONFLICT (entry_id) DO UPDATE` had no `embedding = excluded.embedding`
 * ⇒ the row KEPT its old ONNX embedding while it was flagged
 * `needs_reindex = true` ⇒ V-1b / G-1 was broken (a `needs_reindex` row must
 * have `embedding IS NULL`).
 *
 * The evidence is a REAL PostgreSQL with pgvector (the fixture's own schema —
 * the production tables are never touched): the row is read back AFTER the
 * write, so the assertion is on the stored state, not on the generated SQL.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import pino from 'pino';
import { createPgFixture, type PgFixture } from './pg-fixture.js';
import { requireDependency, NO_PG_REASON } from './skip-guard.js';
import { persistLiveEmbedding, resetEmbeddingColumnProbe } from '../vector-writer.js';

const logger = pino({ level: 'silent' });
const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

let fixture: PgFixture | null = null;

beforeAll(async () => {
  fixture = await createPgFixture();
});

afterAll(async () => {
  await fixture?.cleanup();
  fixture = null;
});

beforeEach(async () => {
  await fixture?.client.query('TRUNCATE knowledge_vectors');
});

/** A 384-dim pgvector literal (the column is `vector(384)`). */
function pgVectorLiteral(): string {
  return `[${new Array(384).fill('0').join(',')}]`;
}

/** Seed a SEARCHABLE row (an embedding NOT NULL + `needs_reindex = false`). */
async function seedSearchableRow(entryId: number): Promise<void> {
  await fixture!.client.query(
    `INSERT INTO knowledge_vectors (entry_id, vector, embedding, model, dimensions, content_hash,
        source, backend_kind, needs_reindex, provenance_source, provenance_confidence)
     VALUES ($1, $2, $3::vector, $4, 384, 'seed', 'src', 'onnx', FALSE, 'live_onnx', 'measured')`,
    [entryId, Buffer.alloc(1536), pgVectorLiteral(), MODEL],
  );
}

/** The stored state of one row (the three facts the fix is about). */
async function readRow(entryId: number): Promise<Record<string, unknown>> {
  const res = await fixture!.client.query(
    `SELECT embedding IS NULL AS embedding_cleared,
            needs_reindex,
            vector IS NOT NULL AS vector_written
       FROM knowledge_vectors WHERE entry_id = $1`,
    [entryId],
  );
  return res.rows[0] as Record<string, unknown>;
}

describe('SA4E-467 P1 — the quarantined write CLEARS the stale embedding', () => {
  it('a row that falls back to `needs_reindex = true` ends with `embedding IS NULL`', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    resetEmbeddingColumnProbe(pg.adapter);
    await seedSearchableRow(1);
    // The payload is NOT comparable (3 dims, not 384) ⇒ `needs_reindex = true`.
    await persistLiveEmbedding(pg.adapter, logger, {
      entryId: 1, vector: [0.1, 0.2, 0.3], modelId: MODEL, text: 'a summary',
    });
    const row = await readRow(1);
    expect(row.embedding_cleared).toBe(true);
    expect(row.needs_reindex).toBe(true);
    // The cross-engine bytea vector is STILL written (the row is not lost).
    expect(row.vector_written).toBe(true);
  });

  it('a comparable write still stores a NOT NULL embedding (no regression)', async (ctx) => {
    const pg = requireDependency(ctx, fixture, NO_PG_REASON);
    resetEmbeddingColumnProbe(pg.adapter);
    await seedSearchableRow(2);
    const vector = new Array(384).fill(0).map((_, i) => Math.sin(i * 0.01));
    await persistLiveEmbedding(pg.adapter, logger, {
      entryId: 2, vector, modelId: MODEL, text: 'a summary',
    });
    const res = await pg.client.query(
      'SELECT embedding IS NULL AS cleared, needs_reindex FROM knowledge_vectors WHERE entry_id = $1',
      [2],
    );
    expect(res.rows[0].cleared).toBe(false);
    expect(res.rows[0].needs_reindex).toBe(false);
  });
});
