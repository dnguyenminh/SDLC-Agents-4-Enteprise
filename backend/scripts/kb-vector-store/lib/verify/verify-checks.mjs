/**
 * verify-checks.mjs — the pure checks of the V-1 … V-10 verification list.
 *
 * SA4E-467 (TDD §4.8.3). V-4 / V-5 compare the legacy `bytea` with the new
 * `pgvector` column; V-7 proves that the planner uses the HNSW index.
 */
import {
  bytesToFloat32Array,
  decodeFloat32Vector,
  toPgVectorLiteral,
} from '../../../../src/modules/memory/vector/bytea-to-vector.ts';

/** V-4 + V-5 — the bytea / pgvector agreement over the sample. */
export function measureAgreement(rows) {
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
export function parsePgVector(text) {
  if (!text) return null;
  const inner = String(text).trim().replace(/^\[/, '').replace(/\]$/, '');
  if (!inner.trim()) return [];
  return inner.split(',').map((part) => Number(part.trim()));
}

/** The cosine similarity of two equal-length vectors. */
export function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/**
 * V-5 — compare the legacy `bytea` with the `pgvector` literal of ONE row.
 *
 * pgvector 0.8.2 has NO `vector::bytea` cast (the cast list is `vector` →
 * `real[]` / `halfvec` / `sparsevec` only) ⇒ the two representations are
 * compared over their FLOAT VALUES: the exact float32 of the legacy bytea
 * against the float32 of the pgvector literal. The pgvector text output is
 * the shortest round-trip form of a float32 ⇒ the comparison is EXACT (the
 * max difference of an untouched row is `0`).
 */
export function compareRepresentations(row) {
  const legacy = bytesToFloat32Array(row.vector);
  if (!legacy) {
    return { identical: false, maxDiff: null, reason: 'the legacy bytea is not decodable' };
  }
  const pg = parsePgVector(row.embedding);
  if (!pg || pg.length !== legacy.length) {
    return {
      identical: false,
      maxDiff: null,
      reason: `dimension mismatch (the bytea has ${legacy.length}, the pgvector has ${pg?.length ?? 0})`,
    };
  }
  let maxDiff = 0;
  for (let i = 0; i < legacy.length; i += 1) {
    const diff = Math.abs(Math.fround(pg[i]) - legacy[i]);
    if (diff > maxDiff) maxDiff = diff;
  }
  return { identical: maxDiff === 0, maxDiff, reason: null };
}

/** V-7 — the EXPLAIN of the ANN query. */
export async function explainAnn(conn, model) {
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
    [sample.rows[0].embedding, model]);
  return { plan: res.rows.map((r) => r['QUERY PLAN']).join('\n'), rows: sample.rowCount };
}
