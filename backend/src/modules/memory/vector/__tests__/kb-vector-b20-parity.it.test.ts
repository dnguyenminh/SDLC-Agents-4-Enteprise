/**
 * SA4E-467 B-20 + A.9 — the project predicate of the KB vector read path, and the
 * SQLite <-> PostgreSQL top-k parity on the SAME vectors.
 *
 * - SQLite (in memory): the exact-scan strategy with and without the predicate.
 * - PostgreSQL (UAT, own schema — never prod): the HNSW/ANN strategy with the
 *   predicate; the top-k must equal the SQLite top-k (tolerance 1e-4).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pino from 'pino';
import { SqliteAdapter } from '../../../../database/adapters/SqliteAdapter.js';
import { MEMORY_SCHEMA } from '../../schema/index.js';
import { migrate008KbVectorAnn } from '../../migrations/008-kb-vector-ann.js';
import { KbVectorStore } from '../vector-store.js';
import { VectorSearchService } from '../vector-search.js';
import { createPgFixture, type PgFixture } from './pg-fixture.js';
import { literalOf, onnxBytes } from './vector-fixtures.js';
import { NO_PG_REASON, requireDependency } from './skip-guard.js';

const logger = pino({ level: 'silent' });
const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
/** Entries 1..6 belong to project A, 7..12 to project B (explicit ids — same on both engines). */
const SEEDS = Array.from({ length: 12 }, (_, i) => ({ id: i + 1, project: i < 6 ? 'proj-a' : 'proj-b' }));
const QUERY = toFloats(onnxBytes(2));

/** Decode a float32 Buffer (honours the pooled-buffer byteOffset). */
function toFloats(buf: Buffer): Float32Array {
  return Float32Array.from(new Float32Array(buf.buffer, buf.byteOffset, 384));
}

let sqlite: SqliteAdapter;
let pg: PgFixture | null = null;

describe('SA4E-467 B-20 project predicate + A.9 SQLite/PG parity', () => {
  beforeAll(async () => {
    sqlite = new SqliteAdapter(':memory:');
    await sqlite.connect();
    await sqlite.exec(MEMORY_SCHEMA);
    for (const seed of SEEDS) {
      await sqlite.runAsync(
        `INSERT INTO knowledge_entries (id, content, summary, type, project_id) VALUES (?, 'c', ?, 'CONTEXT', ?)`,
        [seed.id, `s${seed.id}`, seed.project]);
      await sqlite.runAsync(
        `INSERT INTO knowledge_vectors (entry_id, vector, model, dimensions, content_hash, backend_kind, needs_reindex)
         VALUES (?, ?, ?, 384, 'h', 'onnx', 0)`, [seed.id, onnxBytes(seed.id), MODEL]);
    }
    pg = await createPgFixture();
    if (pg) await seedPg(pg);
  }, 120_000);

  afterAll(async () => {
    await sqlite.disconnect();
    await pg?.cleanup();
  });

  const service = (db: SqliteAdapter | PgFixture['adapter']) =>
    new VectorSearchService(new KbVectorStore(db, logger), logger);

  it('B20-01: the predicate narrows the exact scan to the project (SQLite)', async () => {
    const result = await service(sqlite).search(QUERY, { projectId: 'proj-a', limit: 20 });
    expect(result.hits.length).toBe(6);
    for (const hit of result.hits) expect(hit.entryId).toBeLessThanOrEqual(6);
  });

  it('B20-02: without a project the unfiltered corpus is read (admin/benchmark path only)', async () => {
    const result = await service(sqlite).search(QUERY, { limit: 20 });
    expect(result.hits.length).toBe(12);
  });

  it('B20-03/A.9: PG ANN with the predicate returns only the project and the SAME top-k as SQLite', async (ctx) => {
    const fixture = requireDependency(ctx, pg, NO_PG_REASON);
    const sqliteTop = (await service(sqlite).search(QUERY, { projectId: 'proj-a', limit: 5 })).hits;
    const pgResult = await service(fixture.adapter).search(QUERY, { projectId: 'proj-a', limit: 5, efSearch: 100 });
    expect(pgResult.hits.map((h) => h.entryId)).toEqual(sqliteTop.map((h) => h.entryId));
    pgResult.hits.forEach((hit, i) => expect(Math.abs(hit.score - sqliteTop[i].score)).toBeLessThan(1e-4));
    for (const hit of pgResult.hits) expect(hit.entryId).toBeLessThanOrEqual(6);
  }, 60_000);

  it('B20-04: PG exact fallback (no HNSW) keeps the predicate too', async (ctx) => {
    const fixture = requireDependency(ctx, pg, NO_PG_REASON);
    await fixture.client.query('DROP INDEX IF EXISTS idx_kv_embedding_hnsw');
    const result = await service(fixture.adapter).search(QUERY, { projectId: 'proj-b', limit: 20 });
    expect(result.degraded).toBe(true);
    expect(result.hits.length).toBe(6);
    for (const hit of result.hits) expect(hit.entryId).toBeGreaterThan(6);
  }, 60_000);
});

/** Seed the same rows into the PG fixture and build the HNSW index. */
async function seedPg(fixture: PgFixture): Promise<void> {
  for (const seed of SEEDS) {
    const bytes = onnxBytes(seed.id);
    await fixture.client.query(
      `INSERT INTO knowledge_entries (id, summary, content, type, project_id) VALUES ($1, $2, 'c', 'CONTEXT', $3)`,
      [seed.id, `s${seed.id}`, seed.project]);
    await fixture.client.query(
      `INSERT INTO knowledge_vectors (entry_id, vector, embedding, model, dimensions, content_hash, backend_kind, needs_reindex)
       VALUES ($1, $2, $3::vector, $4, 384, 'h', 'onnx', FALSE)`,
      [seed.id, bytes, literalOf(bytes), MODEL]);
  }
  await migrate008KbVectorAnn(fixture.adapter);
}
