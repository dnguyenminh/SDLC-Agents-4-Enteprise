/**
 * benchmark-protocol.mjs — the P-1 … P-8 measurement driver.
 *
 * SA4E-467 (TDD §9.3). The protocol is BINDING:
 *   - P-1 the two arms are INTERLEAVED per query (never "all exact, then all
 *     ANN") ⇒ the cold/warm bias cannot decide the verdict;
 *   - P-2 the first 20 queries per arm are executed and DISCARDED;
 *   - P-3 R = 5 repetitions per query per arm, the per-query statistic is the
 *     MEDIAN of the 5;
 *   - P-4 the fixed overhead is measured separately (`measureOverhead`);
 *   - P-4a (G-4) the client timer is SUB-MILLISECOND (`performance.now()`,
 *     never `Date.now()`);
 *   - P-6 the same connection, the same LIMIT, `SET LOCAL` inside the
 *     transaction;
 *   - P-6a (G-4) the ANN arm's plan is PINNED (`enable_seqscan = off`) ⇒ the
 *     measured ANN arm is provably the HNSW path;
 *   - P-7 the exact arm keeps the opposite pin (`enable_indexscan = off` +
 *     `enable_bitmapscan = off`) ⇒ the two arms are pinned to opposite plans.
 *
 * The statistics live in
 * `backend/src/modules/memory/vector/benchmark-protocol.ts` (pure, unit
 * tested); this module only drives the SQL.
 */
import {
  perQueryMedians,
  summariseArm,
} from '../../../../src/modules/memory/vector/benchmark-protocol.ts';
import { nowMs } from './benchmark-clock.mjs';

/** One exact-scan query (the sequential plan is forced — P-7). */
export async function runExactQuery(conn, query, model) {
  const startedMs = nowMs();
  await conn.client.query('BEGIN');
  await conn.client.query('SET LOCAL enable_indexscan = off');
  await conn.client.query('SET LOCAL enable_bitmapscan = off');
  const res = await conn.client.query(
    `SELECT v.entry_id FROM knowledge_vectors v
      WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE
        AND v.dimensions = 384 AND v.model = $1
      ORDER BY v.embedding <=> $2::vector
      LIMIT 10`,
    [model, query.literal],
  );
  await conn.client.query('COMMIT');
  return { latencyMs: nowMs() - startedMs, top10: res.rows.map((r) => Number(r.entry_id)) };
}

/**
 * One ANN query at the given `ef_search`.
 *
 * P-6a (G-4) — the plan is PINNED: `enable_seqscan = off` forbids the
 * planner from falling back to a sequential scan ⇒ the measured ANN arm is
 * provably the HNSW path (the plan of each swept `ef` is published in
 * `explainByEf[]`).
 */
export async function runAnnQuery(conn, query, efSearch, model) {
  const startedMs = nowMs();
  await conn.client.query('BEGIN');
  await conn.client.query(`SET LOCAL hnsw.ef_search = ${efSearch}`);
  await conn.client.query('SET LOCAL enable_seqscan = off');
  const res = await conn.client.query(
    `SELECT v.entry_id FROM knowledge_vectors v
      WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE
        AND v.dimensions = 384 AND v.model = $1
      ORDER BY v.embedding <=> $2::vector
      LIMIT 10`,
    [model, query.literal],
  );
  await conn.client.query('COMMIT');
  return { latencyMs: nowMs() - startedMs, top10: res.rows.map((r) => Number(r.entry_id)) };
}

/** P-2 — the warm-up: 20 queries per arm, executed and DISCARDED. */
export async function warmUpArms(conn, queries, options) {
  const { model, efSearch, count } = options;
  const warmupQueries = Math.min(count, queries.length);
  for (let i = 0; i < warmupQueries; i += 1) {
    await runExactQuery(conn, queries[i], model);
    await runAnnQuery(conn, queries[i], efSearch, model);
  }
  return warmupQueries;
}

/**
 * P-1 / P-3 — the interleaved measurement of the two arms.
 *
 * For EVERY query the sequence is `exact → ANN → exact → ANN …` (R pairs) ⇒
 * neither arm is systematically colder than the other.
 */
export async function measureInterleaved(conn, queries, options) {
  const { model, efSearch, repetitions = 5, warmup = 20 } = options;
  const warmupQueries = await warmUpArms(conn, queries, { model, efSearch, count: warmup });
  const exactSamples = queries.map(() => []);
  const annSamples = queries.map(() => []);
  const top10Exact = [];
  const top10Ann = [];

  for (let i = 0; i < queries.length; i += 1) {
    const query = queries[i];
    for (let r = 0; r < repetitions; r += 1) {
      const exact = await runExactQuery(conn, query, model);
      exactSamples[i].push(exact.latencyMs);
      if (r === 0) top10Exact.push(exact.top10);
      const ann = await runAnnQuery(conn, query, efSearch, model);
      annSamples[i].push(ann.latencyMs);
      if (r === 0) top10Ann.push(ann.top10);
    }
  }

  const exactMedians = perQueryMedians(exactSamples);
  const annMedians = perQueryMedians(annSamples);
  return {
    exactMedians,
    annMedians,
    exactSamples,
    annSamples,
    top10Exact,
    top10Ann,
    repetitions,
    warmupQueries,
    exactStats: summariseArm(exactMedians),
    annStats: summariseArm(annMedians),
  };
}
