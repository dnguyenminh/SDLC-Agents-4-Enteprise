/**
 * SA4E-468 — the content hash (the dedupe key component, TDD §7.1.2).
 *
 * Traces: TDD §7.1.2 (`(entry_id, task_type, content_hash)`),
 * TDD §7.1.3 (the backfill hash is the sha256 of the CANONICAL payload),
 * the SM safety rule (an unparsable payload ⇒ the empty hash ⇒ excluded from
 * the partial unique index).
 */
import { describe, it, expect } from 'vitest';
import {
  computeContentHash,
  computeContentHashFromStored,
  stableStringify,
} from '../content-hash.js';

describe('stableStringify — the canonical serialization', () => {
  it('sorts the object keys recursively', () => {
    expect(stableStringify({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(stableStringify({ z: { y: 1, x: 2 } })).toBe('{"z":{"x":2,"y":1}}');
  });

  it('keeps the array order (the order is semantically meaningful)', () => {
    expect(stableStringify([3, 1, 2])).toBe('[3,1,2]');
  });

  it('drops the undefined values', () => {
    expect(stableStringify({ a: undefined, b: 1 })).toBe('{"b":1}');
  });

  it('serializes the primitives', () => {
    expect(stableStringify(null)).toBe('null');
    expect(stableStringify(42)).toBe('42');
    expect(stableStringify('x')).toBe('"x"');
  });
});

describe('computeContentHash — the sha256 of the canonical payload', () => {
  it('is a 64-char lowercase hex digest', () => {
    expect(computeContentHash({ a: 1 })).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is stable across the key order', () => {
    expect(computeContentHash({ a: 1, b: 2 })).toBe(computeContentHash({ b: 2, a: 1 }));
  });

  it('changes when the payload changes', () => {
    expect(computeContentHash({ a: 1 })).not.toBe(computeContentHash({ a: 2 }));
  });

  it('is deterministic — the same payload always yields the same hash', () => {
    expect(computeContentHash({ a: 1, b: [1, 2] })).toBe(computeContentHash({ a: 1, b: [1, 2] }));
  });
});

describe('computeContentHashFromStored — the hash of a STORED payload', () => {
  it('matches the hash of the parsed object', () => {
    const stored = JSON.stringify({ b: 2, a: 1 });
    expect(computeContentHashFromStored(stored)).toBe(computeContentHash({ a: 1, b: 2 }));
  });

  it('returns the EMPTY hash for an unparsable payload (the safety rule)', () => {
    expect(computeContentHashFromStored('{not json')).toBe('');
    expect(computeContentHashFromStored('')).toBe('');
    expect(computeContentHashFromStored(null)).toBe('');
    expect(computeContentHashFromStored(undefined)).toBe('');
  });
});
