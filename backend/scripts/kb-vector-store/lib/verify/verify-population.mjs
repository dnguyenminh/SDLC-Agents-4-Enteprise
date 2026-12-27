/**
 * verify-population.mjs — the population-level checks of the V-list.
 *
 * SA4E-467 (TDD §4.8.3, N5). The checks that can be answered by SQL run as
 * SQL over the WHOLE population — never over a sample.
 */
import { compareRepresentations, measureAgreement } from './verify-checks.mjs';

/** One check entry of the report. */
function check(id, description, expected, actual, passed) {
  return { id, description, expected, actual, passed };
}

/** The counts of the whole population (one query). */
export async function readPopulationCounts(conn) {
  const res = await conn.client.query(`
    SELECT
      COUNT(*)::int AS total_rows,
      COUNT(*) FILTER (WHERE embedding IS NOT NULL)::int AS with_embedding,
      COUNT(*) FILTER (WHERE vector IS NOT NULL)::int AS with_bytea,
      COUNT(*) FILTER (WHERE needs_reindex = TRUE)::int AS stale,
      COUNT(*) FILTER (WHERE backend_kind = 'hash' AND embedding IS NOT NULL)::int AS hash_in_onnx,
      COUNT(*) FILTER (WHERE content_hash = '' OR model IS NULL OR dimensions IS NULL)::int AS incomplete,
      COUNT(*) FILTER (WHERE embedding IS NOT NULL AND needs_reindex = FALSE)::int AS searchable,
      COUNT(DISTINCT model) FILTER (WHERE embedding IS NOT NULL)::int AS distinct_models
    FROM knowledge_vectors`);
  return res.rows[0];
}

/**
 * V-5 — the byte-identity of the two representations over the WHOLE
 * population.
 *
 * The ANN path reads the `embedding` column, the exact-scan fallback reads
 * the `vector` bytea ⇒ a divergence means the two read paths return
 * different rankings for the same query (a silent, total recall failure of
 * the fallback). A sample cannot see a systematic drift ⇒ the gate is the
 * whole population.
 *
 * pgvector 0.8.2 has NO `vector::bytea` cast (the cast list is `vector` →
 * `real[]` / `halfvec` / `sparsevec` only) ⇒ the comparison runs over the
 * FLOAT VALUES: the exact float32 of the legacy bytea against the float32 of
 * the pgvector literal (the pgvector text output is the shortest round-trip
 * form of a float32 ⇒ an untouched row has a max difference of exactly `0`).
 */
export async function measureByteIdentity(conn) {
  const counts = await conn.client.query(
    'SELECT COUNT(*)::int AS c FROM knowledge_vectors WHERE embedding IS NOT NULL');
  const population = counts.rows[0].c;
  const batchSize = 500;
  let divergent = 0;
  let compared = 0;
  let maxDiff = 0;
  const reasons = [];

  for (let offset = 0; offset < population; offset += batchSize) {
    const rows = await conn.client.query(
      `SELECT entry_id, vector, embedding::text AS embedding
         FROM knowledge_vectors
        WHERE embedding IS NOT NULL
        ORDER BY entry_id
        LIMIT $1 OFFSET $2`,
      [batchSize, offset]);
    for (const row of rows.rows) {
      const verdict = compareRepresentations(row);
      compared += 1;
      if (!verdict.identical) {
        divergent += 1;
        if (verdict.reason) reasons.push(`entry ${row.entry_id}: ${verdict.reason}`);
      } else if (verdict.maxDiff !== null && verdict.maxDiff > maxDiff) {
        maxDiff = verdict.maxDiff;
      }
    }
  }

  return {
    divergent,
    population,
    compared,
    maxDiff,
    method: 'exact float32 comparison of the legacy bytea and the pgvector literal (no vector::bytea cast in pgvector 0.8.2)',
    reasons: reasons.slice(0, 10),
  };
}

/**
 * The population-level checks of the report.
 *
 * `expectedTotal` is a PARAMETER of the verification (N5): the assertion is
 * `count === expectedTotal`, never `count > 0` — the `> 0` assertion passes
 * on a half-run migration (2,010 rows after a partial run).
 */
export function buildPopulationChecks(counts, options) {
  const { expectedTotal, byteIdentity } = options;
  const c = counts;
  return [
    check('V-1', 'knowledge_vectors row count', expectedTotal, c.total_rows,
      c.total_rows === expectedTotal),
    check('V-1b', 'rows with a pgvector embedding', 'total_rows - stale', c.with_embedding,
      c.with_embedding === c.total_rows - c.stale),
    check('V-1c', 'rows with needs_reindex = true (the quarantined group)', 'reported', c.stale, true),
    check('V-1d', 'hash rows inside the ONNX column', 0, c.hash_in_onnx, c.hash_in_onnx === 0),
    check('V-3', 'rows with an empty content_hash / null model / null dimensions', 0, c.incomplete,
      c.incomplete === 0),
    check('V-9', 'distinct models among the searchable rows', 1, c.distinct_models,
      c.distinct_models === 1),
    check('V-5', 'bytea / pgvector byte-identity over the WHOLE population', 0,
      byteIdentity.divergent, byteIdentity.divergent === 0),
  ];
}

/** V-2 — the rows whose embedding dimension differs from 384. */
export async function measureDimensionMismatch(conn) {
  const res = await conn.client.query(
    'SELECT COUNT(*)::int AS bad FROM knowledge_vectors WHERE embedding IS NOT NULL AND vector_dims(embedding) <> 384');
  return res.rows[0].bad;
}

/** V-5b — the sample-based cosine sanity check (secondary, never the gate). */
export function buildSampleAgreementCheck(sampleRows) {
  const agreement = measureAgreement(sampleRows);
  return check('V-5b', 'bytea / pgvector cosine agreement over a sample (secondary)',
    'max <= 1e-6', agreement.maxSelfDistance, agreement.maxSelfDistance <= 1e-6);
}
