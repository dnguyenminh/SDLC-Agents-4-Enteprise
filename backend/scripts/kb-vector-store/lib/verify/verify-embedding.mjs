/**
 * verify-embedding.mjs — the embedding-based checks of the verification list.
 *
 * SA4E-467 (TDD §4.8.3). V-6 re-embeds a sample of the ONNX group and
 * compares the cosine; V-10 measures the legacy text drift — REPORTING-ONLY,
 * it NEVER fails the run.
 */
import { buildEmbeddingText } from '../../../../src/modules/memory/vector/provenance.ts';
import { loadOnnxEmbedder } from '../kb-vector-onnx.mjs';
import { cosine, parsePgVector } from './verify-checks.mjs';

/** Load the REAL ONNX backend (cache-first, no network on a cache hit). */
async function loadEmbedder(model, cacheDir) {
  return loadOnnxEmbedder({
    modelId: model, cacheDir, loggerName: 'kb-vector-verify', assertOnnx: false,
  });
}

/**
 * V-6 — the re-embed verification over the ONNX group only.
 *
 * N5 (TDD §4.8.3): the sample MUST be stratified by `entry_id` — the
 * deterministic `floor(i × N / 50)` ladder over the id range (the same
 * technique as the §4.6.1b audit). A `first-N` sample takes the lowest ids
 * only ⇒ a biased slice of a corpus whose id order correlates with the
 * ingest history.
 */
export async function verifyReembed(conn, options) {
  const { model, cacheDir, sampleSize } = options;
  if (sampleSize <= 0) return { sampled: 0, min: null, p50: null, skipped: 'KB_VECTOR_REEMBED_SAMPLE=0' };
  const ids = await conn.client.query(
    `SELECT v.entry_id FROM knowledge_vectors v
      WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE
      ORDER BY v.entry_id`);
  const all = ids.rows.map((r) => Number(r.entry_id));
  if (all.length === 0) return { sampled: 0, min: null, p50: null, skipped: 'no ONNX rows' };
  const ladder = [];
  for (let i = 0; i < sampleSize; i += 1) {
    const index = Math.floor((i * all.length) / sampleSize);
    if (index < all.length && !ladder.includes(all[index])) ladder.push(all[index]);
  }
  const rows = await conn.client.query(
    `SELECT v.entry_id, v.embedding::text AS embedding, e.summary, e.content, e.type
       FROM knowledge_vectors v
       JOIN knowledge_entries e ON e.id = v.entry_id
      WHERE v.entry_id = ANY($1::bigint[])
        AND v.embedding IS NOT NULL AND v.needs_reindex = FALSE
      ORDER BY v.entry_id`,
    [ladder]);
  if (rows.rowCount === 0) return { sampled: 0, min: null, p50: null, skipped: 'no ONNX rows' };
  const embedder = await loadEmbedder(model, cacheDir);
  const scores = [];
  for (const row of rows.rows) {
    const fresh = await embedder(buildEmbeddingText(row.summary, row.content));
    const stored = parsePgVector(row.embedding);
    scores.push(cosine(stored, fresh));
  }
  scores.sort((a, b) => a - b);
  return {
    sampled: scores.length,
    population: all.length,
    stratification: 'entry_id ladder — floor(i * N / sampleSize)',
    min: Number(scores[0].toFixed(6)),
    p50: Number(scores[Math.floor(scores.length / 2)].toFixed(6)),
    model,
  };
}

/**
 * V-10 — the whole-population text-drift metric (REPORTING-ONLY).
 *
 * V-11 (TDD §4.8.3): the POPULATION is PINNED to the rows this ticket
 * migrated (`provenance_source = 'legacy_bytea_converted'`). Without the
 * pin the population silently changes from 2,010 to 2,591 after the re-embed
 * ⇒ the same field name would carry two different populations and the rate
 * would not be comparable between the two states.
 */
export const DRIFT_POPULATION_SOURCE = 'legacy_bytea_converted';

export async function measureDrift(conn, options) {
  const { model, cacheDir, limit } = options;
  const limitSql = limit > 0 ? ' LIMIT $1' : '';
  const rows = await conn.client.query(
    `SELECT v.entry_id, v.embedding::text AS embedding, e.summary, e.content
       FROM knowledge_vectors v
       JOIN knowledge_entries e ON e.id = v.entry_id
      WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE
        AND v.provenance_source = $2
      ORDER BY v.entry_id${limitSql}`,
    limit > 0 ? [limit, DRIFT_POPULATION_SOURCE] : [DRIFT_POPULATION_SOURCE]);
  const embedder = await loadEmbedder(model, cacheDir);
  let drifted = 0;
  for (const row of rows.rows) {
    const fresh = await embedder(buildEmbeddingText(row.summary, row.content));
    const stored = parsePgVector(row.embedding);
    if (cosine(stored, fresh) < 0.95) drifted += 1;
  }
  return {
    measured: true,
    population: rows.rowCount,
    // The provenance filter the population was computed over (V-11).
    populationSource: DRIFT_POPULATION_SOURCE,
    wholePopulation: limit === 0,
    recipe: 'summary_content_4000',
    threshold: 0.95,
    drifted,
    driftedRate: rows.rowCount ? Number((drifted / rows.rowCount).toFixed(4)) : null,
    measuredAt: new Date().toISOString(),
  };
}
