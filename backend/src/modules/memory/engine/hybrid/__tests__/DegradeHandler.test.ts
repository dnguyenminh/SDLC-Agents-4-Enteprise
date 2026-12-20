/**
 * SA4E-461 Wave 2 — DegradeHandler unit tests (IC-55, AC2.10, TC-16).
 *
 * Vector-leg failure degrades to the remaining legs WITH a mandatory
 * structured log (EVERY event — no dedupe); other leg errors are surfaced
 * as leg_errors; all legs failing is a structured error, never silence.
 */
import { describe, it, expect } from 'vitest';
import { resolveLegResults } from '../DegradeHandler.js';
import { HybridSearchError, type LegResult } from '../types.js';

const SCOPE = { userId: 'tester', projectId: 'proj-degrade' };

const VECTOR: LegResult = { leg: 'vector', rankedEntryIds: [1, 2] };
const BM25: LegResult = { leg: 'bm25', rankedEntryIds: [2, 3] };
const GRAPH: LegResult = { leg: 'graph', rankedEntryIds: [3] };

/** A fulfilled/settled outcome shorthand. */
function ok(value: LegResult): PromiseFulfilledResult<LegResult> {
  return { status: 'fulfilled', value };
}
function fail(reason: unknown): PromiseRejectedResult {
  return { status: 'rejected', reason };
}

describe('SA4E-461 UT — DegradeHandler (IC-55/AC2.10)', () => {
  it('UT-DH-01: all legs OK — no degradation, no leg errors', () => {
    const resolved = resolveLegResults([ok(VECTOR), ok(BM25), ok(GRAPH)], SCOPE);
    expect(resolved.legs.length).toBe(3);
    expect(resolved.degraded).toBe(false);
    expect(resolved.degradeReason).toBeNull();
    expect(resolved.legErrors).toEqual([]);
  });

  it('UT-DH-02: vector leg failure => degraded + lexical-only fusion input', () => {
    const resolved = resolveLegResults(
      [fail(new Error('pg vector down')), ok(BM25), ok(GRAPH)], SCOPE,
    );
    expect(resolved.degraded).toBe(true);
    expect(resolved.degradeReason).toBe('pg vector down');
    expect(resolved.legs.map((l) => l.leg)).toEqual(['bm25', 'graph']);
    expect(resolved.legErrors).toEqual([]); // vector degrade is NOT a leg_error
  });

  it('UT-DH-03: BM25 failure => surfaced leg_error, fusion runs on the rest', () => {
    const resolved = resolveLegResults(
      [ok(VECTOR), fail(new Error('fts boom')), ok(GRAPH)], SCOPE,
    );
    expect(resolved.degraded).toBe(false); // only the VECTOR leg degrades
    expect(resolved.legErrors).toEqual([{ leg: 'bm25', reason: 'fts boom' }]);
    expect(resolved.legs.map((l) => l.leg)).toEqual(['vector', 'graph']);
  });

  it('UT-DH-04: graph failure => surfaced leg_error (AC2.9 — never swallowed)', () => {
    const resolved = resolveLegResults(
      [ok(VECTOR), ok(BM25), fail('graph exploded')], SCOPE,
    );
    expect(resolved.legErrors).toEqual([{ leg: 'graph', reason: 'graph exploded' }]);
    expect(resolved.legs.map((l) => l.leg)).toEqual(['vector', 'bm25']);
  });

  it('UT-DH-05: all legs fail => structured HYBRID_ALL_LEGS_FAILED (no silence)', () => {
    try {
      resolveLegResults(
        [fail(new Error('v')), fail(new Error('b')), fail(new Error('g'))], SCOPE,
      );
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(HybridSearchError);
      expect((err as HybridSearchError).code).toBe('HYBRID_ALL_LEGS_FAILED');
      expect((err as Error).message).toContain('v');
      expect((err as Error).message).toContain('b');
      expect((err as Error).message).toContain('g');
    }
  });

  it('UT-DH-06: vector + one other leg fail => degraded AND leg_errors', () => {
    const resolved = resolveLegResults(
      [fail(new Error('vec')), fail(new Error('bm')), ok(GRAPH)], SCOPE,
    );
    expect(resolved.degraded).toBe(true);
    expect(resolved.legErrors).toEqual([{ leg: 'bm25', reason: 'bm' }]);
    expect(resolved.legs.map((l) => l.leg)).toEqual(['graph']);
  });
});
