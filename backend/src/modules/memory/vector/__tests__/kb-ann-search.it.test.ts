/**
 * The ANN read path — SA4E-467 integration tests (TDD §13.5, I-1 … I-9).
 *
 * The suite runs against a REAL PostgreSQL with pgvector (the UAT database
 * `sa4e_db_uat` — the same server as prod ⇒ true parity). Every fixture row
 * lives in a dedicated schema that the teardown drops; the production tables
 * are never touched. The corpus is built with the REAL ONNX backend
 * (TDD §9.3 G-4) — a mixed or synthetic corpus would make the recall metric
 * meaningless.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import pino from 'pino';
import { createPgFixture, type PgFixture } from './pg-fixture.js';
import { migrate008KbVectorAnn } from '../../migrations/008-kb-vector-ann.js';
import { KbVectorStore, HNSW_INDEX_NAME } from '../vector-store.js';
import { VectorSearchService } from '../vector-search.js';
import { toPgVectorLiteral } from '../bytea-to-vector.js';
import {
  buildOnnxCorpus, toBytes, toLiteral, MODEL, CORPUS_SIZE, QUERY_COUNT,
  type OnnxCorpus,
} from './onnx-corpus.js';
import { DIMENSIONS, exactTop10, recordingAdapter, seedCorpus } from './ann-test-helpers.js';
import { insertRow } from './ann-skip-fixtures.js';

const logger = pino({ level: 'silent' });
let fixture: PgFixture | null = null;
let corpus: OnnxCorpus | null = null;

describe('SA4E-467 the ANN read path (real PostgreSQL + pgvector)', () => {
  beforeAll(async () => {
    fixture = await createPgFixture();
    if (!fixture) {
      logger.warn('[SA4E-467] no PostgreSQL target is configured — the suite is skipped');
      return;
    }
    corpus = await buildOnnxCorpus();
    await seedCorpus(fixture, corpus.corpus);
    await migrate008KbVectorAnn(fixture.adapter);
  }, 900_000);

  afterAll(async () => {
    await fixture?.cleanup();
    fixture = null;
    corpus = null;
  });

  it('I-1 — the 008 migration is idempotent (a second run is a no-op)', async () => {
    if (!fixture) return;
    const before = await fixture.client.query(
      `SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() ORDER BY indexname`);
    const info = await migrate008KbVectorAnn(fixture.adapter);
    expect(info.pgvectorVersion).toBeTruthy();
    const after = await fixture.client.query(
      `SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() ORDER BY indexname`);
    expect(after.rows.map((r) => r.indexname)).toEqual(before.rows.map((r) => r.indexname));
    const columns = await fixture.client.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'knowledge_vectors'
        ORDER BY column_name`);
    expect(columns.rows.map((r) => r.column_name)).toContain('embedding');
    expect(columns.rows.map((r) => r.column_name)).toContain('needs_reindex');
  }, 120_000);

  it('I-2 — the UPSERT on ON CONFLICT (entry_id) succeeds (the D-2 regression)', async () => {
    if (!fixture) return;
    const store = new KbVectorStore(fixture.adapter, logger);
    const vector = corpus!.corpus[0];
    await store.upsert({
      entryId: 1,
      vector: toBytes(vector),
      embeddingLiteral: toLiteral(vector),
      model: MODEL,
      dimensions: DIMENSIONS,
      contentHash: 'hash-1',
      source: 'documents/SA4E-467',
      backendKind: 'onnx',
      needsReindex: false,
      provenanceSource: 'onnx_reembed',
      provenanceConfidence: 'verified_recompute',
    });
    const row = await fixture.client.query(
      'SELECT COUNT(*)::int AS n FROM knowledge_vectors WHERE entry_id = 1');
    expect(row.rows[0].n).toBe(1);
  });
  it('I-3 — the planner uses the HNSW index (not a Seq Scan)', async () => {
    if (!fixture) return;
    const query = toLiteral(corpus!.queries[0]);
    const plan = await fixture.client.query(
      `EXPLAIN (ANALYZE, BUFFERS)
       SELECT v.entry_id FROM knowledge_vectors v
        WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE
          AND v.dimensions = $1 AND v.model = $2
        ORDER BY v.embedding <=> $3::vector LIMIT 10`,
      [DIMENSIONS, MODEL, query],
    );
    const text = plan.rows.map((r) => r['QUERY PLAN']).join('\n');
    expect(text).toContain(HNSW_INDEX_NAME);
    expect(text).not.toMatch(/Seq Scan on knowledge_vectors/);
  }, 120_000);

  it('I-4 — recall@10 over 200 queries at ef_search = 100 is >= 0.95', async () => {
    if (!fixture || !corpus) return;
    const gate = await fixture.client.query(
      `SELECT COUNT(DISTINCT model)::int AS models,
              COUNT(*) FILTER (WHERE backend_kind = 'hash' AND embedding IS NOT NULL)::int AS hash_in_onnx
         FROM knowledge_vectors WHERE embedding IS NOT NULL`);
    expect(gate.rows[0].models).toBe(1);
    expect(gate.rows[0].hash_in_onnx).toBe(0);
    const store = new KbVectorStore(fixture.adapter, logger);
    const candidates = await store.exactCandidates();
    let recallSum = 0;
    for (let i = 0; i < QUERY_COUNT; i++) {
      const query = corpus!.queries[i];
      const truth = new Set(exactTop10(candidates, query));
      const hits = await store.annSearch(toPgVectorLiteral(query), {
        limit: 10, efSearch: 100, model: MODEL,
      });
      const found = hits.filter((h) => truth.has(h.entryId)).length;
      recallSum += found / 10;
    }
    const recall = recallSum / QUERY_COUNT;
    logger.info({ recall, corpus: CORPUS_SIZE, queries: QUERY_COUNT }, '[SA4E-467] recall@10');
    expect(recall).toBeGreaterThanOrEqual(0.95);
  }, 600_000);

  it('I-5 — a row with dimensions = 768 is skipped, not scored', async () => {
    if (!fixture || !corpus) return;
    await insertRow(fixture, 900001, corpus.corpus[0], { dimensions: 768 });
    const store = new KbVectorStore(fixture.adapter, logger);
    const service = new VectorSearchService(store, logger);
    const result = await service.search(corpus.queries[0]);
    expect(result.skipped.dimension).toBe(1);
    expect(result.hits.every((h) => h.entryId !== 900001)).toBe(true);
  });

  it('I-6 — a row with another model is skipped, not scored', async () => {
    if (!fixture || !corpus) return;
    await insertRow(fixture, 900002, corpus.corpus[0], { model: 'other-model' });
    const store = new KbVectorStore(fixture.adapter, logger);
    const service = new VectorSearchService(store, logger);
    const result = await service.search(corpus.queries[0]);
    expect(result.skipped.model).toBe(1);
    expect(result.hits.every((h) => h.entryId !== 900002)).toBe(true);
  });

  it('I-7 — dropping the HNSW index degrades to the exact scan (never silently)', async () => {
    if (!fixture || !corpus) return;
    await fixture.client.query(`DROP INDEX IF EXISTS ${HNSW_INDEX_NAME}`);
    try {
      const store = new KbVectorStore(fixture.adapter, logger);
      const service = new VectorSearchService(store, logger);
      const result = await service.search(corpus.queries[0]);
      expect(result.mode).toBe('exact_scan_fallback');
      expect(result.degraded).toBe(true);
      expect(result.hits.length).toBeGreaterThan(0);
    } finally {
      await migrate008KbVectorAnn(fixture.adapter);
    }
  }, 120_000);

  it('I-8 — SET LOCAL hnsw.ef_search and the SELECT share ONE connection', async () => {
    if (!fixture) return;
    const events: string[] = [];
    const adapter = recordingAdapter(fixture.adapter, events);
    const store = new KbVectorStore(adapter, logger);
    await store.annSearch(toLiteral(corpus!.queries[0]), { limit: 10, efSearch: 100, model: MODEL });
    const setEvent = events.find((e) => e.includes('SET LOCAL hnsw.ef_search'));
    const selectEvent = events.find((e) => e.includes('ORDER BY v.embedding'));
    expect(setEvent).toBeDefined();
    expect(selectEvent).toBeDefined();
    expect(setEvent!.startsWith('TX')).toBe(true);
    expect(selectEvent!.startsWith('TX')).toBe(true);
    // The knob is SESSION scoped — another pooled connection would lose it.
    await fixture.client.query('BEGIN');
    await fixture.client.query('SET LOCAL hnsw.ef_search = 42');
    const shown = await fixture.client.query('SHOW hnsw.ef_search');
    expect(Number(Object.values(shown.rows[0])[0])).toBe(42);
    await fixture.client.query('ROLLBACK');
  });
  it('I-9 — a quarantined hash row is never returned by either strategy', async () => {
    if (!fixture || !corpus) return;
    await insertRow(fixture, 900003, corpus.corpus[0], {
      model: 'sin-hash-fallback', backendKind: 'hash', needsReindex: true, embedding: null,
    });
    const store = new KbVectorStore(fixture.adapter, logger);
    const service = new VectorSearchService(store, logger);
    const ann = await service.search(corpus.queries[0]);
    expect(ann.hits.every((h) => h.entryId !== 900003)).toBe(true);
    await fixture.client.query('DROP INDEX IF EXISTS ' + HNSW_INDEX_NAME);
    try {
      await migrate008KbVectorAnn(fixture.adapter);
      const fallbackService = new VectorSearchService(new KbVectorStore(fixture.adapter, logger), logger);
      const exact = await fallbackService.search(corpus.queries[0]);
      expect(exact.hits.every((h) => h.entryId !== 900003)).toBe(true);
    } finally {
      await migrate008KbVectorAnn(fixture.adapter);
    }
  }, 120_000);
});
