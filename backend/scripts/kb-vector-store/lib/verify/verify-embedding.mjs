/**
 * verify-embedding.mjs — the embedding-based checks of the verification list.
 *
 * SA4E-467 (TDD §4.8.3). V-6′ re-embeds a sample of the PINNED legacy group
 * and compares the cosine; V-10 measures the legacy text drift —
 * REPORTING-ONLY, it NEVER fails the run.
 *
 * D26 (v3.1) — the population of BOTH is PINNED to
 * `provenance_source = 'legacy_bytea_converted' AND embedding IS NOT NULL AND
 * needs_reindex = false` (the 2,010 rows the migration wrote) ⇒ `r_s` and
 * `r_pop` are computed over the SAME rows ⇒ the self-consistency test of
 * V-6′ part (b) is meaningful. ONE source (`DRIFT_POPULATION_SOURCE` +
 * `readPinnedPopulation`) feeds both denominators.
 */
import { buildEmbeddingText } from '../../../../src/modules/memory/vector/provenance.ts';
import { loadOnnxEmbedder } from '../kb-vector-onnx.mjs';
import { cosine, parsePgVector } from './verify-checks.mjs';
import { PERCENTILE_METHOD, summariseCosines } from './verify-drift-distribution.mjs';
import {
  buildDriftQuery,
  buildReembedLadder,
  REEMBED_COSINE_THRESHOLD,
} from './verify-sampling.mjs';

/** Load the REAL ONNX backend (cache-first, no network on a cache hit). */
async function loadEmbedder(model, cacheDir) {
  return loadOnnxEmbedder({
    modelId: model, cacheDir, loggerName: 'kb-vector-verify', assertOnnx: false,
  });
}

/** The cosine threshold of V-6′ and of the V-10 drift metric. */
export { REEMBED_COSINE_THRESHOLD };

/** The provenance filter of the pinned population (V-11 / D26). */
export const DRIFT_POPULATION_SOURCE = 'legacy_bytea_converted';

/** The published descriptor of the pinned population (both denominators). */
export const DRIFT_POPULATION_FILTER =
  'provenance_source = legacy_bytea_converted AND embedding IS NOT NULL AND needs_reindex = false';

/**
 * The ids of the PINNED population — the ONE source of the V-6′ and the V-10
 * denominators (D26).
 */
export async function readPinnedPopulation(conn) {
  const res = await conn.client.query(
    `SELECT v.entry_id FROM knowledge_vectors v
      WHERE v.provenance_source = $1 AND v.embedding IS NOT NULL AND v.needs_reindex = FALSE
      ORDER BY v.entry_id`,
    [DRIFT_POPULATION_SOURCE]);
  return res.rows.map((row) => Number(row.entry_id));
}

/**
 * V-6′ — the re-embed SAMPLE over the PINNED population.
 *
 * N5 (TDD §4.8.3): the sample MUST be stratified by `entry_id` — the
 * deterministic `floor(i × N / 50)` ladder over the id range (the same
 * technique as the §4.6.1b audit). A `first-N` sample takes the lowest ids
 * only ⇒ a biased slice of a corpus whose id order correlates with the
 * ingest history.
 *
 * The function returns the SAMPLE (the scores + the population descriptor);
 * the verdict is the pure `evaluateV6Prime` (it needs the same-run V-10 rate).
 */
export async function verifyReembed(conn, options) {
  const { model, cacheDir, sampleSize } = options;
  const all = await readPinnedPopulation(conn);
  const population = { filter: DRIFT_POPULATION_FILTER, count: all.length };
  if (sampleSize <= 0) return notMeasuredSample(population, sampleSize, 'KB_VECTOR_REEMBED_SAMPLE=0');
  if (all.length === 0) return notMeasuredSample(population, sampleSize, 'no ONNX rows');
  const ladder = buildReembedLadder(all, sampleSize);
  const rows = await conn.client.query(
    `SELECT v.entry_id, v.embedding::text AS embedding, e.summary, e.content, e.type
       FROM knowledge_vectors v
       JOIN knowledge_entries e ON e.id = v.entry_id
      WHERE v.entry_id = ANY($1::bigint[])
        AND v.provenance_source = $2 AND v.embedding IS NOT NULL AND v.needs_reindex = FALSE
      ORDER BY v.entry_id`,
    [ladder, DRIFT_POPULATION_SOURCE]);
  if (rows.rowCount === 0) return notMeasuredSample(population, sampleSize, 'no ONNX rows');
  const embedder = await loadEmbedder(model, cacheDir);
  const scored = [];
  for (const row of rows.rows) {
    const fresh = await embedder(buildEmbeddingText(row.summary, row.content));
    const stored = parsePgVector(row.embedding);
    // M9 — a non-finite cosine is NOT comparable ⇒ it is published as such.
    scored.push({ entry_id: Number(row.entry_id), cosine: cosine(stored, fresh) });
  }
  return {
    sampled: scored.length,
    requested: sampleSize,
    scores: scored,
    nonComparable: scored.filter((row) => !Number.isFinite(row.cosine)).length,
    population,
    stratification: 'entry_id ladder — floor(i * N / sampleSize)',
    model,
    sampleMeasured: true,
    skipped: null,
  };
}

/** The "not measured" shape of the sample (M8 — never a failure). */
function notMeasuredSample(population, requested, reason) {
  return {
    sampled: 0,
    requested,
    scores: [],
    nonComparable: 0,
    population,
    stratification: 'entry_id ladder — floor(i * N / sampleSize)',
    model: null,
    sampleMeasured: false,
    skipped: reason,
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
 *
 * M9 — a non-finite cosine is NOT comparable ⇒ the row is counted in
 * `nonComparable` and NEVER as "not drifted".
 *
 * D33 (v3.3) — the loop ALREADY computes the cosine of EVERY row of the
 * pinned population; the values are now COLLECTED and published as the
 * population's distribution (p05 / p50 / min / max / mean — the shared
 * PERCENTILE.INC helper) ⇒ the V-6′ relative floor and the anti-collapse
 * guard are measurable in the SAME run (the cost is 0 — no second re-embed).
 *
 * F-8 — the SAME rule as the V-6′ side of the same formula (M9): the
 * non-comparable rows are in the NUMERATOR of the rate (they are a failure of
 * the comparison, not "not drifted") ⇒ the rate is never optimistic. With
 * `nonComparable = 0` (the measured UAT population) the rate is UNCHANGED
 * (AC-A.1c = 839 / 2.010 = 41,74 %).
 */
export async function measureDrift(conn, options) {
  const { model, cacheDir, limit } = options;
  const query = buildDriftQuery(limit, DRIFT_POPULATION_SOURCE);
  const rows = await conn.client.query(query.sql, query.params);
  const embedder = await loadEmbedder(model, cacheDir);
  let drifted = 0;
  let nonComparable = 0;
  const cosines = [];
  for (const row of rows.rows) {
    const fresh = await embedder(buildEmbeddingText(row.summary, row.content));
    const stored = parsePgVector(row.embedding);
    const value = cosine(stored, fresh);
    cosines.push(value);
    if (!Number.isFinite(value)) { nonComparable += 1; continue; }
    if (value < 0.95) drifted += 1;
  }
  const distribution = summariseCosines(cosines);
  return {
    measured: true,
    // The population descriptor (the artefact contract of §4.8.3.1) — the
    // reviewer must be able to compare it with the V-6′ denominator.
    population: { filter: DRIFT_POPULATION_FILTER, count: rows.rowCount },
    populationRows: rows.rowCount,
    // The provenance filter the population was computed over (V-11).
    populationSource: DRIFT_POPULATION_SOURCE,
    wholePopulation: limit === 0,
    recipe: 'summary_content_4000',
    threshold: 0.95,
    drifted,
    // F-8 — fail-closed, exactly like the V-6′ side of the same formula
    // (M9): a non-comparable row (a NaN cosine) is in the NUMERATOR.
    driftedRate: rows.rowCount ? Number(((drifted + nonComparable) / rows.rowCount).toFixed(4)) : null,
    nonComparable,
    // D33 (v3.3) — the population's distribution (the same run, no extra
    // inference): the V-6′ relative floor and the anti-collapse guard need
    // the population's percentiles.
    p05: distribution.p05,
    p50: distribution.p50,
    min: distribution.min,
    max: distribution.max,
    mean: distribution.mean,
    percentileMethod: PERCENTILE_METHOD,
    reembeddedRows: rows.rowCount,
    percentilesMeasured: true,
    measuredAt: new Date().toISOString(),
  };
}
