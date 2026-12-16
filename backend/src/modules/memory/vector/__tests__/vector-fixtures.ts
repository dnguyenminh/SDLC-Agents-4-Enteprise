/**
 * The vector fixtures of the SA4E-467 migration integration suite.
 *
 * The two MEASURED population profiles of §4.6.1 are reproduced here:
 * a mixed-sign, L2-normalised float32 buffer (the ONNX space) and an
 * all-non-negative buffer (the `sin-hash-fallback` signature).
 */

import { EMBEDDING_DIMENSIONS } from '../bytea-to-vector.js';

/** A mixed-sign, L2-normalised float32 buffer (the ONNX signature). */
export function onnxBytes(seed: number): Buffer {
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
  const buf = Buffer.alloc(EMBEDDING_DIMENSIONS * 4);
  new Float32Array(buf.buffer, buf.byteOffset, EMBEDDING_DIMENSIONS).set(scaled);
  return buf;
}

/** An all-non-negative buffer (the hash signature). */
export function hashBytes(seed: number): Buffer {
  const values = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
    values[i] = Math.abs(Math.sin((seed + 1) * (i + 1) * 0.031));
  }
  const norm = Math.sqrt(values.reduce((s, v) => s + v * v, 0));
  const buf = Buffer.alloc(EMBEDDING_DIMENSIONS * 4);
  new Float32Array(buf.buffer, buf.byteOffset, EMBEDDING_DIMENSIONS)
    .set(values.map((v) => v / norm));
  return buf;
}

/** The pgvector text literal of a float32 buffer. */
export function literalOf(bytes: Buffer): string {
  const values = Array.from(
    new Float32Array(bytes.buffer, bytes.byteOffset, EMBEDDING_DIMENSIONS));
  return `[${values.map((v) => v.toPrecision(9)).join(',')}]`;
}
