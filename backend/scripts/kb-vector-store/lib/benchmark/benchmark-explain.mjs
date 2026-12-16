/**
 * benchmark-explain.mjs — the server-side plan evidence of both arms.
 *
 * SA4E-467 (TDD §9.3, P-5 / P-7 / P-6a). The EXPLAIN of the EXACT arm must
 * show a real `Seq Scan` — without that proof the "exact" arm may silently
 * use the HNSW index and the comparison degenerates into "index vs index".
 *
 * P-6a (G-4) — the ANN arm's plan is PINNED (`enable_seqscan = off`) exactly
 * like the measured ANN queries ⇒ the published plan is the plan of the
 * measurement, not the plan the planner would have chosen on its own.
 *
 * The `Execution Time` of the JSON plan is the server-side ground truth of
 * the query cost; the client-side timer measures the round trip.
 */
import { isAnnIndexName } from '../../../../src/modules/memory/vector/ann-plan-evidence.ts';

/** The ANN / exact query of the benchmark (the same shape for both arms). */
export const BENCHMARK_QUERY = `SELECT v.entry_id, v.embedding <=> $1::vector AS distance
       FROM knowledge_vectors v
      WHERE v.embedding IS NOT NULL AND v.needs_reindex = FALSE
        AND v.dimensions = 384 AND v.model = $2
      ORDER BY v.embedding <=> $1::vector
      LIMIT 10`;

/** The EXPLAIN of one arm — the plan, the JSON and the server-side timing. */
export async function explainArm(conn, options) {
  const { arm, model, efSearch = 100 } = options;
  const sample = await conn.client.query(
    'SELECT embedding::text AS embedding FROM knowledge_vectors WHERE embedding IS NOT NULL LIMIT 1');
  if (sample.rowCount === 0) {
    return {
      arm,
      plan: 'no embedding rows — the query cannot be planned',
      json: null,
      executionTimeMs: null,
      usesIndex: false,
      usesAnyIndexScan: false,
      usesSeqScan: false,
      indexNames: [],
    };
  }
  await conn.client.query('BEGIN');
  if (arm === 'exact') {
    await conn.client.query('SET LOCAL enable_indexscan = off');
    await conn.client.query('SET LOCAL enable_bitmapscan = off');
  } else {
    await conn.client.query(`SET LOCAL hnsw.ef_search = ${efSearch}`);
    // P-6a (G-4) — the SAME pin as the measured ANN queries.
    await conn.client.query('SET LOCAL enable_seqscan = off');
  }
  const res = await conn.client.query(
    `EXPLAIN (ANALYZE, FORMAT JSON) ${BENCHMARK_QUERY}`,
    [sample.rows[0].embedding, model],
  );
  await conn.client.query('COMMIT');
  const json = parsePlanJson(res.rows[0]['QUERY PLAN']);
  return { arm, json, executionTimeMs: json?.[0]?.['Execution Time'] ?? null, ...planFlags(json) };
}

/**
 * The flags of a plan (PURE — unit-tested).
 *
 * G-5 — `usesIndex` means "the plan uses the **ANN (HNSW) index**", NOT "the
 * plan uses an index": the production query JOINs `knowledge_entries`, so its
 * plan can contain the join's btree `Index Scan` while the HNSW is unused. The
 * loose proxy is published separately (`usesAnyIndexScan`) for transparency.
 */
export function planFlags(json) {
  const plan = formatPlan(json);
  const indexNames = collectIndexNames(json);
  return {
    plan,
    indexNames,
    usesIndex: indexNames.some(isAnnIndexName),
    usesAnyIndexScan: /Index Scan|Bitmap Index Scan/i.test(plan),
    usesSeqScan: /Seq Scan/i.test(plan),
  };
}

/** The names of the indexes that the plan nodes use. */
export function collectIndexNames(json) {
  const names = new Set();
  const walk = (node) => {
    if (!node) return;
    if (node['Index Name']) names.add(node['Index Name']);
    for (const child of node.Plans ?? []) walk(child);
  };
  walk(json?.[0]?.Plan);
  return [...names];
}

/** The JSON of the plan (the driver returns a string or an object). */
export function parsePlanJson(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return null;
  }
}

/** The readable plan tree of the JSON plan. */
export function formatPlan(json) {
  const root = json?.[0]?.Plan;
  if (!root) return '';
  const lines = [];
  const walk = (node, depth) => {
    if (!node) return;
    const relation = node['Relation Name'] ? ` on ${node['Relation Name']}` : '';
    // The INDEX NAME is part of the proof (G-5): without it a reader cannot
    // tell the ANN index from the join's btree.
    const index = node['Index Name'] ? ` using ${node['Index Name']}` : '';
    lines.push(`${'  '.repeat(depth)}${node['Node Type']}${index}${relation}`);
    for (const child of node.Plans ?? []) walk(child, depth + 1);
  };
  walk(root, 0);
  return lines.join('\n');
}
