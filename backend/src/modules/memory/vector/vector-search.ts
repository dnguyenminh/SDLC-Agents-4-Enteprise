/**
 * KbVectorSearchService — the ANN read path with an exact-scan fallback —
 * SA4E-467 (TDD §4.9, §5.2, §9.2).
 *
 * TWO strategies behind ONE interface (TDD §5.3): the pgvector HNSW index
 * (`ann`) and the O(N) in-RAM cosine scan (`exact_scan_fallback`). The ANN
 * path is used only when the engine is PostgreSQL, the HNSW index is present
 * and the breaker is closed — the selection is NEVER a silent guess.
 *
 * Every fallback and every skipped row is logged at WARN level, and the
 * process counters of §6.2 (`degraded_total`, `skipped.*`) are updated.
 */

import type { Logger } from 'pino';
import { EMBEDDING_DIMENSIONS, toPgVectorLiteral } from './bytea-to-vector.js';
import { DEFAULT_ACTIVE_MODEL } from './provenance.js';
import type { VectorSearchHit, VectorSearchOptions, VectorSearchResult } from './models.js';
import { KbVectorStore } from './vector-store.js';
import { withTimeout } from './vector-timeout.js';
import {
  exactScan, logRowSkips, logSkipped, validateAnnRows, type SkipCounters,
} from './vector-exact-scan.js';
import {
  AnnCircuitBreaker, BREAKER_FAILURE_THRESHOLD, BREAKER_OPEN_MS, vectorRuntimeMetrics,
  type BreakerSnapshot, type VectorRuntimeMetrics,
} from './ann-circuit-breaker.js';

/** The default `hnsw.ef_search` (TDD §8.3 / §9.2). */
export const DEFAULT_EF_SEARCH = 100;

/** The default number of hits (TDD §5.2). */
export const DEFAULT_SEARCH_LIMIT = 10;

/** The ANN query timeout — 2 000 ms (TDD §7.4). */
export const ANN_TIMEOUT_MS = 2000;

/** The exact-scan timeout — 10 000 ms (TDD §7.4). */
export const EXACT_SCAN_TIMEOUT_MS = 10000;

/** The search service contract (TDD §5.2). */
export interface KbVectorSearchService {
  search(queryVector: Float32Array, options?: VectorSearchOptions): Promise<VectorSearchResult>;
}

/**
 * The concrete search service — the dependencies are injected (TDD §5.4):
 * the store adapter, the logger, the breaker and the process metrics.
 */
export class VectorSearchService implements KbVectorSearchService {
  private readonly breaker: AnnCircuitBreaker;
  private readonly metrics: VectorRuntimeMetrics;

  constructor(
    private readonly store: KbVectorStore,
    private readonly logger: Logger,
    breaker?: AnnCircuitBreaker,
    metrics: VectorRuntimeMetrics = vectorRuntimeMetrics,
  ) {
    this.breaker = breaker ?? new AnnCircuitBreaker();
    this.metrics = metrics;
    this.metrics.attachBreaker(this.breaker);
  }

  /** The breaker snapshot — the health endpoint reads it (TDD §6.2). */
  breakerSnapshot(): BreakerSnapshot {
    return this.breaker.snapshot();
  }

  /**
   * Search the KB.
   *
   * The ANN path is attempted first when it is available; every failure or
   * unavailability degrades to the exact scan and sets `degraded = true`.
   */
  async search(
    queryVector: Float32Array,
    options: VectorSearchOptions = {},
  ): Promise<VectorSearchResult> {
    const limit = options.limit ?? DEFAULT_SEARCH_LIMIT;
    const efSearch = options.efSearch ?? DEFAULT_EF_SEARCH;
    const model = options.model ?? DEFAULT_ACTIVE_MODEL;
    const skipped: SkipCounters = { dimension: 0, model: 0 };

    if (queryVector.length !== EMBEDDING_DIMENSIONS) {
      skipped.dimension = 1;
      this.logger.warn(
        { queryDims: queryVector.length, expected: EMBEDDING_DIMENSIONS, component: 'KbVectorSearch' },
        'Query vector dimension mismatch — the query is skipped',
      );
      return { hits: [], mode: 'exact_scan_fallback', degraded: false, skipped };
    }

    if (this.store.isPostgres && this.breaker.isAvailable() && (await this.annUsable())) {
      const hits = await this.tryAnn(queryVector, { limit, efSearch, model }, skipped);
      if (hits) {
        await this.countExcluded(model, skipped);
        return { hits, mode: 'ann', degraded: false, skipped };
      }
    } else if (this.store.isPostgres) {
      this.logger.warn(
        { fallback: 'exact_scan', breaker: this.breaker.snapshot(), component: 'KbVectorSearch' },
        'The ANN path is unavailable — falling back to the exact-scan strategy',
      );
    }

    const hits = await this.exactScan(queryVector, model, limit, skipped);
    this.metrics.recordDegraded();
    return { hits, mode: 'exact_scan_fallback', degraded: true, skipped };
  }

  /**
   * true when the HNSW index is present.
   *
   * The probe is NOT cached: a cached answer hid the index state for up to
   * 5 seconds ⇒ a search could still use the ANN path (or the exact scan)
   * after the index was dropped or created. The probe is one cheap catalog
   * query and it keeps the read path honest.
   */
  private async annUsable(): Promise<boolean> {
    return this.store.annIndexPresent();
  }

  /** Count the rows the ANN filter excluded (AC-A.7 — the skips are visible). */
  private async countExcluded(model: string, skipped: SkipCounters): Promise<void> {
    try {
      const counts = await this.store.countMismatches(model);
      skipped.dimension += counts.dimension;
      skipped.model += counts.model;
      this.metrics.recordRowSkips(counts.dimension, counts.model);
      logSkipped(this.logger, skipped);
    } catch (err) {
      this.logger.warn({ err, component: 'KbVectorSearch' },
        'The skip counter query failed — the counters stay at zero');
    }
  }

  /** The ANN attempt — null when it failed (the caller degrades). */
  private async tryAnn(
    queryVector: Float32Array,
    options: { limit: number; efSearch: number; model: string },
    skipped: SkipCounters,
  ): Promise<VectorSearchHit[] | null> {
    try {
      const rows = await withTimeout(
        this.store.annSearch(toPgVectorLiteral(queryVector), options),
        ANN_TIMEOUT_MS,
        'ann',
      );
      this.breaker.recordSuccess();
      const { hits, skips } = validateAnnRows(rows, options.model, skipped);
      logRowSkips(this.logger, this.metrics, skips);
      return hits;
    } catch (err) {
      this.breaker.recordFailure();
      this.logger.warn(
        { err, fallback: 'exact_scan', component: 'KbVectorSearch' },
        'ANN query failed — falling back to the exact-scan strategy',
      );
      return null;
    }
  }

  /** The exact-scan strategy — the O(N) in-RAM cosine scan. */
  private async exactScan(
    queryVector: Float32Array,
    model: string,
    limit: number,
    skipped: SkipCounters,
  ): Promise<VectorSearchHit[]> {
    const candidates = await withTimeout(
      this.store.exactCandidates(),
      EXACT_SCAN_TIMEOUT_MS,
      'exact_scan',
    );
    const before = { ...skipped };
    const hits = exactScan(candidates, queryVector, model, limit, skipped);
    this.metrics.recordRowSkips(skipped.dimension - before.dimension, skipped.model - before.model);
    logSkipped(this.logger, skipped);
    return hits;
  }
}

export {
  AnnCircuitBreaker,
  BREAKER_FAILURE_THRESHOLD,
  BREAKER_OPEN_MS,
  type BreakerSnapshot,
};
