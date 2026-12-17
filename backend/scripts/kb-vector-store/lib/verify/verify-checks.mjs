/**
 * verify-checks.mjs — the pure checks of the V-1 … V-10 verification list.
 *
 * SA4E-467 (TDD §4.8.3). V-4 / V-5 compare the legacy `bytea` with the new
 * `pgvector` column; V-7 proves that the planner uses the HNSW index.
 *
 * M9 — a NON-FINITE component is NOT comparable: the parse fails closed and
 * the cosine returns `NaN` ⇒ the caller counts the row in `nonComparable`
 * instead of mistaking it for "not drifted".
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
  let nonComparable = 0;
  for (const row of rows) {
    const decoded = decodeFloat32Vector(row.vector);
    const literal = decoded ? toPgVectorLiteral(decoded.values) : null;
    const fromPg = parsePgVector(row.embedding);
    if (decoded && fromPg && fromPg.length === decoded.values.length) {
      let maxDiff = 0;
      for (let i = 0; i < fromPg.length; i++) {
        maxDiff = Math.max(maxDiff, Math.abs(fromPg[i] - decoded.values[i]));
      }
      if (maxDiff <= 1e-6) identical += 1;
      maxSelfDistance = Math.max(maxSelfDistance, maxDiff);
    } else {
      // M9 — the row is NOT comparable (an undecodable bytea or a non-finite
      // pgvector component) ⇒ it never counts as "identical".
      nonComparable += 1;
    }
    void literal;
  }
  return { maxSelfDistance, identical, nonComparable };
}

/**
 * Parse the components of a pgvector text literal — WITHOUT the finiteness
 * guard (the diagnostics of M9 need to see the offending component).
 */
export function parsePgVectorComponents(text) {
  if (!text) return null;
  const inner = String(text).trim().replace(/^\[/, '').replace(/\]$/, '');
  if (!inner.trim()) return [];
  return inner.split(',').map((part) => Number(part.trim()));
}

/**
 * Parse a pgvector text literal.
 *
 * M9 — a component that is not finite makes the whole literal NOT
 * COMPARABLE ⇒ the parse returns `null` (fail-closed) instead of a vector
 * that carries a `NaN` into the arithmetic.
 */
export function parsePgVector(text) {
  const values = parsePgVectorComponents(text);
  if (values === null) return null;
  if (values.some((value) => !Number.isFinite(value))) return null;
  return values;
}

/**
 * The cosine similarity of two equal-length vectors.
 *
 * M9 — every non-comparable input yields `NaN`: a length mismatch, a
 * non-finite component, a zero norm or a non-finite result. `NaN` is NEVER
 * silently read as "0" (that would count a broken row as "not drifted").
 */
export function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return Number.NaN;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) return Number.NaN;
    dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return Number.NaN;
  const value = dot / (Math.sqrt(na) * Math.sqrt(nb));
  return Number.isFinite(value) ? value : Number.NaN;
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
  if (!pg) {
    const raw = parsePgVectorComponents(row.embedding);
    const reason = raw === null
      ? 'the pgvector literal is missing'
      : 'the pgvector literal carries a non-finite component (or is not decodable)';
    return { identical: false, maxDiff: null, reason };
  }
  if (pg.length !== legacy.length) {
    return {
      identical: false,
      maxDiff: null,
      reason: `dimension mismatch (the bytea has ${legacy.length}, the pgvector has ${pg.length})`,
    };
  }
  let maxDiff = 0;
  for (let i = 0; i < legacy.length; i += 1) {
    const diff = Math.abs(Math.fround(pg[i]) - legacy[i]);
    if (diff > maxDiff) maxDiff = diff;
  }
  return { identical: maxDiff === 0, maxDiff, reason: null };
}

/**
 * F-9 — the tri-state of a checklist row.
 *
 * A checklist verdict is `true` / `false` / `null` ("not measured" — M8) ⇒
 * the row MUST carry the SAME three states: `null` is NOT a pass (the reader
 * would mistake it for a PASS) and it is NOT a failure either (M8 — "not
 * measured" never blocks). The helper is PURE ⇒ it is unit-tested directly.
 */
export function checklistPassedState(passed) {
  if (passed === true) return true;
  if (passed === false) return false;
  return null;
}

/**
 * F-9 — the ids of the checklist rows that EXPLICITLY failed.
 *
 * Only `passed === false` is a failure: a `null` row is "not measured" (M8)
 * and MUST NOT land in the `failed` list.
 */
export function failedCheckIds(checks) {
  return (checks ?? []).filter((check) => check.passed === false).map((check) => check.id);
}

/**
 * F-10 — the ids of the checklist rows that were NOT MEASURED.
 *
 * A row with `passed === null` was NOT MEASURED (M8 / F-9 / F-10): it is
 * published in `notMeasured[]` so a reader never mistakes it for a PASS.
 */
export function notMeasuredCheckIds(checks) {
  return (checks ?? []).filter((check) => check.passed === null).map((check) => check.id);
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
