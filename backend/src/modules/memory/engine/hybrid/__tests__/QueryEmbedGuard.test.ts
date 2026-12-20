/**
 * SA4E-461 Wave 2 — QueryEmbedGuard unit tests (IC-41, AC2.2, TC-18).
 *
 * The guard is fail-closed: a model or dimension mismatch refuses WITH a
 * structured log — it NEVER returns a wrong similarity score, and there is
 * no silent re-embed with a different model.
 */
import { describe, it, expect, vi } from 'vitest';
import {
  guardQueryEmbedding, QUERY_EMBED_ERROR_CODES, type GuardLogger,
} from '../QueryEmbedGuard.js';
import { DEFAULT_ACTIVE_MODEL, HASH_BACKEND_MODEL } from '../../../vector/provenance.js';
import { EMBEDDING_DIMENSIONS } from '../../../vector/bytea-to-vector.js';

const SCOPE = { userId: 'tester', projectId: 'proj-guard' };

/** A spy logger capturing the guard's structured rejects. */
function spyLogger(): GuardLogger & { calls: Array<[Record<string, unknown>, string]> } {
  const calls: Array<[Record<string, unknown>, string]> = [];
  return {
    calls,
    error: (fields, msg) => { calls.push([fields, msg]); },
  };
}

describe('SA4E-461 UT — QueryEmbedGuard (IC-41/AC2.2)', () => {
  it('UT-QEG-01: accepts the index model at 384 dims', () => {
    const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0.1);
    const result = guardQueryEmbedding({ vector, modelId: DEFAULT_ACTIVE_MODEL }, SCOPE);
    expect(result.ok).toBe(true);
  });

  it('UT-QEG-02: rejects a foreign model with EMBEDDING_MODEL_MISMATCH', () => {
    const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0.1);
    const result = guardQueryEmbedding({ vector, modelId: 'some/other-model' }, SCOPE);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe(QUERY_EMBED_ERROR_CODES.MODEL_MISMATCH);
  });

  it('UT-QEG-03: rejects the hash fallback (different vector space — TC-18)', () => {
    const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0.1);
    const result = guardQueryEmbedding({ vector, modelId: HASH_BACKEND_MODEL }, SCOPE);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe(QUERY_EMBED_ERROR_CODES.MODEL_MISMATCH);
  });

  it('UT-QEG-04: rejects a wrong dimension with EMBEDDING_DIMENSION_MISMATCH', () => {
    const vector = new Array<number>(EMBEDDING_DIMENSIONS - 1).fill(0.1);
    const result = guardQueryEmbedding({ vector, modelId: DEFAULT_ACTIVE_MODEL }, SCOPE);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe(QUERY_EMBED_ERROR_CODES.DIMENSION_MISMATCH);
  });

  it('UT-QEG-05: model check runs BEFORE dimension check (fail-closed order)', () => {
    // Both wrong => the model mismatch wins (the dimension is meaningless
    // for a foreign vector space).
    const result = guardQueryEmbedding(
      { vector: [0.1, 0.2], modelId: HASH_BACKEND_MODEL }, SCOPE,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe(QUERY_EMBED_ERROR_CODES.MODEL_MISMATCH);
  });

  it('UT-QEG-06: every reject logs QUERY_EMBED_GUARD_REJECT with B-22 fields', () => {
    const logger = spyLogger();
    guardQueryEmbedding(
      { vector: new Array<number>(10).fill(0), modelId: 'x' },
      { userId: 'actor-1', projectId: 'proj-9' }, 'HYBRID_SEARCH', logger,
    );
    expect(logger.calls.length).toBe(1);
    const [fields, msg] = logger.calls[0];
    expect(msg).toBe('QUERY_EMBED_GUARD_REJECT');
    expect(fields.operation).toBe('HYBRID_SEARCH');
    expect(fields.project_id).toBe('proj-9');
    expect(fields.actor).toBe('actor-1');
    expect(typeof fields.timestamp).toBe('string');
    expect(typeof fields.reason).toBe('string');
  });

  it('UT-QEG-07: an accepted embedding logs NOTHING (no noise on the happy path)', () => {
    const logger = spyLogger();
    const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0.1);
    guardQueryEmbedding({ vector, modelId: DEFAULT_ACTIVE_MODEL }, SCOPE, 'HYBRID_SEARCH', logger);
    expect(logger.calls.length).toBe(0);
  });
});
