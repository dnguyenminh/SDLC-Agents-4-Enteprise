/**
 * benchmark-scan.mjs — the corpus measurements of the ANN benchmark.
 *
 * SA4E-467 (TDD §9.3). Every measurement is REAL: the exact scan forces the
 * sequential plan, the ANN scan uses the HNSW index, and the transaction
 * overhead is measured separately so the p95 comparison can be published both
 * WITH and WITHOUT the fixed per-transaction overhead.
 */
import { summariseLatency } from '../../../../src/modules/memory/vector/benchmark-recall.ts';
import { nowMs } from './benchmark-clock.mjs';

/**
 * The FIXED transaction overhead — an EMPTY transaction, measured per shape.
 *
 * The exact scan opens a transaction with two `SET LOCAL` statements, the ANN
 * scan with two (`hnsw.ef_search` + the P-6a pin `enable_seqscan = off`) ⇒
 * each shape gets its own overhead. The overhead is reported ALONGSIDE the
 * raw p95 (never instead of it).
 *
 * P-4a (G-4) — the timer is sub-millisecond (`performance.now()`).
 */
export async function measureOverhead(conn, iterations, efSearch) {
  const annShape = [];
  const exactShape = [];
  for (let i = 0; i < iterations; i += 1) {
    let startedMs = nowMs();
    await conn.client.query('BEGIN');
    await conn.client.query(`SET LOCAL hnsw.ef_search = ${efSearch}`);
    await conn.client.query('SET LOCAL enable_seqscan = off');
    await conn.client.query('COMMIT');
    annShape.push(nowMs() - startedMs);

    startedMs = nowMs();
    await conn.client.query('BEGIN');
    await conn.client.query('SET LOCAL enable_indexscan = off');
    await conn.client.query('SET LOCAL enable_bitmapscan = off');
    await conn.client.query('COMMIT');
    exactShape.push(nowMs() - startedMs);
  }
  const ann = summariseLatency(annShape);
  const exact = summariseLatency(exactShape);
  return {
    iterations,
    description:
      'empty BEGIN + SET LOCAL + COMMIT transactions — the fixed per-transaction overhead',
    common: { p50Ms: ann.p50, p95Ms: ann.p95, p99Ms: ann.p99, meanMs: ann.meanMs },
    annShape: { p50Ms: ann.p50, p95Ms: ann.p95, p99Ms: ann.p99, meanMs: ann.meanMs },
    exactShape: { p50Ms: exact.p50, p95Ms: exact.p95, p99Ms: exact.p99, meanMs: exact.meanMs },
  };
}

/**
 * G-1 … G-3 — the homogeneity gates (measured over the searchable corpus).
 *
 * N4 (TDD §9.3): G-1 is `COUNT(*) WHERE needs_reindex = true = 0` — the RAW
 * count of the stale rows, never a different count. The shipped artefact
 * published `stale: 581` NEXT TO `g1: true` ⇒ a reader could not tell the
 * gate had passed on a stale corpus.
 */
export async function measureGates(conn) {
  const res = await conn.client.query(`
    SELECT
      COUNT(*) FILTER (WHERE needs_reindex = TRUE)::int AS stale,
      COUNT(*) FILTER (WHERE needs_reindex = TRUE AND embedding IS NOT NULL)::int AS stale_in_onnx,
      COUNT(DISTINCT model) FILTER (WHERE embedding IS NOT NULL)::int AS distinct_models,
      COUNT(*) FILTER (WHERE backend_kind = 'hash' AND embedding IS NOT NULL)::int AS hash_in_onnx,
      COUNT(*) FILTER (WHERE embedding IS NOT NULL)::int AS searchable
    FROM knowledge_vectors`);
  const r = res.rows[0];
  return {
    // G-1: NO stale row — the searchable corpus is fully normalised.
    g1: r.stale === 0,
    g2: r.distinct_models === 1,
    g3: r.hash_in_onnx === 0,
    g4: true,
    stale: r.stale,
    staleRows: r.stale,
    staleInOnnxColumn: r.stale_in_onnx,
    distinctModels: r.distinct_models,
    hashRowsInOnnxColumn: r.hash_in_onnx,
    searchableRows: r.searchable,
  };
}

/** The current corpus size (read-only). */
export async function describeCorpus(conn) {
  const res = await conn.client.query(
    'SELECT COUNT(*)::int AS c FROM knowledge_vectors WHERE embedding IS NOT NULL');
  return { seededRows: 0, corpusRows: res.rows[0].c };
}

/** The number of searchable rows of the corpus. */
export async function countCorpus(conn) {
  const res = await conn.client.query(
    'SELECT COUNT(*)::int AS c FROM knowledge_vectors WHERE embedding IS NOT NULL AND needs_reindex = FALSE');
  return res.rows[0].c;
}

/**
 * The `provenance_source` breakdown of the measured corpus.
 *
 * The artefact must say WHICH rows it measured (N4): the synthetic seed rows
 * and the real rows must be separable by the reader.
 */
export async function measureProvenanceBreakdown(conn) {
  const res = await conn.client.query(
    `SELECT COALESCE(provenance_source, 'null') AS source, COUNT(*)::int AS c
       FROM knowledge_vectors
      WHERE embedding IS NOT NULL AND needs_reindex = FALSE
      GROUP BY 1 ORDER BY 1`);
  const out = {};
  for (const row of res.rows) out[row.source] = Number(row.c);
  return out;
}

/**
 * Remove the seeded corpus (the synthetic entries + their vectors).
 *
 * The rows are tagged with the `runId` in `knowledge_entries.source` and in
 * `knowledge_vectors.source` ⇒ the cleanup is exact and NEVER touches a real
 * row.
 */
export async function cleanupSeed(conn, runId) {
  const vectors = await conn.client.query(
    'DELETE FROM knowledge_vectors WHERE source = $1', [runId]);
  const entries = await conn.client.query(
    'DELETE FROM knowledge_entries WHERE source = $1', [runId]);
  await conn.client.query('ANALYZE knowledge_vectors');
  return { deletedVectors: vectors.rowCount, deletedEntries: entries.rowCount, runId };
}
