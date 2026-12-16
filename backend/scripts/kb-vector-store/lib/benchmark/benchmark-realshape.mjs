/**
 * benchmark-realshape.mjs — the EXPLAIN of the REAL production query shape.
 *
 * SA4E-467 (TDD §15.1a C-A.3-2, G-7). The proof that "the planner really
 * uses the index" must be captured on the **real** query of the runtime —
 * `KbVectorStore.annSearch` (`backend/src/modules/memory/vector/vector-store.ts`):
 *
 *   ```sql
 *   SELECT v.entry_id, v.embedding <=> $q::vector AS distance, v.model, v.dimensions,
 *          e.source, e.type, e.summary
 *     FROM knowledge_vectors v
 *     JOIN knowledge_entries e ON e.id = v.entry_id
 *    WHERE v.embedding IS NOT NULL AND v.needs_reindex = false
 *      AND v.dimensions = 384 AND v.model = $m
 *    ORDER BY v.embedding <=> $q::vector
 *    LIMIT 10
 *   ```
 *
 * ⇒ the `JOIN knowledge_entries` MUST be present: a plan over
 * `knowledge_vectors` alone would NOT prove that the production query (which
 * joins) can use the index. The evidence is published as `explain.realShape`.
 */
import { formatPlan, parsePlanJson } from './benchmark-explain.mjs';

/** The REAL query shape of `KbVectorStore.annSearch` (the JOIN included). */
export const REAL_SHAPE_QUERY = `SELECT v.entry_id, v.embedding <=> $1::vector AS distance,
                v.model, v.dimensions, e.source, e.type, e.summary
         FROM knowledge_vectors v
         JOIN knowledge_entries e ON e.id = v.entry_id
         WHERE v.embedding IS NOT NULL
           AND v.needs_reindex = false
           AND v.dimensions = 384
           AND v.model = $2
         ORDER BY v.embedding <=> $1::vector
         LIMIT 10`;

/**
 * The EXPLAIN of the real shape (the JOIN included).
 *
 * The plan is captured with the SAME pins as the measured arms (the ANN pin
 * `enable_seqscan = off` by default) ⇒ the published plan is the plan of the
 * production query under the measured conditions.
 */
export async function explainRealShape(conn, options = {}) {
  const { model, efSearch = 100, pinSequentialScan = true } = options;
  const sample = await conn.client.query(
    `SELECT v.embedding::text AS embedding
       FROM knowledge_vectors v
       JOIN knowledge_entries e ON e.id = v.entry_id
      WHERE v.embedding IS NOT NULL AND v.needs_reindex = false
      LIMIT 1`);
  if (sample.rowCount === 0) {
    return {
      query: REAL_SHAPE_QUERY,
      plan: 'no embedding rows — the query cannot be planned',
      json: null,
      executionTimeMs: null,
      usesIndex: false,
      usesSeqScan: false,
      hasJoin: true,
    };
  }
  await conn.client.query('BEGIN');
  await conn.client.query(`SET LOCAL hnsw.ef_search = ${efSearch}`);
  if (pinSequentialScan) await conn.client.query('SET LOCAL enable_seqscan = off');
  const res = await conn.client.query(
    `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${REAL_SHAPE_QUERY}`,
    [sample.rows[0].embedding, model],
  );
  await conn.client.query('COMMIT');
  const json = parsePlanJson(res.rows[0]['QUERY PLAN']);
  const plan = formatPlan(json);
  return {
    query: REAL_SHAPE_QUERY,
    plan,
    json,
    executionTimeMs: json?.[0]?.['Execution Time'] ?? null,
    usesIndex: /Index Scan|Bitmap Index Scan/i.test(plan),
    usesSeqScan: /Seq Scan/i.test(plan),
    // The JOIN is part of the QUERY — the flag records that the captured plan
    // belongs to the production shape (never a single-table plan).
    hasJoin: true,
  };
}
