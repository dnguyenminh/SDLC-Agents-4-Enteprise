/**
 * bytea ⇄ vector conversion — SA4E-467 unit tests (TDD §13.6).
 *
 * The bytea holds IEEE-754 float32 in little-endian order; the pgvector text
 * literal is the transport format. Both directions must be lossless enough to
 * keep the bytea and the pgvector column in agreement (V-5).
 */
import { describe, it, expect } from 'vitest';
import {
  bytesToFloat32Array,
  cosineSimilarity,
  decodeFloat32Vector,
  EMBEDDING_DIMENSIONS,
  toPgVectorLiteral,
} from '../bytea-to-vector.js';

/** Build a 384-dim float32 buffer from the given values. */
function makeBuffer(values: number[]): Buffer {
  const out = Buffer.alloc(EMBEDDING_DIMENSIONS * 4);
  const view = new Float32Array(out.buffer, out.byteOffset, EMBEDDING_DIMENSIONS);
  view.set(values);
  return out;
}

/** A deterministic ONNX-shaped vector (mixed sign, L2 ≈ 1). */
function onnxVector(seed: number): number[] {
  const values = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  let norm = 0;
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
    const raw = Math.sin((seed + 1) * (i + 1) * 0.017) * 1000;
    values[i] = raw;
    norm += raw * raw;
  }
  norm = Math.sqrt(norm);
  const scaled = values.map((v) => v / norm);
  scaled[0] = -Math.abs(scaled[0]) || -1e-6;
  return scaled;
}

/** A deterministic hash-shaped vector (no negative component, L2 = 1). */
function hashVector(seed: number): number[] {
  const values = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
    values[i] = Math.abs(Math.sin((seed + 1) * (i + 1) * 0.031));
  }
  const norm = Math.sqrt(values.reduce((s, v) => s + v * v, 0));
  return values.map((v) => v / norm);
}

describe('SA4E-467 bytea → vector', () => {
  it('decodes a 1,536-byte buffer into 384 float32 values', () => {
    const values = onnxVector(1);
    const decoded = decodeFloat32Vector(makeBuffer(values));
    expect(decoded).not.toBeNull();
    expect(decoded!.values).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(decoded!.values[0]).toBeCloseTo(values[0], 6);
    expect(decoded!.hasNegativeComponent).toBe(true);
    expect(decoded!.norm).toBeCloseTo(1, 3);
  });

  it('does not throw on a misaligned byteOffset (the pooled-buffer copy)', () => {
    const source = makeBuffer(onnxVector(2));
    // Force a byteOffset that is NOT 4-byte aligned.
    const padded = Buffer.concat([Buffer.from([1, 2, 3]), source]);
    const misaligned = padded.subarray(3);
    expect(misaligned.byteOffset % 4).not.toBe(0);
    const decoded = decodeFloat32Vector(misaligned);
    expect(decoded).not.toBeNull();
    expect(decoded!.values).toHaveLength(EMBEDDING_DIMENSIONS);
  });

  it('returns null for a buffer whose length is not 384 × 4', () => {
    expect(decodeFloat32Vector(Buffer.alloc(100))).toBeNull();
    expect(bytesToFloat32Array(Buffer.alloc(1536 + 4))).toBeNull();
  });

  it('returns null for a NaN / Infinity buffer', () => {
    const buf = makeBuffer(onnxVector(3));
    const view = new Float32Array(buf.buffer, buf.byteOffset, EMBEDDING_DIMENSIONS);
    view[10] = Number.NaN;
    expect(decodeFloat32Vector(buf)).toBeNull();
    const buf2 = makeBuffer(onnxVector(4));
    const view2 = new Float32Array(buf2.buffer, buf2.byteOffset, EMBEDDING_DIMENSIONS);
    view2[11] = Number.POSITIVE_INFINITY;
    expect(decodeFloat32Vector(buf2)).toBeNull();
  });

  it('round-trips the pgvector literal with a max absolute error <= 1e-6', () => {
    const values = onnxVector(5);
    const literal = toPgVectorLiteral(new Float32Array(values));
    expect(literal.startsWith('[')).toBe(true);
    expect(literal.endsWith(']')).toBe(true);
    const parsed = JSON.parse(literal) as number[];
    expect(parsed).toHaveLength(EMBEDDING_DIMENSIONS);
    let maxError = 0;
    for (let i = 0; i < parsed.length; i++) {
      maxError = Math.max(maxError, Math.abs(parsed[i] - values[i]));
    }
    expect(maxError).toBeLessThanOrEqual(1e-6);
  });

  it('computes the cosine similarity of two equal-length vectors', () => {
    const a = new Float32Array(onnxVector(6));
    const b = new Float32Array(onnxVector(6));
    expect(cosineSimilarity(a, b)).toBeCloseTo(1, 5);
    const c = new Float32Array(hashVector(7));
    expect(cosineSimilarity(a, c)).toBeLessThan(1);
  });

  it('throws on a dimension mismatch instead of returning a wrong score', () => {
    expect(() => cosineSimilarity(new Float32Array(3), new Float32Array(4))).toThrow();
  });
});
