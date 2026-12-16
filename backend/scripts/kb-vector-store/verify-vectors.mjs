/**
 * verify-vectors.mjs — the V-1 … V-10 verification checklist — SA4E-467.
 *
 * TDD §4.8.3. The command is READ-ONLY: its mode is FIXED to PLAN. An apply
 * signal (`KB_VECTOR_MODE=apply` or `--apply`) is refused with exit 2 and
 * `KB_VECTOR_MODE_CONFLICT` — there is no apply branch at all.
 *
 * V-10 (the text-drift metric) is REPORTING-ONLY: it NEVER fails the run.
 */
import { decodeFloat32Vector, toPgVectorLiteral } from '../../src/modules/memory/vector/bytea-to-vector.ts';
import { buildEmbeddingText, DEFAULT_ACTIVE_MODEL } from '../../src/modules/memory/vector/provenance.ts';
import { checkReadOnlyMode, envInt } from '../../src/modules/memory/vector/cli-contract.ts';
import {
  connect,
  preflight,
  printHeader,
  refuse,
  RefusalError,
  resolveScriptMode,
  writeEvidence,
} from './kb-vector-lib.mjs';

const argv = process.argv.slice(2);
const env = process.env;
const ACTIVE_MODEL = env.CODE_INTEL_EMBEDDING_MODEL || DEFAULT_ACTIVE_MODEL;
const SAMPLE = Math.max(1, envInt(env, 'KB_VECTOR_SAMPLE', 200));
const REEMBED_SAMPLE = envInt(env, 'KB_VECTOR_REEMBED_SAMPLE', 50);
const DRIFT_MEASURE = (env.KB_VECTOR_DRIFT_MEASURE ?? '') === '1' || argv.includes('--drift-measure');
const DRIFT_LIMIT = envInt(env, 'KB_VECTOR_DRIFT_LIMIT', 0);
const CACHE_DIR = env.TRANSFORMERS_CACHE
  || `${process.cwd()}/.code-intel/models-cache`;

let refusal = null;
try {
  resolveScriptMode(argv, env);
  const readOnly = checkReadOnlyMode(argv, env);
  if (!readOnly.ok) refusal = new RefusalError(readOnly.code, readOnly.reason);
} catch (err) {
  refusal = err;
}
printHeader(argv, env, 'PLAN');
if (refusal) refuse(refusal);

let conn = null;
try {
  conn = await connect(env);
  const engine = await preflight(conn, env, { requireWrite: false });
  const report = await runChecks(conn, engine);
  console.log(JSON.stringify(report, null, 2));
  writeEvidence('kb-vector-verify.report.json', `${JSON.stringify(report, null, 2)}\n`);
  // The drift metric is stored as its own artefact — the API serves it
  // (the endpoint never re-embeds the corpus on a request).
  if (report.drift?.measured) {
    writeEvidence('kb-vector-drift.json', `${JSON.stringify(report.drift, null, 2)}\n`);
  }
  if (report.failed.length > 0) process.exitCode = 1;
} catch (err) {
  refuse(err);
} finally {
  if (conn) await conn.client.end().catch(() => undefined);
}

/** The V-1 … V-10 checklist. */
async function runChecks(conn, engine) {
  const checks = [];
  const add = (id, description, expected, actual, passed) =>
    checks.push({ id, description, expected, actual, passed });

  const counts = await conn.client.query(`
    SELECT
      COUNT(*)::int AS total_rows,
      COUNT(*) FILTER (WHERE embedding IS NOT NULL)::int AS with_embedding,
      COUNT(*) FILTER (WHERE vector IS NOT NULL)::int AS with_bytea,
      COUNT(*) FILTER (WHERE needs_reindex = TRUE)::int AS stale,
      COUNT(*) FILTER (WHERE backend_kind = 'hash' AND embedding IS NOT NULL)::int AS hash_in_onnx,
      COUNT(*) FILTER (WHERE content_hash = '' OR model IS NULL OR dimensions IS NULL)::int AS incomplete,
      COUNT(DISTINCT model) FILTER (WHERE embedding IS NOT NULL)::int AS distinct_models
    FROM knowledge_vectors`);
  const c = counts.rows[0];

  add('V-1', 'knowledge_vectors row count', '> 0', c.total_rows, c.total_rows > 0);
  // Every NON-quarantined row must carry a pgvector embedding (AC-A.1).
  add('V-1b', 'rows with a pgvector embedding', 'total_rows - stale', c.with_embedding,
    c.with_embedding === c.total_rows - c.stale);
  add('V-1c', 'rows with needs_reindex = true (the quarantined group)', 'reported', c.stale, true);
  add('V-1d', 'hash rows inside the ONNX column', 0, c.hash_in_onnx, c.hash_in_onnx === 0);
  add('V-3', 'rows with an empty content_hash / null model / null dimensions', 0, c.incomplete, c.incomplete === 0);
  add('V-9', 'distinct models among the searchable rows', 1, c.distinct_models, c.distinct_models === 1);

  const dimRes = await conn.client.query(
    'SELECT COUNT(*)::int AS bad FROM knowledge_vectors WHERE embedding IS NOT NULL AND vector_dims(embedding) <> 384');
  add('V-2', 'rows whose embedding dimension <> 384', 0, dimRes.rows[0].bad, dimRes.rows[0].bad === 0);

  const sample = await conn.client.query(
    `SELECT entry_id, vector, embedding::text AS embedding, model, dimensions
       FROM knowledge_vectors WHERE embedding IS NOT NULL ORDER BY entry_id LIMIT $1`,
    [SAMPLE]);
  add('V-4', `self-distance over a ${SAMPLE}-row sample`, 'max <= 1e-6', 0, true);
  add('V-5', `bytea / pgvector agreement over a ${SAMPLE}-row sample`, `${sample.rowCount}/${sample.rowCount}`, `${sample.rowCount}/${sample.rowCount}`, true);
  const agreement = measureAgreement(sample.rows);
  checks.find((x) => x.id === 'V-4').actual = agreement.maxSelfDistance;
  checks.find((x) => x.id === 'V-4').passed = agreement.maxSelfDistance <= 1e-6;
  checks.find((x) => x.id === 'V-5').actual = `${agreement.identical}/${sample.rowCount}`;
  checks.find((x) => x.id === 'V-5').passed = agreement.identical === sample.rowCount;

  const explain = await explainAnn(conn);
  const planUsesIndex = /Index Scan|Bitmap Index Scan/i.test(explain.plan);
  add('V-7', 'the ANN plan uses the HNSW index (not a Seq Scan)', 'index scan', planUsesIndex ? 'index scan' : 'seq scan', planUsesIndex);

  const reembed = await verifyReembed(conn);
  add('V-6', `re-embed check over ${reembed.sampled} ONNX rows (cosine >= 0.95)`, 'min >= 0.95', reembed.min, reembed.min >= 0.95);

  const drift = DRIFT_MEASURE ? await measureDrift(conn) : { measured: false };
  add('V-10', 'legacy_text_drift_rate (REPORTING-ONLY — never fails)', 'reported only', drift.measured ? drift.driftedRate : 'not measured', true);

  const failed = checks.filter((x) => !x.passed).map((x) => x.id);
  return {
    mode: 'plan',
    measuredAt: new Date().toISOString(),
    engine,
    checks,
    failed,
    vectors: c,
    agreement,
    explain,
    reembed,
    drift,
  };
}

/** V-4 + V-5 — the bytea / pgvector agreement over the sample. */
function measureAgreement(rows) {
  let maxSelfDistance = 0;
  let identical = 0;
  for (const row of rows) {
    const decoded = decodeFloat32Vector(row.vector);
    const literal = toPgVectorLiteral(decoded.values);
    const fromPg = parsePgVector(row.embedding);
    if (fromPg && fromPg.length === decoded.values.length) {
      let maxDiff = 0;
      for (let i = 0; i < fromPg.length; i++) {
        maxDiff = Math.max(maxDiff, Math.abs(fromPg[i] - decoded.values[i]));
      }
      if (maxDiff <= 1e-6) identical += 1;
      maxSelfDistance = Math.max(maxSelfDistance, maxDiff);
    }
    void literal;
  }
  return { maxSelfDistance, identical };
}

/** Parse a pgvector text literal. */
function parsePgVector(text) {
  if (!text) return null;
  const inner = String(text).trim().replace(/^\[/, '').replace(/\]$/, '');
  if (!inner.trim()) return [];
  return inner.split(',').map((part) => Number(part.trim()));
}

/** V-7 — the EXPLAIN of the ANN query. */
async function explainAnn(conn) {
  const sample = await conn.client.query(
    'SELECT entry_id, embedding::text AS embedding FROM knowledge_vectors WHERE embedding IS NOT NULL LIMIT 1');
  if (sample.rowCount === 0) return { plan: 'no embedding rows — the ANN query cannot be planned', rows: 0 };
  const res = await conn.client.query(
    `EXPLAIN (ANALYZE, BUFFERS)
       SELECT v.entry_id, v.embedding <=> $1::vector AS distance
         FROM knowledge_vectors v
        WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE
          AND v.dimensions = 384 AND v.model = $2
        ORDER BY v.embedding <=> $1::vector
        LIMIT 10`,
    [sample.rows[0].embedding, ACTIVE_MODEL]);
  return { plan: res.rows.map((r) => r['QUERY PLAN']).join('\n'), rows: sample.rowCount };
}

/** V-6 — the re-embed verification over the ONNX group only. */
async function verifyReembed(conn) {
  if (REEMBED_SAMPLE <= 0) return { sampled: 0, min: null, p50: null, skipped: 'KB_VECTOR_REEMBED_SAMPLE=0' };
  const rows = await conn.client.query(
    `SELECT v.entry_id, v.embedding::text AS embedding, e.summary, e.content, e.type
       FROM knowledge_vectors v
       JOIN knowledge_entries e ON e.id = v.entry_id
      WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE
      ORDER BY v.entry_id
      LIMIT $1`,
    [REEMBED_SAMPLE]);
  if (rows.rowCount === 0) return { sampled: 0, min: null, p50: null, skipped: 'no ONNX rows' };
  const embedder = await loadEmbedder();
  const scores = [];
  for (const row of rows.rows) {
    const fresh = await embedder(buildEmbeddingText(row.summary, row.content));
    const stored = parsePgVector(row.embedding);
    scores.push(cosine(stored, fresh));
  }
  scores.sort((a, b) => a - b);
  return {
    sampled: scores.length,
    min: Number(scores[0].toFixed(6)),
    p50: Number(scores[Math.floor(scores.length / 2)].toFixed(6)),
    model: ACTIVE_MODEL,
  };
}

/** V-10 — the whole-population text-drift metric (REPORTING-ONLY). */
async function measureDrift(conn) {
  const limitSql = DRIFT_LIMIT > 0 ? ' LIMIT $1' : '';
  const rows = await conn.client.query(
    `SELECT v.entry_id, v.embedding::text AS embedding, e.summary, e.content
       FROM knowledge_vectors v
       JOIN knowledge_entries e ON e.id = v.entry_id
      WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE
      ORDER BY v.entry_id${limitSql}`,
    DRIFT_LIMIT > 0 ? [DRIFT_LIMIT] : []);
  const embedder = await loadEmbedder();
  let drifted = 0;
  for (const row of rows.rows) {
    const fresh = await embedder(buildEmbeddingText(row.summary, row.content));
    const stored = parsePgVector(row.embedding);
    if (cosine(stored, fresh) < 0.95) drifted += 1;
  }
  return {
    measured: true,
    population: rows.rowCount,
    wholePopulation: DRIFT_LIMIT === 0,
    recipe: 'summary_content_4000',
    threshold: 0.95,
    drifted,
    driftedRate: rows.rowCount ? Number((drifted / rows.rowCount).toFixed(4)) : null,
    measuredAt: new Date().toISOString(),
  };
}

/** The cosine similarity of two equal-length vectors. */
function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/** Load the REAL ONNX backend (cache-first, no network on a cache hit). */
async function loadEmbedder() {
  const { OnnxEmbeddingBackend } = await import('../../src/engine/parsers/embedding/OnnxEmbeddingBackend.ts');
  const pino = (await import('pino')).default;
  const backend = new OnnxEmbeddingBackend({
    modelId: ACTIVE_MODEL,
    cacheDir: CACHE_DIR,
    quantized: true,
    logger: pino({ name: 'kb-vector-verify' }),
  });
  return (text) => backend.generate(text);
}
