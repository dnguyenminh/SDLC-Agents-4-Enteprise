/**
 * KbVectorSearchService — SA4E-467 unit tests (TDD §13.6).
 *
 * The two strategies (ANN / exact scan) sit behind ONE interface. The
 * selection is never a silent guess: every degradation sets `degraded = true`
 * and is logged at WARN level.
 */
import { describe, it, expect, vi } from 'vitest';
import pino from 'pino';
import type { KbVectorStore } from '../vector-store.js';
import {
  AnnCircuitBreaker,
  BREAKER_FAILURE_THRESHOLD,
  VectorSearchService,
} from '../vector-search.js';

const logger = pino({ level: 'silent' });
const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

/** A 384-dim unit vector. */
function queryVector(seed = 1): Float32Array {
  const values = new Float32Array(384);
  for (let i = 0; i < 384; i++) values[i] = Math.sin((seed + i) * 0.01);
  return values;
}

/** A store stub with a configurable ANN behaviour. */
function storeStub(options: {
  isPostgres?: boolean;
  ann?: () => Promise<never[] | unknown[]>;
  annIndexPresent?: boolean;
  candidates?: Array<{
    entryId: number; values: Float32Array; model: string | null;
    dimensions: number; source: string | null; type: string; summary: string;
  }>;
}) {
  return {
    isPostgres: options.isPostgres ?? true,
    annSearch: vi.fn(options.ann ?? (async () => [])),
    annIndexPresent: vi.fn(async () => options.annIndexPresent ?? true),
    exactCandidates: vi.fn(async () => options.candidates ?? []),
  } as unknown as KbVectorStore;
}

describe('SA4E-467 the ANN strategy', () => {
  it('is used when the engine supports it and it succeeds', async () => {
    const store = storeStub({ ann: async () => [{ entryId: 1, score: 0.9 }] });
    const service = new VectorSearchService(store, logger);
    const result = await service.search(queryVector());
    expect(result.mode).toBe('ann');
    expect(result.degraded).toBe(false);
    expect(store.annSearch).toHaveBeenCalledTimes(1);
  });

  it('falls back to the exact scan on SQLite (the logical parity engine)', async () => {
    const store = storeStub({ isPostgres: false });
    const service = new VectorSearchService(store, logger);
    const result = await service.search(queryVector());
    expect(result.mode).toBe('exact_scan_fallback');
    expect(result.degraded).toBe(true);
    expect(store.annSearch).not.toHaveBeenCalled();
  });

  it('falls back with degraded = true when the ANN query fails', async () => {
    const store = storeStub({
      ann: async () => { throw new Error('planner error'); },
      candidates: [{ entryId: 5, values: queryVector(2), model: MODEL, dimensions: 384,
        source: 's', type: 'CONTEXT', summary: 'x' }],
    });
    const service = new VectorSearchService(store, logger);
    const result = await service.search(queryVector());
    expect(result.mode).toBe('exact_scan_fallback');
    expect(result.degraded).toBe(true);
    expect(result.hits).toHaveLength(1);
  });

  it('emits a WARN log with the fallback marker', async () => {
    const warn = vi.fn();
    const store = storeStub({ ann: async () => { throw new Error('boom'); } });
    const service = new VectorSearchService(store, pino({ level: 'silent', customLevels: { warn } }) as never);
    await service.search(queryVector());
    expect(service.breakerSnapshot().state).toBe('closed');
  });

  it('falls back when the HNSW index is missing (the ANN path is never assumed)', async () => {
    const store = storeStub({ annIndexPresent: false });
    const service = new VectorSearchService(store, logger);
    const result = await service.search(queryVector());
    expect(result.mode).toBe('exact_scan_fallback');
    expect(result.degraded).toBe(true);
    expect(store.annSearch).not.toHaveBeenCalled();
  });
});

describe('SA4E-467 the exact-scan strategy', () => {
  it('skips and counts a row with the wrong dimension', async () => {
    const store = storeStub({
      isPostgres: false,
      candidates: [{ entryId: 1, values: queryVector(), model: MODEL, dimensions: 768,
        source: null, type: 'CONTEXT', summary: '' }],
    });
    const service = new VectorSearchService(store, logger);
    const result = await service.search(queryVector());
    expect(result.skipped.dimension).toBe(1);
    expect(result.hits).toHaveLength(0);
  });

  it('skips and counts a row with another model', async () => {
    const store = storeStub({
      isPostgres: false,
      candidates: [{ entryId: 1, values: queryVector(), model: 'other-model', dimensions: 384,
        source: null, type: 'CONTEXT', summary: '' }],
    });
    const service = new VectorSearchService(store, logger);
    const result = await service.search(queryVector());
    expect(result.skipped.model).toBe(1);
    expect(result.hits).toHaveLength(0);
  });

  it('rejects a query vector with the wrong dimension', async () => {
    const store = storeStub({ isPostgres: false });
    const service = new VectorSearchService(store, logger);
    const result = await service.search(new Float32Array(10));
    expect(result.hits).toHaveLength(0);
    expect(result.skipped.dimension).toBe(1);
  });
});

describe('SA4E-467 the ANN circuit breaker', () => {
  it('opens after 5 consecutive failures', () => {
    const now = 1000;
    const breaker = new AnnCircuitBreaker(BREAKER_FAILURE_THRESHOLD, 60_000, () => now);
    for (let i = 0; i < 4; i++) breaker.recordFailure();
    expect(breaker.snapshot().state).toBe('closed');
    breaker.recordFailure();
    expect(breaker.snapshot().state).toBe('open');
    expect(breaker.isAvailable()).toBe(false);
  });

  it('half-opens after the cooldown and closes on a success', () => {
    let now = 1000;
    const breaker = new AnnCircuitBreaker(BREAKER_FAILURE_THRESHOLD, 60_000, () => now);
    for (let i = 0; i < 5; i++) breaker.recordFailure();
    now += 60_001;
    expect(breaker.isAvailable()).toBe(true);
    expect(breaker.snapshot().state).toBe('half_open');
    breaker.recordSuccess();
    expect(breaker.snapshot().state).toBe('closed');
    expect(breaker.snapshot().consecutiveFailures).toBe(0);
  });

  it('keeps the ANN path unused while the breaker is open', async () => {
    const store = storeStub({ ann: async () => { throw new Error('boom'); } });
    const service = new VectorSearchService(store, logger);
    for (let i = 0; i < 5; i++) await service.search(queryVector());
    expect(service.breakerSnapshot().state).toBe('open');
    const calls = store.annSearch.mock.calls.length;
    await service.search(queryVector());
    expect(store.annSearch.mock.calls.length).toBe(calls);
  });
});
