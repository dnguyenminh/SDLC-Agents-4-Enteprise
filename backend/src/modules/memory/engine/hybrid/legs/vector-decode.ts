/**
 * Vector decoding helpers for the hybrid vector leg (IC-42).
 *
 * The two engines store the chunk embedding differently (Wave 1, 010 DDL):
 *  - SQLite  — a BLOB of IEEE-754 float32 (little-endian), 384 × 4 bytes;
 *  - PostgreSQL — a pgvector `vector(384)` the driver returns as a text
 *    literal `'[v1,v2,...,v384]'` (the write path uses `?::vector`,
 *    ChunkVectorWriter.ts).
 *
 * Both are decoded into a float32-aligned Buffer so the shipped
 * `cosineSimilarity(a: Buffer, b: Buffer)` (retrieval-types.ts:101) computes
 * the similarity — the leg never truncates or re-scales a vector.
 */
import { EMBEDDING_DIMENSIONS } from '../../../vector/bytea-to-vector.js';

/** The expected byte length of one float32-packed 384-dim vector. */
export const EXPECTED_VECTOR_BYTES = EMBEDDING_DIMENSIONS * 4;

/** Is a stored vector exactly the expected float32-packed size? */
export function hasExpectedSize(raw: unknown): raw is Buffer {
  return Buffer.isBuffer(raw) && raw.byteLength === EXPECTED_VECTOR_BYTES;
}

/**
 * Decode a pgvector text literal into a float32 Buffer — `null` when the
 * literal is malformed or not 384-dim (the caller skips the row WITH a log).
 */
export function decodePgVectorLiteral(literal: string): Buffer | null {
  const trimmed = literal.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) return null;
  const body = trimmed.slice(1, -1);
  if (body === '') return null;
  const parts = body.split(',');
  if (parts.length !== EMBEDDING_DIMENSIONS) return null;
  const values = new Float32Array(EMBEDDING_DIMENSIONS);
  for (let i = 0; i < parts.length; i++) {
    const value = Number(parts[i]);
    if (!Number.isFinite(value)) return null;
    values[i] = value;
  }
  return Buffer.from(values.buffer, values.byteOffset, values.byteLength);
}

/** Normalize a driver-returned embedding into a Buffer (or null). */
export function toVectorBuffer(embedding: unknown): Buffer | null {
  if (Buffer.isBuffer(embedding)) return embedding;
  if (embedding instanceof Uint8Array) return Buffer.from(embedding);
  if (typeof embedding === 'string') return decodePgVectorLiteral(embedding);
  return null;
}

/** Pack a query `number[]` (EmbeddingService output) into a float32 Buffer. */
export function queryToBuffer(vector: readonly number[]): Buffer {
  if (vector.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(`EMBEDDING_DIMENSION_MISMATCH: query has ${vector.length} dims`);
  }
  const values = new Float32Array(vector.length);
  for (let i = 0; i < vector.length; i++) values[i] = vector[i];
  return Buffer.from(values.buffer, values.byteOffset, values.byteLength);
}
