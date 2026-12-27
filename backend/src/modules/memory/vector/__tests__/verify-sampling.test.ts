/**
 * The pure sampling helpers of the verification list — SA4E-467 unit tests.
 *
 * TDD §4.8.3 (V-6 / V-10, N5). The helpers decide two auditable things:
 * the id-stratified ladder of the V-6 sample and the parameter numbering of
 * the V-10 drift query (the shipped code bound `$1`/`$2` inconsistently ⇒
 * the default mode — the whole population — raised `42P18`).
 */
import { describe, it, expect } from 'vitest';
import {
  buildDriftQuery,
  buildReembedLadder,
  REEMBED_COSINE_THRESHOLD,
  summariseReembedScores,
} from '../../../../../scripts/kb-vector-store/lib/verify/verify-sampling.mjs';

describe('SA4E-467 V-6 — the id-stratified ladder (N5)', () => {
  it('spreads the sample over the whole id range (never a first-N slice)', () => {
    const all = Array.from({ length: 100 }, (_, i) => i + 1);
    const ladder = buildReembedLadder(all, 10);
    expect(ladder).toHaveLength(10);
    expect(ladder[0]).toBe(1);
    expect(ladder[9]).toBe(91);
    expect(ladder).not.toContain(2);
  });

  it('de-duplicates the ids when the sample is bigger than the population', () => {
    const ladder = buildReembedLadder([7, 9], 5);
    expect(new Set(ladder).size).toBe(ladder.length);
    expect(ladder.length).toBeGreaterThan(0);
  });

  it('returns an empty ladder for a non-positive sample size', () => {
    expect(buildReembedLadder([1, 2, 3], 0)).toEqual([]);
    expect(buildReembedLadder([], 10)).toEqual([]);
  });
});

describe('SA4E-467 V-6 — the published distribution', () => {
  it('publishes the min, the p50 and the count below the threshold', () => {
    const summary = summariseReembedScores([
      { entryId: 2, cosine: 0.99 },
      { entryId: 1, cosine: 0.23 },
      { entryId: 3, cosine: 0.5 },
    ]);
    expect(summary.sampled).toBe(3);
    expect(summary.min).toBe(0.23);
    expect(summary.p50).toBe(0.5);
    expect(summary.belowThreshold).toBe(2);
    expect(summary.threshold).toBe(REEMBED_COSINE_THRESHOLD);
  });

  it('publishes EVERY row (a reader must see the whole distribution)', () => {
    const summary = summariseReembedScores([
      { entryId: 9, cosine: 0.99 },
      { entryId: 4, cosine: 0.96 },
    ]);
    expect(summary.scores.map((s) => s.entryId)).toEqual([4, 9]);
    expect(summary.belowThreshold).toBe(0);
  });

  it('never throws on an empty sample', () => {
    const summary = summariseReembedScores([]);
    expect(summary.sampled).toBe(0);
    expect(summary.min).toBeNull();
    expect(summary.belowThreshold).toBe(0);
  });
});

describe('SA4E-467 V-10 — the drift query (the fixed parameter numbering)', () => {
  it('binds the provenance filter when the whole population is measured', () => {
    const query = buildDriftQuery(0, 'legacy_bytea_converted');
    expect(query.sql).toContain('v.provenance_source = $1');
    expect(query.sql).not.toContain('LIMIT');
    expect(query.params).toEqual(['legacy_bytea_converted']);
  });

  it('binds the limit as $2 when the measurement is bounded', () => {
    const query = buildDriftQuery(100, 'legacy_bytea_converted');
    expect(query.sql).toContain('LIMIT $2');
    expect(query.params).toEqual(['legacy_bytea_converted', 100]);
  });
});
