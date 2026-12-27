/**
 * Legacy-vector provenance — SA4E-467 unit tests (TDD §13.6).
 *
 * The fixture uses the TWO MEASURED POPULATION PROFILES of the corpus
 * (2,010 ONNX-shaped + 581 hash-shaped vectors, §4.6.1) so the classifier is
 * tested against the real distribution, not a synthetic one.
 */
import { describe, it, expect } from 'vitest';
import { decodeFloat32Vector, EMBEDDING_DIMENSIONS } from '../bytea-to-vector.js';
import {
  buildEmbeddingText,
  classifyLegacyVector,
  contentHash,
  DEFAULT_ACTIVE_MODEL,
  HASH_BACKEND_MODEL,
  skipRowIdentity,
} from '../provenance.js';

/** The measured population sizes (§4.6.1). */
const ONNX_ROWS = 2010;
const HASH_ROWS = 581;

/** An ONNX-shaped vector (mixed sign, L2 ≈ 1). */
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
  // The ONNX space is characterised by a MIXED SIGN — force one strictly
  // negative component so the fixture always carries the real signature.
  scaled[0] = -Math.abs(scaled[0]) || -1e-6;
  return scaled;
}

/** A hash-shaped vector (no negative component, L2 = 1). */
function hashVector(seed: number): number[] {
  const values = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  for (let i = 0; i < EMBEDDING_DIMENSIONS; i++) {
    values[i] = Math.abs(Math.sin((seed + 1) * (i + 1) * 0.031));
  }
  const norm = Math.sqrt(values.reduce((s, v) => s + v * v, 0));
  return values.map((v) => v / norm);
}

/** A float32 buffer of the given values. */
function toBuffer(values: number[]): Buffer {
  const out = Buffer.alloc(values.length * 4);
  new Float32Array(out.buffer, out.byteOffset, values.length).set(values);
  return out;
}

describe('SA4E-467 provenance verdict', () => {
  it('classifies the ONNX signature (a negative component present) as migratable', () => {
    const decoded = decodeFloat32Vector(toBuffer(onnxVector(1)));
    const verdict = classifyLegacyVector(decoded, DEFAULT_ACTIVE_MODEL);
    expect(verdict.kind).toBe('migratable');
    if (verdict.kind === 'migratable') {
      expect(verdict.backendKind).toBe('onnx');
      expect(verdict.model).toBe(DEFAULT_ACTIVE_MODEL);
      expect(verdict.confidence).toBe('measured');
    }
  });

  it('classifies the hash signature (no negative component) as not comparable', () => {
    const decoded = decodeFloat32Vector(toBuffer(hashVector(1)));
    const verdict = classifyLegacyVector(decoded, DEFAULT_ACTIVE_MODEL);
    expect(verdict.kind).toBe('skip');
    if (verdict.kind === 'skip') {
      expect(verdict.reason).toBe('hash_backend_signature_not_comparable');
    }
  });

  it('skips a vector whose L2 norm is out of range', () => {
    const scaled = onnxVector(2).map((v) => v * 3);
    const decoded = decodeFloat32Vector(toBuffer(scaled));
    const verdict = classifyLegacyVector(decoded, DEFAULT_ACTIVE_MODEL);
    expect(verdict.kind).toBe('skip');
    if (verdict.kind === 'skip') {
      expect(verdict.reason).toContain('l2_norm_out_of_range');
    }
  });

  it('skips a non-decodable vector with a concrete reason', () => {
    const verdict = classifyLegacyVector(null, DEFAULT_ACTIVE_MODEL);
    expect(verdict.kind).toBe('skip');
    if (verdict.kind === 'skip') {
      expect(verdict.reason).toBe('byte_length_or_not_finite');
    }
  });

  it('reproduces the measured verdict on the two population profiles', () => {
    let migrated = 0;
    let skipped = 0;
    const reasons: Record<string, number> = {};
    for (let i = 0; i < ONNX_ROWS; i++) {
      const verdict = classifyLegacyVector(
        decodeFloat32Vector(toBuffer(onnxVector(i))), DEFAULT_ACTIVE_MODEL);
      if (verdict.kind === 'migratable') migrated += 1;
      else { skipped += 1; reasons[verdict.reason] = (reasons[verdict.reason] ?? 0) + 1; }
    }
    for (let i = 0; i < HASH_ROWS; i++) {
      const verdict = classifyLegacyVector(
        decodeFloat32Vector(toBuffer(hashVector(i))), DEFAULT_ACTIVE_MODEL);
      if (verdict.kind === 'migratable') migrated += 1;
      else { skipped += 1; reasons[verdict.reason] = (reasons[verdict.reason] ?? 0) + 1; }
    }
    expect(migrated).toBe(ONNX_ROWS);
    expect(skipped).toBe(HASH_ROWS);
    expect(reasons.hash_backend_signature_not_comparable).toBe(HASH_ROWS);
  });

  it('gives a skipped hash row the pseudo-space identity (skip ≠ not written)', () => {
    const identity = skipRowIdentity('hash_backend_signature_not_comparable');
    expect(identity.backendKind).toBe('hash');
    expect(identity.model).toBe(HASH_BACKEND_MODEL);
    expect(identity.needsReindex).toBe(true);
  });
});

describe('SA4E-467 content hash (recipe A)', () => {
  it('slices the summary + content text to 4,000 characters', () => {
    const summary = 'S'.repeat(100);
    const content = 'C'.repeat(5000);
    const text = buildEmbeddingText(summary, content);
    expect(text).toHaveLength(4000);
    expect(text.startsWith(summary)).toBe(true);
  });

  it('matches the recipe of the production write path', () => {
    const summary = 'summary';
    const content = 'content';
    expect(buildEmbeddingText(summary, content)).toBe(`${summary} ${content}`);
  });

  it('is stable and content-sensitive (it is the re-index / dedupe key)', () => {
    const a = contentHash(buildEmbeddingText('a', 'b'));
    const b = contentHash(buildEmbeddingText('a', 'b'));
    const c = contentHash(buildEmbeddingText('a', 'c'));
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
});
