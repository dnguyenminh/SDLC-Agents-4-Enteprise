/**
 * SA4E-461 Wave 2 — vector-decode helper tests (IC-42 support).
 *
 * The pgvector text literal (PostgreSQL driver shape) and the float32 BLOB
 * (SQLite shape) must decode to the SAME float32 bytes — the cosine
 * similarity then runs on one code path for both engines (AC2.9 parity).
 */
import { describe, it, expect } from 'vitest';
import {
  EXPECTED_VECTOR_BYTES, decodePgVectorLiteral, hasExpectedSize,
  queryToBuffer, toVectorBuffer,
} from '../../legs/vector-decode.js';
import { EMBEDDING_DIMENSIONS } from '../../../../vector/bytea-to-vector.js';

describe('SA4E-461 UT — vector-decode (IC-42)', () => {
  it('VD-01: decodes a pgvector text literal into 1536 float32 bytes', () => {
    const values = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i + 1) / 1000);
    const literal = `[${values.join(',')}]`;
    const buffer = decodePgVectorLiteral(literal);
    expect(buffer).not.toBeNull();
    expect(buffer!.byteLength).toBe(EXPECTED_VECTOR_BYTES);
    const view = new Float32Array(buffer!.buffer, buffer!.byteOffset, EMBEDDING_DIMENSIONS);
    expect(view[0]).toBeCloseTo(values[0], 6);
    expect(view[383]).toBeCloseTo(values[383], 6);
  });

  it('VD-02: rejects malformed literals (no truncation into a wrong vector)', () => {
    expect(decodePgVectorLiteral('')).toBeNull();
    expect(decodePgVectorLiteral('[1,2,3]')).toBeNull(); // wrong dimension count
    expect(decodePgVectorLiteral('1,2,3')).toBeNull(); // no brackets
    expect(decodePgVectorLiteral(`[${'NaN,'.repeat(EMBEDDING_DIMENSIONS)}1]`)).toBeNull();
  });

  it('VD-03: hasExpectedSize — only exact 384×4 BLOBs pass', () => {
    const good = Buffer.alloc(EXPECTED_VECTOR_BYTES);
    expect(hasExpectedSize(good)).toBe(true);
    expect(hasExpectedSize(Buffer.alloc(2))).toBe(false); // corrupt/truncated
    expect(hasExpectedSize('not a buffer')).toBe(false);
    expect(hasExpectedSize(null)).toBe(false);
  });

  it('VD-04: toVectorBuffer normalizes Buffer / Uint8Array / string', () => {
    const bytes = Buffer.alloc(EXPECTED_VECTOR_BYTES, 1);
    expect(toVectorBuffer(bytes)).toBe(bytes);
    const fromUint8 = toVectorBuffer(new Uint8Array(bytes));
    expect(fromUint8!.byteLength).toBe(EXPECTED_VECTOR_BYTES);
    expect(toVectorBuffer(12345)).toBeNull();
  });

  it('VD-05: queryToBuffer packs the query — dimension mismatch throws', () => {
    const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0.5);
    const buffer = queryToBuffer(vector);
    expect(buffer.byteLength).toBe(EXPECTED_VECTOR_BYTES);
    expect(new Float32Array(buffer.buffer, buffer.byteOffset, EMBEDDING_DIMENSIONS)[0]).toBeCloseTo(0.5, 6);
    expect(() => queryToBuffer([0.1, 0.2])).toThrow(/EMBEDDING_DIMENSION_MISMATCH/);
  });
});
