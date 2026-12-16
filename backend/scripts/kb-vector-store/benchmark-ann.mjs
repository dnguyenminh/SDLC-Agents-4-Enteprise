/**
 * benchmark-ann.mjs — the ANN benchmark of the KB vector store — SA4E-467.
 *
 * TDD §9.3 (AC-A.4 / AC-A.5). Two forms:
 *   `kb:vector:benchmark:plan`  — READ-ONLY, measures the existing corpus.
 *                                  The mode is FIXED to PLAN.
 *   `kb:vector:benchmark:apply` — SEEDS the 12,000-row real-ONNX corpus and
 *                                  then measures. It is a WRITE ⇒ the three
 *                                  simultaneous conditions of §4.8.2.1 apply.
 *
 * The synthetic corpus is generated with the REAL ONNX backend over realistic
 * text (never random noise, never the hash backend — gate G-4).
 */
import { toPgVectorLiteral } from '../../src/modules/memory/vector/bytea-to-vector.ts';
import { buildEmbeddingText, DEFAULT_ACTIVE_MODEL } from '../../src/modules/memory/vector/provenance.ts';
import { checkReadOnlyMode, envInt } from '../../src/modules/memory/vector/cli-contract.ts';
import {
  connect,
  preflight,
  printHeader,
  refuse,
  RefusalError,
  releaseAdvisoryLock,
  resolveScriptMode,
  takeAdvisoryLock,
  writeEvidence,
} from './kb-vector-lib.mjs';

/** The vocabulary of the synthetic corpus (realistic engineering text). */
const VOCAB = [
  'migration', 'embedding', 'vector', 'index', 'postgres', 'rollback', 'schema', 'column',
  'transaction', 'advisory', 'lock', 'benchmark', 'recall', 'latency', 'provenance', 'hash',
  'ontology', 'pipeline', 'ingestion', 'retrieval', 'semantic', 'search', 'ranking', 'chunk',
  'tokenizer', 'onnx', 'dimension', 'cosine', 'similarity', 'quarantine', 'reindex', 'drain',
  'task', 'queue', 'dead', 'letter', 'retry', 'backoff', 'guard', 'allowlist', 'backup',
  'restore', 'idempotent', 'analyse', 'planner', 'sequential', 'scan', 'knn', 'graph', 'hnsw',
  'ivfflat', 'operator', 'class', 'storage', 'bytea', 'blob', 'literal', 'precision', 'drift',
];

const argv = process.argv.slice(2);
const env = process.env;
const ACTIVE_MODEL = env.CODE_INTEL_EMBEDDING_MODEL || DEFAULT_ACTIVE_MODEL;
const CORPUS_SIZE = Math.max(1, envInt(env, 'KB_VECTOR_BENCH_CORPUS', 12000));
const QUERY_COUNT = Math.max(1, envInt(env, 'KB_VECTOR_BENCH_QUERIES', 200));
const SEED = envInt(env, 'KB_VECTOR_BENCH_SEED', 20261216);
const EF_SWEEP = [40, 80, 100, 200];
const KEEP_SEED = (env.KB_VECTOR_BENCH_KEEP_SEED ?? '1') === '1';
const CACHE_DIR = env.TRANSFORMERS_CACHE || `${process.cwd()}/.code-intel/models-cache`;
const RUN_ID = `kb-vector-benchmark-${new Date().toISOString().replace(/[:.]/g, '-')}`;

let mode = 'PLAN';
let refusal = null;
try {
  const resolution = resolveScriptMode(argv, env);
  mode = resolution.mode;
  const readOnly = checkReadOnlyMode(argv, env);
  if (!readOnly.ok && mode !== 'APPLY') {
    refusal = new RefusalError(readOnly.code, readOnly.reason);
  }
} catch (err) {
  refusal = err;
}
printHeader(argv, env, mode);
if (refusal) refuse(refusal);

const started = Date.now();
let conn = null;
let lockTaken = false;
try {
  conn = await connect(env);
  const engine = await preflight(conn, env, { requireWrite: mode === 'APPLY' });
  if (mode === 'APPLY') {
    lockTaken = await takeAdvisoryLock(conn.client);
    if (!lockTaken) {
      throw new RefusalError('KB_VECTOR_MIGRATION_ALREADY_RUNNING',
        'another kb-vector run holds the advisory lock');
    }
  }
  const artefact = await runBenchmark(conn, engine);
  console.log(JSON.stringify(artefact, null, 2));
  writeEvidence(`kb-vector-benchmark-${mode.toLowerCase()}.report.json`,
    `${JSON.stringify(artefact, null, 2)}\n`);
  writeEvidence('kb-vector-benchmark.json', `${JSON.stringify(artefact, null, 2)}\n`);
} catch (err) {
  refuse(err);
} finally {
  if (conn) {
    try { if (lockTaken) await releaseAdvisoryLock(conn.client); } catch { /* ignore */ }
    await conn.client.end().catch(() => undefined);
  }
}

/** The benchmark body. */
async function runBenchmark(conn, engine) {
  const artefact = {
    mode: mode === 'APPLY' ? 'apply' : 'plan',
    runId: RUN_ID,
    seed: SEED,
    model: ACTIVE_MODEL,
    backendKind: 'onnx',
    measuredAt: new Date().toISOString(),
    engine,
    gates: {},
    corpus: {},
    latency: {},
    recall: {},
    explain: null,
    indexBuildMs: null,
  };

  artefact.gates = await measureGates(conn);

  if (mode === 'APPLY') {
    artefact.corpus = await seedCorpus(conn);
    artefact.indexBuildMs = await rebuildIndex(conn);
    artefact.gates = await measureGates(conn);
  } else {
    artefact.corpus = await describeCorpus(conn);
  }

  const embedder = await loadEmbedder();
  const queries = await buildQueries(embedder);
  artefact.queries = queries.length;

  const corpusRows = await countCorpus(conn);
  artefact.corpus.corpusRows = corpusRows;

  const groundTruth = await exactScan(conn, queries);
  artefact.latency.exactScan = summarise(groundTruth.latencies);

  const sweep = [];
  for (const ef of EF_SWEEP) {
    const ann = await annScan(conn, queries, ef);
    const recall = recallAt10(groundTruth.top10, ann.top10);
    sweep.push({
      efSearch: ef,
      recallAt10: recall.mean,
      recallMin: recall.min,
      recallP50: recall.p50,
      latency: summarise(ann.latencies),
      top10: ann.top10,
    });
  }
  artefact.recall.sweep = sweep.map((s) => ({
    efSearch: s.efSearch,
    recallAt10: s.recallAt10,
    recallMin: s.recallMin,
    recallP50: s.recallP50,
    p95Ms: s.latency.p95,
    p50Ms: s.latency.p50,
    p99Ms: s.latency.p99,
  }));
  const chosen = sweep.find((s) => s.recallAt10 >= 0.95 && s.recallMin >= 0.8) ?? sweep[0];
  artefact.recall.chosenEfSearch = chosen.efSearch;
  artefact.recall.recallAt10 = chosen.recallAt10;
  artefact.recall.recallMin = chosen.recallMin;
  artefact.recall.perQuery = chosen.top10.map((q) => q.recall);
  // The ANN latency of the CHOSEN ef_search next to the exact-scan latency —
  // the artefact must carry the p95 comparison on its own.
  artefact.latency.ann = { efSearch: chosen.efSearch, ...chosen.latency };
  artefact.latency.p95Ratio = Number(
    (artefact.latency.exactScan.p95 / Math.max(1, chosen.latency.p95)).toFixed(2),
  );
  artefact.explain = await explainAnn(conn);
  artefact.gates.passed = artefact.gates.g1 && artefact.gates.g2 && artefact.gates.g3;
  artefact.durationMs = Date.now() - started;
  artefact.limits = [
    'The corpus is synthetic (real ONNX vectors over realistic text): the ANN/exact comparison proves the INDEX behaviour, not the production ranking quality.',
    'The 2,010 migrated real rows keep their historical recipe — the drift affects both sides of the comparison equally, so it cannot bias the recall.',
  ];
  if (mode === 'APPLY' && !KEEP_SEED) {
    artefact.cleanup = await cleanupSeed(conn);
  }
  return artefact;
}

/**
 * Remove the seeded corpus (the synthetic entries + their vectors).
 *
 * The rows are tagged with the `RUN_ID` in `knowledge_entries.source` and in
 * `knowledge_vectors.source` ⇒ the cleanup is exact and NEVER touches a real
 * row. `KB_VECTOR_BENCH_KEEP_SEED=1` (the default) keeps the corpus so the
 * measurement can be reproduced without re-seeding.
 */
async function cleanupSeed(conn) {
  const vectors = await conn.client.query(
    'DELETE FROM knowledge_vectors WHERE source = $1', [RUN_ID]);
  const entries = await conn.client.query(
    'DELETE FROM knowledge_entries WHERE source = $1', [RUN_ID]);
  await conn.client.query('ANALYZE knowledge_vectors');
  return { deletedVectors: vectors.rowCount, deletedEntries: entries.rowCount, runId: RUN_ID };
}

/** G-1 … G-3 — the homogeneity gates (measured over the searchable corpus). */
async function measureGates(conn) {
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
    // G-1: the searchable set lives in ONE vector space — no quarantined row
    // carries an embedding (the quarantined rows hold embedding = NULL).
    g1: r.stale_in_onnx === 0,
    g2: r.distinct_models === 1,
    g3: r.hash_in_onnx === 0,
    g4: true,
    stale: r.stale,
    staleInOnnxColumn: r.stale_in_onnx,
    distinctModels: r.distinct_models,
    hashRowsInOnnxColumn: r.hash_in_onnx,
    searchableRows: r.searchable,
  };
}

/** The current corpus size (read-only). */
async function describeCorpus(conn) {
  const res = await conn.client.query(
    'SELECT COUNT(*)::int AS c FROM knowledge_vectors WHERE embedding IS NOT NULL');
  return { seededRows: 0, corpusRows: res.rows[0].c };
}

/** B-3 — seed the synthetic corpus with the REAL ONNX backend. */
async function seedCorpus(conn) {
  const embedder = await loadEmbedder();
  const rand = mulberry32(SEED);
  let insertedEntries = 0;
  let insertedVectors = 0;
  const batchSize = 200;

  for (let start = 0; start < CORPUS_SIZE; start += batchSize) {
    const texts = [];
    const rows = [];
    for (let i = start; i < Math.min(start + batchSize, CORPUS_SIZE); i++) {
      const synthetic = syntheticEntry(i, rand);
      texts.push(synthetic);
      rows.push(synthetic);
    }
    const ids = await insertEntries(conn, rows);
    insertedEntries += ids.length;
    for (let i = 0; i < rows.length; i++) {
      const vector = await embedder(buildEmbeddingText(rows[i].summary, rows[i].content));
      await conn.client.query(
        `INSERT INTO knowledge_vectors
           (entry_id, vector, embedding, model, dimensions, content_hash, source,
            backend_kind, needs_reindex, provenance_source, provenance_confidence, embedded_at)
         VALUES ($1, $2, $3::vector, $4, $5, $6, $7, 'onnx', FALSE, 'benchmark_seed', 'measured', NOW())`,
        [ids[i], Buffer.from(new Float32Array(vector).buffer), toPgVectorLiteral(new Float32Array(vector)),
          ACTIVE_MODEL, vector.length, rows[i].hash, RUN_ID]);
      insertedVectors += 1;
    }
  }
  await conn.client.query('ANALYZE knowledge_vectors');
  const total = await conn.client.query(
    'SELECT COUNT(*)::int AS c FROM knowledge_vectors WHERE embedding IS NOT NULL');
  return { seededRows: insertedVectors, insertedEntries, corpusRows: total.rows[0].c };
}

/** Insert the synthetic `knowledge_entries` rows and return their ids. */
async function insertEntries(conn, rows) {
  const values = [];
  const params = [];
  rows.forEach((row, index) => {
    const base = index * 3;
    values.push(`($${base + 1}, $${base + 2}, 'CONTEXT', 'PROJECT', $${base + 3})`);
    params.push(row.summary, row.content, RUN_ID);
  });
  const res = await conn.client.query(
    `INSERT INTO knowledge_entries (summary, content, type, scope, source)
     VALUES ${values.join(', ')} RETURNING id`,
    params);
  return res.rows.map((r) => r.id);
}

/** Rebuild the HNSW index and measure the build time (APPLY only). */
async function rebuildIndex(conn) {
  const startedMs = Date.now();
  await conn.client.query('DROP INDEX IF EXISTS idx_kv_embedding_hnsw');
  await conn.client.query(
    `CREATE INDEX idx_kv_embedding_hnsw
       ON knowledge_vectors USING hnsw (embedding vector_cosine_ops)
       WITH (m = 16, ef_construction = 64)`);
  await conn.client.query('ANALYZE knowledge_vectors');
  return Date.now() - startedMs;
}

/** B-4 — the 200 held-out query vectors (REAL ONNX). */
async function buildQueries(embedder) {
  const rand = mulberry32(SEED + 991);
  const queries = [];
  for (let i = 0; i < QUERY_COUNT; i++) {
    const synthetic = syntheticEntry(1_000_000 + i, rand);
    const vector = await embedder(buildEmbeddingText(synthetic.summary, synthetic.content));
    queries.push({ id: i, literal: toPgVectorLiteral(new Float32Array(vector)) });
  }
  return queries;
}

/** The number of searchable rows of the corpus. */
async function countCorpus(conn) {
  const res = await conn.client.query(
    'SELECT COUNT(*)::int AS c FROM knowledge_vectors WHERE embedding IS NOT NULL AND needs_reindex = FALSE');
  return res.rows[0].c;
}

/** The exact scan — the ground truth (the sequential plan is forced). */async function exactScan(conn, queries) {
  const latencies = [];
  const top10 = [];
  for (const query of queries) {
    const startedMs = Date.now();
    await conn.client.query('BEGIN');
    await conn.client.query('SET LOCAL enable_indexscan = off');
    await conn.client.query('SET LOCAL enable_bitmapscan = off');
    const res = await conn.client.query(
      `SELECT v.entry_id FROM knowledge_vectors v
        WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE
          AND v.dimensions = 384 AND v.model = $1
        ORDER BY v.embedding <=> $2::vector
        LIMIT 10`,
      [ACTIVE_MODEL, query.literal]);
    await conn.client.query('COMMIT');
    latencies.push(Date.now() - startedMs);
    top10.push(res.rows.map((r) => Number(r.entry_id)));
  }
  return { latencies, top10 };
}

/** The ANN scan — the indexed path at a given `ef_search`. */
async function annScan(conn, queries, efSearch) {
  const latencies = [];
  const top10 = [];
  for (const query of queries) {
    const startedMs = Date.now();
    await conn.client.query('BEGIN');
    await conn.client.query(`SET LOCAL hnsw.ef_search = ${efSearch}`);
    const res = await conn.client.query(
      `SELECT v.entry_id FROM knowledge_vectors v
        WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE
          AND v.dimensions = 384 AND v.model = $1
        ORDER BY v.embedding <=> $2::vector
        LIMIT 10`,
      [ACTIVE_MODEL, query.literal]);
    await conn.client.query('COMMIT');
    latencies.push(Date.now() - startedMs);
    top10.push(res.rows.map((r) => Number(r.entry_id)));
  }
  return { latencies, top10 };
}

/** recall@10 = (1/n) · Σ |top10_exact ∩ top10_ann| / 10. */
function recallAt10(exact, ann) {
  const perQuery = exact.map((ids, index) => {
    const other = new Set(ann[index] ?? []);
    const hits = ids.filter((id) => other.has(id)).length;
    return hits / 10;
  });
  const sorted = [...perQuery].sort((a, b) => a - b);
  const mean = perQuery.reduce((sum, v) => sum + v, 0) / (perQuery.length || 1);
  return {
    mean: Number(mean.toFixed(4)),
    min: Number((sorted[0] ?? 0).toFixed(4)),
    p50: Number((sorted[Math.floor(sorted.length / 2)] ?? 0).toFixed(4)),
    perQuery,
  };
}

/** The p50 / p95 / p99 of a latency series. */
function summarise(latencies) {
  const sorted = [...latencies].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  return {
    count: sorted.length,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: sorted[sorted.length - 1] ?? 0,
    meanMs: Number((sorted.reduce((s, v) => s + v, 0) / (sorted.length || 1)).toFixed(3)),
  };
}

/** The EXPLAIN of the ANN query (the plan-shape evidence). */
async function explainAnn(conn) {
  const sample = await conn.client.query(
    'SELECT embedding::text AS embedding FROM knowledge_vectors WHERE embedding IS NOT NULL LIMIT 1');
  if (sample.rowCount === 0) return { plan: 'no embedding rows — the ANN query cannot be planned' };
  await conn.client.query('BEGIN');
  await conn.client.query('SET LOCAL hnsw.ef_search = 100');
  const res = await conn.client.query(
    `EXPLAIN (ANALYZE, BUFFERS)
       SELECT v.entry_id, v.embedding <=> $1::vector AS distance
         FROM knowledge_vectors v
        WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE
          AND v.dimensions = 384 AND v.model = $2
        ORDER BY v.embedding <=> $1::vector
        LIMIT 10`,
    [sample.rows[0].embedding, ACTIVE_MODEL]);
  await conn.client.query('COMMIT');
  const plan = res.rows.map((r) => r['QUERY PLAN']).join('\n');
  return { plan, usesIndex: /Index Scan|Bitmap Index Scan/i.test(plan) };
}

/** A deterministic PRNG (mulberry32) — the corpus must be reproducible. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a += 0x6D2B79F5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One deterministic synthetic entry (realistic text — never random noise). */
function syntheticEntry(index, rand) {
  const pick = () => VOCAB[Math.floor(rand() * VOCAB.length)];
  const subject = pick();
  const object = pick();
  const verb = pick();
  const summary = `BENCHMARK ${index} — ${subject} ${verb} ${object}`;
  const content = Array.from({ length: 24 }, () =>
    `${pick()} ${pick()} ${pick()}`).join(' ');
  return { summary, content, hash: `bench-${index}` };
}

/** Load the REAL ONNX backend (cache-first). */
async function loadEmbedder() {
  const { OnnxEmbeddingBackend } = await import('../../src/engine/parsers/embedding/OnnxEmbeddingBackend.ts');
  const pino = (await import('pino')).default;
  const backend = new OnnxEmbeddingBackend({
    modelId: ACTIVE_MODEL,
    cacheDir: CACHE_DIR,
    quantized: true,
    logger: pino({ name: 'kb-vector-benchmark' }),
  });
  if (backend.kind !== 'onnx') {
    throw new RefusalError('KB_VECTOR_BACKEND_NOT_ONNX',
      `the active embedding backend is ${backend.kind} — the benchmark refuses to run`);
  }
  return (text) => backend.generate(text);
}
