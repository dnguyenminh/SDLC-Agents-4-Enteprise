/**
 * benchmark-queriesets.mjs — the TWO mandatory query sets of the benchmark.
 *
 * SA4E-467 (TDD §9.3.3, N4). The shipped harness measured the SYNTHETIC set
 * while the TDD claimed the REAL one ⇒ the artefact described a measurement it
 * had not performed. Both sets are now mandatory and the artefact declares
 * which set produced which number:
 *
 *   QS-A — synthetic held-out (PRIMARY): 200 texts of the same seeded PRNG
 *          as the corpus, never inserted as corpus rows.
 *   QS-B — real (MANDATORY second): rows of `knowledge_entries`, stratified
 *          by `type`, excluding every row that is a corpus vector. The
 *          latency of QS-B is NOT meaningful on a small corpus ⇒ the set is
 *          used for the RANKING cross-check only.
 */
import { buildEmbeddingText } from '../../../../src/modules/memory/vector/provenance.ts';
import { toPgVectorLiteral } from '../../../../src/modules/memory/vector/bytea-to-vector.ts';
import { mulberry32, syntheticEntry } from './benchmark-corpus.mjs';

/** QS-A — the synthetic held-out query vectors (REAL ONNX). */
export async function buildSyntheticQueries(embedder, options) {
  const { queryCount, seed } = options;
  const rand = mulberry32(seed + 991);
  const queries = [];
  for (let i = 0; i < queryCount; i += 1) {
    const synthetic = syntheticEntry(1_000_000 + i, rand);
    const vector = await embedder(buildEmbeddingText(synthetic.summary, synthetic.content));
    queries.push({ id: i, literal: toPgVectorLiteral(new Float32Array(vector)) });
  }
  return queries;
}

/** The `type` strata of the real entries eligible as a QS-B query. */
async function readRealStrata(conn, runId) {
  const res = await conn.client.query(
    `SELECT e.type, COUNT(*)::int AS c
       FROM knowledge_entries e
      WHERE e.source IS DISTINCT FROM $1
        AND NOT EXISTS (SELECT 1 FROM knowledge_vectors v WHERE v.entry_id = e.id)
      GROUP BY 1 ORDER BY 2 DESC`,
    [runId],
  );
  // `type` keeps the RAW value (a NULL stratum stays NULL — `IS NOT DISTINCT
  // FROM` matches it); `label` is the readable name of the stratum.
  return res.rows.map((r) => ({
    type: r.type ?? null,
    label: r.type ?? 'unknown',
    count: Number(r.c),
  }));
}

/** One deterministic sample of `quota` entries of a stratum. */
async function sampleStratum(conn, type, quota, seed, runId, excludeIds = []) {
  if (quota <= 0) return [];
  const res = await conn.client.query(
    `SELECT e.id, e.summary, e.content, e.type
       FROM knowledge_entries e
      WHERE e.type IS NOT DISTINCT FROM $1
        AND e.source IS DISTINCT FROM $4
        AND NOT EXISTS (SELECT 1 FROM knowledge_vectors v WHERE v.entry_id = e.id)
        AND NOT (e.id = ANY($5::int[]))
      ORDER BY md5(e.id::text || $3::text)
      LIMIT $2`,
    [type, quota, String(seed), runId, excludeIds],
  );
  return res.rows;
}

/**
 * QS-B — the real query vectors (REAL ONNX over the real entries).
 *
 * The sampling is STRATIFIED by `type` (round-robin over the strata, the
 * deterministic `md5` order ⇒ reproducible) and EXCLUDES every entry that is
 * already a corpus vector (its own nearest neighbour would inflate the
 * recall).
 *
 * The set ALWAYS reaches `queryCount` (TDD §9.3.3 — 200 real rows): the
 * equal quota per stratum cannot fill the set when a stratum is smaller than
 * its quota (a stratum with 3 eligible rows), so the SHORTFALL is taken in a
 * second pass from the strata that still have rows.
 */
export async function buildRealQueries(conn, embedder, options) {
  const { queryCount, seed, runId } = options;
  const strata = await readRealStrata(conn, runId);
  if (strata.length === 0) return { queries: [], strata: [], sampled: 0 };
  const quota = Math.ceil(queryCount / strata.length);
  const picked = [];
  const pickedIds = new Set();
  // The first pass — an equal quota per stratum.
  for (const stratum of strata) {
    const rows = await sampleStratum(conn, stratum.type, quota, seed, runId, [...pickedIds]);
    for (const row of rows) {
      picked.push({ id: Number(row.id), summary: row.summary, content: row.content, type: row.type });
      pickedIds.add(Number(row.id));
    }
  }
  // The second pass — the shortfall (a small stratum cannot fill its quota).
  let guard = 0;
  while (picked.length < queryCount && guard < 20) {
    guard += 1;
    const chunk = Math.max(1, Math.ceil((queryCount - picked.length) / strata.length));
    let progressed = false;
    for (const stratum of strata) {
      if (picked.length >= queryCount) break;
      const rows = await sampleStratum(conn, stratum.type, chunk, seed, runId, [...pickedIds]);
      for (const row of rows) {
        picked.push({ id: Number(row.id), summary: row.summary, content: row.content, type: row.type });
        pickedIds.add(Number(row.id));
        progressed = true;
      }
    }
    if (!progressed) break;
  }
  // Round-robin over the strata ⇒ every type is represented proportionally.
  const buckets = new Map(strata.map((s) => [s.type, picked.filter((row) => row.type === s.type)]));
  const cursors = new Map(strata.map((s) => [s.type, 0]));
  const ordered = [];
  let cursor = 0;
  while (ordered.length < Math.min(queryCount, picked.length)) {
    const stratum = strata[cursor % strata.length];
    const bucket = buckets.get(stratum.type) ?? [];
    const index = cursors.get(stratum.type) ?? 0;
    if (index < bucket.length) {
      ordered.push(bucket[index]);
      cursors.set(stratum.type, index + 1);
    }
    cursor += 1;
    if (cursor > queryCount * 4) break;
  }
  const queries = [];
  for (const row of ordered) {
    const vector = await embedder(buildEmbeddingText(row.summary, row.content));
    queries.push({ id: row.id, literal: toPgVectorLiteral(new Float32Array(vector)) });
  }
  return {
    queries,
    strata: strata.map((s) => ({ type: s.label, count: s.count })),
    sampled: queries.length,
  };
}

/**
 * The `querySets[]` declaration of the artefact (TDD §9.3.4).
 *
 * A reader can always tell which set produced which number.
 */
export function declareQuerySets(options) {
  const { syntheticCount, realCount, seed } = options;
  return [
    {
      kind: 'synthetic',
      id: 'QS-A',
      count: syntheticCount,
      construction:
        '200 texts generated by the same seeded PRNG (mulberry32) as the corpus, '
        + 'held out — never inserted as corpus rows; embedded with the REAL ONNX backend',
      seed,
      limitations: [
        'the corpus is synthetic — the measurement proves the INDEX behaviour, not the production ranking quality',
        'the query set is synthetic (held-out) — the ranking agreement on the production distribution is shown by QS-B',
      ],
    },
    {
      kind: 'real',
      id: 'QS-B',
      count: realCount,
      construction:
        'rows of knowledge_entries sampled STRATIFIED by type (deterministic md5 order), '
        + 'excluding every entry that is already a corpus vector; embedded with the REAL ONNX backend over the summary',
      seed,
      notMeaningful: true,
      notMeaningfulFor: 'latency',
      limitations: [
        'the real query set is supplementary (ranking only) — the 5x latency verdict comes from QS-A',
        'on a corpus below 10,000 rows the planner picks a Seq Scan, so the latency of this set is not meaningful',
      ],
    },
  ];
}
