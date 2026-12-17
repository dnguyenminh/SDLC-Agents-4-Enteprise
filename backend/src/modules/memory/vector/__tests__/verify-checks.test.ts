/**
 * The representation comparison of V-5 — SA4E-467 unit tests (M7).
 *
 * D21 — the V-5 gate must prove the **exact byte** of the legacy `bytea`
 * against the new `pgvector` column. `compareRepresentations`
 * (`lib/verify/verify-checks.mjs`) is the normative implementation of that
 * comparison — it was exported but NOT covered by any test.
 *
 * The four cases below are the fail-closed contract:
 *   (a) the representations are identical  ⇒ `identical = true`;
 *   (b) they differ by ONE ULP              ⇒ `identical = false` (+ the
 *       measured `maxDiff` / `maxSelfDistance` is > 0 — never rounded away);
 *   (c) their LENGTHS differ                ⇒ NOT comparable (never identical);
 *   (d) the bytea is not decodable          ⇒ NOT comparable (never identical).
 */
import { describe, it, expect } from 'vitest';
import {
  compareRepresentations,
  cosine,
  measureAgreement,
  parsePgVector,
  parsePgVectorComponents,
} from '../../../../../scripts/kb-vector-store/lib/verify/verify-checks.mjs';

const DIMS = 384;

/** A deterministic float32 vector (the legacy bytea's payload). */
function legacyValues(seed = 1): Float32Array {
  const values = new Float32Array(DIMS);
  for (let i = 0; i < DIMS; i += 1) values[i] = Math.fround((i + 1) / (seed + 100));
  return values;
}

/** The legacy bytea of a float32 vector (little-endian, 4 bytes per component). */
function legacyBytea(values: Float32Array): Buffer {
  const buffer = Buffer.alloc(values.length * 4);
  for (let i = 0; i < values.length; i += 1) buffer.writeFloatLE(values[i], i * 4);
  return buffer;
}

/** The pgvector text literal of a float32 vector (the shortest round-trip form). */
function pgLiteral(values: Float32Array): string {
  return `[${Array.from(values, (v) => v.toPrecision(9)).join(',')}]`;
}

/** The NEXT float32 after `value` (the exact 1-ULP neighbour). */
function nextFloat32(value: number): number {
  const f32 = new Float32Array([value]);
  const u32 = new Uint32Array(f32.buffer);
  u32[0] += 1;
  return new Float32Array(u32.buffer)[0];
}

describe('SA4E-467 M7 (a) — the IDENTICAL representations', () => {
  it('an untouched row ⇒ `identical = true` and `maxDiff = 0`', () => {
    const values = legacyValues();
    const result = compareRepresentations({
      vector: legacyBytea(values),
      embedding: pgLiteral(values),
    });
    expect(result.identical).toBe(true);
    expect(result.maxDiff).toBe(0);
    expect(result.reason).toBeNull();
  });

  it('the agreement counter counts the row as identical', () => {
    const values = legacyValues();
    const measured = measureAgreement([
      { vector: legacyBytea(values), embedding: pgLiteral(values) },
    ]);
    expect(measured.identical).toBe(1);
    expect(measured.nonComparable).toBe(0);
    // The SAMPLE counter compares the decimal literal with the float32 (the
    // literal carries ~9 significant digits ⇒ a residual of the order of
    // 1e-8) ⇒ it uses the 1e-6 tolerance. The EXACT gate is
    // `compareRepresentations` (the population check of V-5) — it measures 0.
    expect(measured.maxSelfDistance).toBeLessThan(1e-6);
  });
});

describe('SA4E-467 M7 (b) — a 1-ULP difference is NEVER identical', () => {
  it('`identical = false` and the measured `maxDiff` is > 0', () => {
    const values = legacyValues();
    const shifted = Float32Array.from(values);
    shifted[7] = nextFloat32(shifted[7]);
    const result = compareRepresentations({
      vector: legacyBytea(values),
      embedding: pgLiteral(shifted),
    });
    expect(result.identical).toBe(false);
    expect(result.maxDiff).toBeGreaterThan(0);
    expect(result.maxDiff).toBeLessThan(1e-6);
  });

  it('the agreement counter reports a non-zero `maxSelfDistance`', () => {
    const values = legacyValues();
    const shifted = Float32Array.from(values);
    shifted[7] = nextFloat32(shifted[7]);
    const measured = measureAgreement([
      { vector: legacyBytea(values), embedding: pgLiteral(shifted) },
    ]);
    expect(measured.maxSelfDistance).toBeGreaterThan(0);
    // The SAMPLE counter is TOLERANT (1e-6) — the EXACT gate is
    // `compareRepresentations` (the population check of V-5), which refuses
    // the row. The counter still publishes the measured distance.
    expect(measured.identical).toBe(1);
  });
});

describe('SA4E-467 M7 (c) — a LENGTH mismatch is NOT comparable', () => {
  it('the dimensions differ ⇒ `identical = false` + the concrete reason', () => {
    const values = legacyValues();
    const shorter = Float32Array.from(values.slice(0, DIMS - 1));
    const result = compareRepresentations({
      vector: legacyBytea(values),
      embedding: pgLiteral(shorter),
    });
    expect(result.identical).toBe(false);
    expect(result.maxDiff).toBeNull();
    expect(result.reason).toContain('dimension mismatch');
  });

  it('the agreement counter counts the row as NON-comparable', () => {
    const values = legacyValues();
    const shorter = Float32Array.from(values.slice(0, DIMS - 1));
    const measured = measureAgreement([
      { vector: legacyBytea(values), embedding: pgLiteral(shorter) },
    ]);
    expect(measured.nonComparable).toBe(1);
    expect(measured.identical).toBe(0);
  });
});

describe('SA4E-467 M7 (d) — an undecodable bytea is NOT comparable (fail-closed)', () => {
  it('a bytea of the wrong length ⇒ `identical = false` + the reason', () => {
    const values = legacyValues();
    const result = compareRepresentations({
      vector: Buffer.alloc(16),
      embedding: pgLiteral(values),
    });
    expect(result.identical).toBe(false);
    expect(result.maxDiff).toBeNull();
    expect(result.reason).toContain('not decodable');
  });

  it('a missing pgvector literal ⇒ `identical = false` (never a silent pass)', () => {
    const values = legacyValues();
    const result = compareRepresentations({
      vector: legacyBytea(values),
      embedding: null,
    });
    expect(result.identical).toBe(false);
    expect(result.maxDiff).toBeNull();
    expect(result.reason).toContain('missing');
  });

  it('a NON-FINITE pgvector component ⇒ NOT comparable (M9 fail-closed)', () => {
    const values = legacyValues();
    const literal = pgLiteral(values).replace('1.00000000', 'NaN');
    const result = compareRepresentations({ vector: legacyBytea(values), embedding: literal });
    expect(result.identical).toBe(false);
    expect(result.maxDiff).toBeNull();
    expect(result.reason).toContain('non-finite');
  });
});

describe('SA4E-467 M9 — the non-finite guards of the comparison helpers', () => {
  it('`parsePgVector` rejects a non-finite component (the diagnostics still see it)', () => {
    expect(parsePgVector('[1,NaN,3]')).toBeNull();
    expect(parsePgVectorComponents('[1,NaN,3]')).toEqual([1, Number.NaN, 3]);
  });

  it('`cosine` returns NaN for a length mismatch, a zero norm and a non-finite input', () => {
    expect(cosine([1, 2], [1, 2, 3])).toBeNaN();
    expect(cosine([0, 0], [1, 2])).toBeNaN();
    expect(cosine([1, Number.NaN], [1, 2])).toBeNaN();
    expect(cosine([1, 2], [1, 2])).toBeCloseTo(1, 10);
  });
});
