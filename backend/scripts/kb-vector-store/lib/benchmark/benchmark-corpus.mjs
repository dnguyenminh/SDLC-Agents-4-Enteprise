/**
 * benchmark-corpus.mjs — the synthetic corpus of the ANN benchmark.
 *
 * SA4E-467 (TDD §9.3). The corpus is generated with the REAL ONNX backend
 * over realistic engineering text — NEVER random noise, NEVER the hash
 * backend (gate G-4). The PRNG is seeded, so the corpus is reproducible.
 */
import { toPgVectorLiteral } from '../../../../src/modules/memory/vector/bytea-to-vector.ts';
import { buildEmbeddingText } from '../../../../src/modules/memory/vector/provenance.ts';
import { mulberry32 } from '../../../../src/modules/memory/vector/benchmark-protocol.ts';
import { loadOnnxEmbedder } from '../kb-vector-onnx.mjs';
import { assertModelSpace } from '../guard/model-space.mjs';
import { nowMs } from './benchmark-clock.mjs';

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

/** A deterministic PRNG (mulberry32) — the corpus must be reproducible. */
export { mulberry32 };

/** One deterministic synthetic entry (realistic text — never random noise). */
export function syntheticEntry(index, rand) {
  const pick = () => VOCAB[Math.floor(rand() * VOCAB.length)];
  const subject = pick();
  const object = pick();
  const verb = pick();
  const summary = `BENCHMARK ${index} — ${subject} ${verb} ${object}`;
  const content = Array.from({ length: 24 }, () =>
    `${pick()} ${pick()} ${pick()}`).join(' ');
  return { summary, content, hash: `bench-${index}` };
}

/** Insert the synthetic `knowledge_entries` rows and return their ids. */
async function insertEntries(conn, rows, runId) {
  const values = [];
  const params = [];
  rows.forEach((row, index) => {
    const base = index * 3;
    values.push(`($${base + 1}, $${base + 2}, 'CONTEXT', 'PROJECT', $${base + 3})`);
    params.push(row.summary, row.content, runId);
  });
  const res = await conn.client.query(
    `INSERT INTO knowledge_entries (summary, content, type, scope, source)
     VALUES ${values.join(', ')} RETURNING id`,
    params);
  return res.rows.map((r) => r.id);
}

/** B-3 — seed the synthetic corpus with the REAL ONNX backend. */
export async function seedCorpus(conn, options) {
  const { corpusSize, seed, model, runId, cacheDir, logger } = options;
  const embedder = await loadOnnxEmbedder({
    modelId: model, cacheDir, loggerName: 'kb-vector-benchmark', assertOnnx: true,
  });
  // M10 (TDD §14.4) — the seed is a WRITE path into `knowledge_vectors` ⇒ it
  // runs the model-space guard BEFORE the first write. Without the guard the
  // seed could put a second vector space into the corpus (it was caught after
  // the fact by G-2, so it was NOT a zero-write path).
  await assertModelSpace(conn.client, model, logger);
  const rand = mulberry32(seed);
  let insertedEntries = 0;
  let insertedVectors = 0;
  const batchSize = 200;

  for (let start = 0; start < corpusSize; start += batchSize) {
    const rows = [];
    for (let i = start; i < Math.min(start + batchSize, corpusSize); i++) {
      rows.push(syntheticEntry(i, rand));
    }
    const ids = await insertEntries(conn, rows, runId);
    insertedEntries += ids.length;
    for (let i = 0; i < rows.length; i++) {
      const vector = await embedder(buildEmbeddingText(rows[i].summary, rows[i].content));
      await conn.client.query(
        `INSERT INTO knowledge_vectors
           (entry_id, vector, embedding, model, dimensions, content_hash, source,
            backend_kind, needs_reindex, provenance_source, provenance_confidence, embedded_at)
         VALUES ($1, $2, $3::vector, $4, $5, $6, $7, 'onnx', FALSE, 'benchmark_seed', 'measured', NOW())`,
        [ids[i], Buffer.from(new Float32Array(vector).buffer), toPgVectorLiteral(new Float32Array(vector)),
          model, vector.length, rows[i].hash, runId]);
      insertedVectors += 1;
    }
  }
  await conn.client.query('ANALYZE knowledge_vectors');
  const total = await conn.client.query(
    'SELECT COUNT(*)::int AS c FROM knowledge_vectors WHERE embedding IS NOT NULL');
  return { seededRows: insertedVectors, insertedEntries, corpusRows: total.rows[0].c };
}

/** Rebuild the HNSW index and measure the build time (APPLY only). */
export async function rebuildIndex(conn) {
  const startedMs = nowMs();
  await conn.client.query('DROP INDEX IF EXISTS idx_kv_embedding_hnsw');
  await conn.client.query(
    `CREATE INDEX idx_kv_embedding_hnsw
       ON knowledge_vectors USING hnsw (embedding vector_cosine_ops)
       WITH (m = 16, ef_construction = 64)`);
  await conn.client.query('ANALYZE knowledge_vectors');
  return nowMs() - startedMs;
}

/** B-4 — the held-out query vectors (REAL ONNX) live in `benchmark-queriesets.mjs`. */
