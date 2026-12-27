/**
 * KbVectorSearchService — SA4E-467 unit tests (TDD §13.6).
 * The two strategies (ANN / exact scan) sit behind ONE interface: the
 * selection is never a silent guess and every degradation is logged.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import pino from 'pino';
import type { Logger } from 'pino';
import type { ExactCandidate, KbVectorStore } from '../vector-store.js';
import type { AnnSearchHit } from '../vector-store-mapper.js';
import { AnnCircuitBreaker, BREAKER_FAILURE_THRESHOLD, VectorSearchService } from '../vector-search.js';
import { vectorRuntimeMetrics } from '../ann-circuit-breaker.js';

const logger = pino({ level: 'silent' });
const MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

beforeEach(() => vectorRuntimeMetrics.reset());

/** A logger stub that captures the WARN payloads. */
function warnSpy(): { logger: Logger; warns: Array<Record<string, any>> } {
  const warns: Array<Record<string, any>> = [];
  const logger = { warn: (p: Record<string, any>) => warns.push(p) } as unknown as Logger;
  return { logger, warns };
}

/** A 384-dim unit vector. */
function queryVector(seed = 1): Float32Array {
  const values = new Float32Array(384);
  for (let i = 0; i < 384; i++) values[i] = Math.sin((seed + i) * 0.01);
  return values;
}

const annRow = (o: Partial<AnnSearchHit> = {}): AnnSearchHit => ({
  entryId: 1, score: 0.9, source: 's', type: 'CONTEXT', summary: '',
  retrievalMode: 'ann', model: MODEL, dimensions: 384, ...o,
});

/** A store stub with a configurable ANN behaviour. */
function storeStub(options: {
  isPostgres?: boolean;
  ann?: () => Promise<never[] | unknown[]>;
  annIndexPresent?: boolean;
  candidates?: ExactCandidate[];
}) {
  return {
    isPostgres: options.isPostgres ?? true,
    annSearch: vi.fn(options.ann ?? (async () => [])),
    annIndexPresent: vi.fn(async () => options.annIndexPresent ?? true),
    countMismatches: vi.fn(async () => ({ dimension: 0, model: 0 })),
    exactCandidates: vi.fn(async () => options.candidates ?? []),
  } as unknown as KbVectorStore;
}

describe('SA4E-467 the ANN strategy', () => {
  it('is used when the engine supports it and it succeeds', async () => {
    const store = storeStub({ ann: async () => [annRow({ entryId: 1 })] });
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
    expect(vectorRuntimeMetrics.snapshot().degradedTotal).toBe(1);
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
    const { logger: spy, warns } = warnSpy();
    const store = storeStub({ ann: async () => { throw new Error('boom'); } });
    const service = new VectorSearchService(store, spy);
    await service.search(queryVector());
    expect(warns.some((w) => w.fallback === 'exact_scan')).toBe(true);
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

describe('SA4E-467 the per-row validation of the ANN result set (M8)', () => {
  it('skips, counts and logs EVERY row that fails the validation', async () => {
    const { logger: spy, warns } = warnSpy();
    const store = storeStub({ ann: async () => [
      annRow({ entryId: 1, dimensions: 768 }),
      annRow({ entryId: 2, model: 'other-model' }),
      annRow({ entryId: 3 }),
    ]});
    const service = new VectorSearchService(store, spy);
    const result = await service.search(queryVector());
    expect(result.mode).toBe('ann');
    expect(result.hits.map((h) => h.entryId)).toEqual([3]);
    expect(result.skipped.dimension).toBe(1);
    expect(result.skipped.model).toBe(1);
    expect(vectorRuntimeMetrics.snapshot().skipped.dimension_mismatch).toBe(1);
    expect(vectorRuntimeMetrics.snapshot().skipped.model_mismatch).toBe(1);
    const rowWarns = warns.filter((w) => w.entry_id !== undefined);
    expect(rowWarns).toHaveLength(2);
    expect(rowWarns[0].entry_id).toBe(1);
    expect(rowWarns[0].reason).toBe('dimension_mismatch');
    expect(rowWarns[1].entry_id).toBe(2);
    expect(rowWarns[1].reason).toBe('model_mismatch');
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
    expect(vectorRuntimeMetrics.snapshot().skipped.dimension_mismatch).toBe(1);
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
    expect(vectorRuntimeMetrics.snapshot().skipped.model_mismatch).toBe(1);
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
