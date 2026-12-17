/**
 * SA4E-467 C-1 (D41) — the V-11 contract guard of the drift artefact.
 *
 * The D33 batch changed the shape of the drift block's `population` from a
 * NUMBER (the row count) to an OBJECT (`{ filter, count }`) ⇒ the public API
 * (`GET /api/v1/kb/vector/stats` → `legacyTextDrift.population`) changed
 * shape ⇒ the integration test that asserts `population > 0` went red and
 * the 467 suite was NOT admissible.
 *
 * V-11 (TDD §4.8.3) is UNCHANGED: the artefact MUST publish `population`
 * (the row count) next to `populationSource` (the literal provenance filter).
 * The filter literal is published ADDITIVELY as `populationFilter` ⇒ a reader
 * can still tell WHICH population the number describes.
 *
 * The V-6′ block is a DIFFERENT contract (TDD §4.8.3.1): it keeps
 * `population{filter,count}` ⇒ this guard pins BOTH shapes so neither can
 * drift again.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../../../../scripts/kb-vector-store/lib/kb-vector-onnx.mjs', () => ({
  loadOnnxEmbedder: async () => async () => {
    const vector = new Array(384).fill(0);
    vector[0] = 1;
    return vector;
  },
}));

import {
  DRIFT_POPULATION_FILTER,
  DRIFT_POPULATION_SOURCE,
  measureDrift,
} from '../../../../../scripts/kb-vector-store/lib/verify/verify-embedding.mjs';
import {
  driftOption,
  evaluateV6PrimeInRun,
} from '../../../../../scripts/kb-vector-store/lib/verify/verify-v6prime-run.mjs';

const DIMENSIONS = 384;

/** A pgvector literal whose component `index` is `value` and the rest are 0. */
function literal(index: number, value: number | string) {
  const parts = new Array(DIMENSIONS).fill('0');
  parts[index] = String(value);
  return `[${parts.join(',')}]`;
}

const SAME = literal(0, 1);
const ORTHOGONAL = literal(1, 1);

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

describe('SA4E-467 C-1 — the drift block keeps the V-11 contract', () => {
  it('publishes `population` as the ROW COUNT (a NUMBER, never an object)', async () => {
    const drift = await driftOf([row(SAME, 1), row(ORTHOGONAL, 2)]);
    expect(typeof drift.population).toBe('number');
    expect(drift.population).toBe(2);
  });

  it('publishes `populationSource` + the filter literal ADDITIVELY', async () => {
    const drift = await driftOf([row(SAME, 1), row(ORTHOGONAL, 2)]);
    expect(drift.populationSource).toBe(DRIFT_POPULATION_SOURCE);
    expect(drift.populationSource).toBe('legacy_bytea_converted');
    expect(drift.populationFilter).toBe(DRIFT_POPULATION_FILTER);
    expect(drift.populationFilter).toContain('legacy_bytea_converted');
    expect(drift.populationRows).toBe(2);
  });

  it('keeps EVERY field of the v3.1 contract (the fix is additive)', async () => {
    const drift = await driftOf([row(SAME, 1), row(ORTHOGONAL, 2)]);
    const fields = [
      'measured', 'population', 'populationSource', 'wholePopulation', 'recipe',
      'threshold', 'drifted', 'driftedRate', 'measuredAt', 'nonComparable',
      'p05', 'p50', 'min', 'max', 'mean', 'percentileMethod', 'reembeddedRows',
      'percentilesMeasured',
    ];
    for (const field of fields) expect(drift).toHaveProperty(field);
    expect(drift.percentileMethod).toBe('PERCENTILE.INC');
    expect(drift.percentilesMeasured).toBe(true);
  });
});

describe('SA4E-467 C-1 — `driftOption` reads the filter + the count over BOTH shapes', () => {
  const legacy = {
    measured: true,
    population: { filter: DRIFT_POPULATION_FILTER, count: 2010 },
    driftedRate: 0.4174,
    p05: 0.362802, p50: 0.994678, min: -0.051994, max: 1, mean: 0.867892,
    percentileMethod: 'PERCENTILE.INC',
  };
  const current = {
    measured: true,
    population: 2010,
    populationRows: 2010,
    populationFilter: DRIFT_POPULATION_FILTER,
    driftedRate: 0.4174,
    p05: 0.362802, p50: 0.994678, min: -0.051994, max: 1, mean: 0.867892,
    percentileMethod: 'PERCENTILE.INC',
  };

  it('reads the CURRENT shape (the number + the additive filter)', () => {
    expect(driftOption(current)).toEqual({
      filter: DRIFT_POPULATION_FILTER, count: 2010, driftedRate: 0.4174,
      p05: 0.362802, p50: 0.994678, min: -0.051994, max: 1, mean: 0.867892,
      percentileMethod: 'PERCENTILE.INC',
    });
  });

  it('still reads the LEGACY object shape (backward compatible)', () => {
    expect(driftOption(legacy)).toEqual(driftOption(current));
  });

  it('is null when the drift was NOT measured', () => {
    expect(driftOption({ measured: false })).toBeNull();
    expect(driftOption(null)).toBeNull();
  });
});

describe('SA4E-467 C-1 — the V-6′ block keeps `population{filter,count}`', () => {
  it('publishes the population descriptor + the population percentiles', async () => {
    const drift = await driftOf([row(SAME, 1), row(ORTHOGONAL, 2)]);
    const reembed = {
      requested: 50,
      population: { filter: DRIFT_POPULATION_FILTER, count: drift.populationRows },
      scores: [{ entry_id: 1, cosine: 1 }, { entry_id: 2, cosine: 0 }],
    };
    const v6prime = evaluateV6PrimeInRun(reembed, drift);
    expect(v6prime.population).toEqual({ filter: DRIFT_POPULATION_FILTER, count: 2 });
    expect(v6prime.driftPopulation).toEqual({ filter: DRIFT_POPULATION_FILTER, count: 2 });
    expect(v6prime.populationsMatch).toBe(true);
    expect(v6prime.populationPercentiles.method).toBe('PERCENTILE.INC');
    expect(v6prime.populationPercentiles.count).toBe(2);
  });
});
