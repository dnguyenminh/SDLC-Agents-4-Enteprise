/**
 * F-8 — the V-10 drift rate is FAIL-CLOSED like the V-6′ side of the formula.
 *
 * SA4E-467 batch 5 (TA review of batch 4, finding F-8). The V-6′ side
 * (`evaluateV6Prime`) counts a non-comparable row (a NaN cosine) in the
 * NUMERATOR of `r_s` (`r_s = (below + nonComparable) / n` — M9) ⇒ the V-10
 * side was asymmetric: the NaN row sat in the DENOMINATOR only ⇒ one broken
 * row was read as "not drifted" ⇒ the rate was optimistic (M9 / TDD:3073).
 *
 * The fix: `driftedRate = (drifted + nonComparable) / rows.rowCount`.
 * With `nonComparable = 0` (the measured UAT population) the rate is
 * UNCHANGED — the chartered AC-A.1c = 839 / 2.010 = 41,74 %.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../../../../scripts/kb-vector-store/lib/kb-vector-onnx.mjs', () => ({
  loadOnnxEmbedder: async () => async () => {
    const vector = new Array(384).fill(0);
    vector[0] = 1;
    return vector;
  },
}));

import { measureDrift } from '../../../../../scripts/kb-vector-store/lib/verify/verify-embedding.mjs';

const DIMENSIONS = 384;

/** A pgvector literal whose component `index` is `value` and the rest are 0. */
function literal(index: number, value: number | string) {
  const parts = new Array(DIMENSIONS).fill('0');
  parts[index] = String(value);
  return `[${parts.join(',')}]`;
}

const SAME = literal(0, 1);
const ORTHOGONAL = literal(1, 1);
const NOT_FINITE = literal(0, 'NaN');

/** A fake connection that returns the given rows (the drift query is real). */
function fakeConn(rows: unknown[]) {
  return { client: { query: async () => ({ rows, rowCount: rows.length }) } };
}

/** One measured row (the `embedding` literal + the text of the entry). */
function row(embedding: string, id: number) {
  return { entry_id: id, embedding, summary: `summary ${id}`, content: `content ${id}` };
}

/** The drift measurement over the given rows (the real `measureDrift`). */
async function driftOf(rows: unknown[]) {
  return measureDrift(fakeConn(rows), { model: 'test/model', cacheDir: 'cache', limit: 0 });
}

describe('SA4E-467 F-8 — a NaN cosine is counted in the drift rate', () => {
  it('one non-comparable row ⇒ the rate is NOT optimistic', async () => {
    const drift = await driftOf([row(SAME, 1), row(NOT_FINITE, 2)]);
    expect(drift.nonComparable).toBe(1);
    expect(drift.drifted).toBe(0);
    // fail-closed: (0 drifted + 1 non-comparable) / 2 rows = 0,5 (NOT 0).
    expect(drift.driftedRate).toBe(0.5);
  });

  it('the population descriptor stays the denominator', async () => {
    const drift = await driftOf([row(SAME, 1), row(NOT_FINITE, 2)]);
    expect(drift.populationRows).toBe(2);
    // C-1 (D41) — V-11 (TDD §4.8.3): `population` is the ROW COUNT (a
    // NUMBER), never an object ⇒ the public API contract
    // (`legacyTextDrift.population`) holds.
    expect(drift.population).toBe(2);
    expect(drift.populationFilter).toContain('legacy_bytea_converted');
  });

  it('the drifted rows are still counted with their own class', async () => {
    const drift = await driftOf([row(ORTHOGONAL, 1), row(SAME, 2)]);
    expect(drift.drifted).toBe(1);
    expect(drift.nonComparable).toBe(0);
    expect(drift.driftedRate).toBe(0.5);
  });
});

describe('SA4E-467 F-8 — the regression of AC-A.1c (839 / 2.010 = 41,74 %)', () => {
  it('the rate is UNCHANGED when no row is non-comparable', async () => {
    const rows = [
      ...Array(839).fill(null).map((_, i) => row(ORTHOGONAL, i + 1)),
      ...Array(1171).fill(null).map((_, i) => row(SAME, i + 840)),
    ];
    const drift = await driftOf(rows);
    expect(drift.drifted).toBe(839);
    expect(drift.nonComparable).toBe(0);
    expect(drift.populationRows).toBe(2010);
    expect(drift.driftedRate).toBe(0.4174);
  });
});
