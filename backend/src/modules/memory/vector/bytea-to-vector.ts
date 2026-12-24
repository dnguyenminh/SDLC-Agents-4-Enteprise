/**
 * bytea ⇄ vector conversion — SA4E-467 (TDD §4.5).
 *
 * PostgreSQL exposes no SQL function that converts a `bytea` holding
 * IEEE-754 float32 into a `vector`, therefore the decode happens in the
 * application and the result is transported as a pgvector text literal that
 * PostgreSQL parses through the `vector` type's input function.
 */

import type { DecodedVector } from './models.js';

/** The embedding dimensionality of the active model (TDD §1.3). */
export const EMBEDDING_DIMENSIONS = 384;

/**
 * Copy the raw bytes into a fresh, 4-byte-aligned buffer and read them as
 * float32. The copy is REQUIRED: the pg/sqlite drivers may hand back a pooled
 * Buffer whose byteOffset is not 4-byte aligned, and the Float32Array
 * constructor throws on a misaligned offset.
 */
export function bytesToFloat32Array(
  raw: Buffer | Uint8Array,
  expectedDims: number = EMBEDDING_DIMENSIONS,
): Float32Array | null {
  // The SQLite driver returns a BLOB as a plain Uint8Array, pg returns a Buffer:
  // both are real byte containers (SA4E-467 G7 — the SQLite exact scan never decoded a row).
  if (!(raw instanceof Uint8Array)) return null;
  if (raw.byteLength !== expectedDims * 4) return null;
  const copy = Buffer.from(raw);
  if (copy.byteOffset % 4 === 0) {
    return new Float32Array(copy.buffer, copy.byteOffset, expectedDims);
  }
  return readFloat32Le(copy, expectedDims);
}

/** Byte-order-safe fallback for the (theoretical) misaligned pooled buffer. */
function readFloat32Le(raw: Buffer, dims: number): Float32Array {
  const values = new Float32Array(dims);
  for (let i = 0; i < dims; i++) values[i] = raw.readFloatLE(i * 4);
  return values;
}

/**
 * Decode a legacy `bytea` vector and measure the properties the provenance
 * verdict depends on: the L2 norm, the sign signature (the hash backend emits
 * only non-negative components) and finiteness.
 *
 * Returns null when the buffer is not decodable (wrong length / non-finite).
 */
export function decodeFloat32Vector(
  raw: Buffer | Uint8Array,
  expectedDims: number = EMBEDDING_DIMENSIONS,
): DecodedVector | null {
  const values = bytesToFloat32Array(raw, expectedDims);
  if (!values) return null;
  let sum = 0;
  let hasNegative = false;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) return null;
    if (v < 0) hasNegative = true;
    sum += v * v;
  }
  return {
    values,
    norm: Math.sqrt(sum),
    hasNegativeComponent: hasNegative,
    isFinite: true,
  };
}

/**
 * Format a float32 vector as a pgvector text literal.
 *
 * `toPrecision(9)` is the shortest precision that round-trips an IEEE-754
 * float32 exactly; the shorter 7-digit form can shift a component by 1 ULP.
 */
export function toPgVectorLiteral(values: Float32Array): string {
  return '[' + Array.from(values, (v) => v.toPrecision(9)).join(',') + ']';
}

/** Cosine similarity of two equal-length float32 vectors. */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) throw new Error('Vector dimension mismatch');
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
