/**
 * verify-sampling.mjs — the PURE sampling helpers of the verification list.
 *
 * SA4E-467 (TDD §4.8.3). Two decisions live here, both of them auditable:
 *
 *   1. the **id-stratified ladder** of V-6 (`floor(i × N / sampleSize)`) — the
 *      N5 amendment forbids the `first-N` sample (a biased slice of the
 *      lowest ids);
 *   2. the **summary of the per-row cosines** — the whole distribution is
 *      published, not only the min/p50, so a reader can tell a *text drift*
 *      (a minority of the rows below the threshold) from a *model mismatch*
 *      (all of them) — the two have the same `min` but a different meaning;
 *   3. the **drift query** (V-10) with its FIXED parameter numbering.
 *
 * No I/O — the module is unit-tested directly.
 */

/** The cosine threshold of V-6 and of the V-10 drift metric. */
export const REEMBED_COSINE_THRESHOLD = 0.95;

/**
 * The id-stratified ladder of the V-6 sample.
 *
 * `floor(i × N / sampleSize)` over the id-sorted population — the same
 * technique as the §4.6.1b audit. The ids are de-duplicated (the same id can
 * be reached twice when `sampleSize > N`).
 */
export function buildReembedLadder(allIds, sampleSize) {
  if (!Array.isArray(allIds) || sampleSize <= 0) return [];
  const ladder = [];
  for (let i = 0; i < sampleSize; i += 1) {
    const index = Math.floor((i * allIds.length) / sampleSize);
    if (index < allIds.length && !ladder.includes(allIds[index])) ladder.push(allIds[index]);
  }
  return ladder;
}

/**
 * The summary of the V-6 scores.
 *
 * `scored` = `[{ entryId, cosine }]`. The result publishes the min, the p50,
 * the count below the threshold and the whole distribution (sorted by id).
 */
export function summariseReembedScores(scored, threshold = REEMBED_COSINE_THRESHOLD) {
  const values = scored.map((s) => s.cosine).sort((a, b) => a - b);
  if (values.length === 0) {
    return { sampled: 0, min: null, p50: null, belowThreshold: 0, threshold, scores: [] };
  }
  const below = scored.filter((s) => s.cosine < threshold);
  return {
    sampled: values.length,
    threshold,
    min: Number(values[0].toFixed(6)),
    p50: Number(values[Math.floor(values.length / 2)].toFixed(6)),
    belowThreshold: below.length,
    scores: [...scored]
      .sort((a, b) => a.entryId - b.entryId)
      .map((s) => ({ entryId: s.entryId, cosine: Number(s.cosine.toFixed(6)) })),
  };
}

/**
 * The percentile of a numeric sample (the PERCENTILE.INC definition — the
 * linear interpolation between the two neighbours).
 *
 * V-6′ (TDD §4.8.3.1) needs `p05` and `median` of the sampled cosines. The
 * method is stated explicitly in the published criterion so a reviewer can
 * recompute it by hand.
 */
export function percentile(values, p) {
  const sorted = (values ?? []).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0];
  const rank = (sorted.length - 1) * Math.min(Math.max(p, 0), 1);
  const low = Math.floor(rank);
  const high = Math.ceil(rank);
  if (low === high) return sorted[low];
  return sorted[low] + (sorted[high] - sorted[low]) * (rank - low);
}

/**
 * The tolerance band of the drift self-consistency test (V-6′ part (b)).
 *
 * `|r_s − r_pop| ≤ 0,20 + 1,96 · √( r_pop · (1 − r_pop) / n )` — the band is
 * published with BOTH ends so a reader never recomputes it from the formula.
 */
export function toleranceBand(rPop, n) {
  const rate = Number(rPop);
  const size = Number(n);
  if (!Number.isFinite(rate) || !Number.isFinite(size) || size <= 0) return null;
  const halfWidth = 0.2 + 1.96 * Math.sqrt((rate * (1 - rate)) / size);
  return {
    lower: Number((rate - halfWidth).toFixed(6)),
    upper: Number((rate + halfWidth).toFixed(6)),
    halfWidth: Number(halfWidth.toFixed(6)),
  };
}

/**
 * The V-10 drift query (the whole population, or a bounded sample).
 *
 * The parameter numbering is FIXED: `$1` is ALWAYS the provenance filter and
 * `$2` is the optional LIMIT. (The shipped code numbered the LIMIT `$1` and
 * the filter `$2` ⇒ with the default `limit = 0` the SQL referenced a
 * parameter that was never bound ⇒ `42P18`.)
 */
export function buildDriftQuery(limit, populationSource) {
  const bounded = Number(limit) > 0;
  const sql = `SELECT v.entry_id, v.embedding::text AS embedding, e.summary, e.content
       FROM knowledge_vectors v
       JOIN knowledge_entries e ON e.id = v.entry_id
      WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE
        AND v.provenance_source = $1
      ORDER BY v.entry_id${bounded ? ' LIMIT $2' : ''}`;
  return {
    sql,
    params: bounded ? [populationSource, Number(limit)] : [populationSource],
  };
}
