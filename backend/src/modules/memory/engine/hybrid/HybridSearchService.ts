/**
 * HybridSearchService — the Wave 2 hybrid retrieval orchestrator (TDD §5.3,
 * FSD §6.3.1). Flow: PROJECT_CONTEXT_REQUIRED gate → query embed (guarded,
 * IC-41) → 3 legs in parallel (each leg binds its project predicate
 * fail-closed) → degrade handling (IC-55) → RRF fusion + composite score
 * (IC-45) → optional filters (IC-46) → filter-before-paging (IC-47) →
 * context packaging (IC-48, when a budget is requested).
 *
 * The service is PURE with respect to the audit sink — the dispatcher keeps
 * the governed SEARCH audit (B-22) exactly as the legacy path does.
 */
import pino from 'pino';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import type { MemoryEngine } from '../core.js';
import { VectorLeg } from './legs/VectorLeg.js';
import { Bm25Leg } from './legs/Bm25Leg.js';
import { GraphLeg } from './legs/GraphLeg.js';
import { guardQueryEmbedding } from './QueryEmbedGuard.js';
import { resolveLegResults, type ResolvedLegs } from './DegradeHandler.js';
import { RrfFusionStage } from './RrfFusionStage.js';
import { HybridFilterPipeline, type HybridFilterParams } from './HybridFilterPipeline.js';
import { ContextPackager } from './ContextPackager.js';
import {
  HYBRID_DEFAULT_LIMIT, HYBRID_MAX_CANDIDATES, HYBRID_OVERFETCH,
  HybridSearchError, type HybridResult, type HybridSearchOptions,
  type HybridSearchResult, type LegResult,
} from './types.js';

/** The embedder seam — the shipped EmbeddingService in production, a stub in tests. */
export interface EmbeddingSeam {
  generateEmbeddingDetailed(text: string): Promise<{ vector: number[]; modelId: string }>;
}

/** The service dependencies (constructor injection — testable). */
export interface HybridSearchDeps {
  readonly db: DatabaseAdapter;
  readonly engine: MemoryEngine;
  readonly embedder: EmbeddingSeam;
}

export class HybridSearchService {
  private readonly vectorLeg: VectorLeg;
  private readonly bm25Leg: Bm25Leg;
  private readonly graphLeg: GraphLeg;
  private readonly fusion: RrfFusionStage;
  private readonly filterPipeline: HybridFilterPipeline;
  private readonly packager: ContextPackager;

  constructor(private readonly deps: HybridSearchDeps) {
    this.vectorLeg = new VectorLeg(deps.db);
    this.bm25Leg = new Bm25Leg(deps.engine);
    this.graphLeg = new GraphLeg(deps.db);
    this.fusion = new RrfFusionStage(deps.db);
    this.filterPipeline = new HybridFilterPipeline(deps.db);
    this.packager = new ContextPackager(deps.db);
  }

  /** Run one hybrid search — throws HybridSearchError on a fail-closed refusal. */
  async search(options: HybridSearchOptions): Promise<HybridSearchResult> {
    const { query, scopeCtx } = options;
    // Step 0 (IC-52/AC2.8): missing project context is a CALLER error —
    // never an implicit empty result set.
    if (!scopeCtx?.projectId) {
      throw new HybridSearchError('PROJECT_CONTEXT_REQUIRED',
        'Project context required — authenticated project_id/scope missing. This is a caller error, not an empty result set.');
    }
    const projectId = scopeCtx.projectId;
    const limit = options.limit ?? HYBRID_DEFAULT_LIMIT;

    // Step 1 (IC-41): query embed with the fail-closed model+dimension guard.
    const embedding = await this.deps.embedder.generateEmbeddingDetailed(query);
    const guard = guardQueryEmbedding(embedding, scopeCtx);
    if (!guard.ok) throw new HybridSearchError(guard.code, guard.message);

    const filterParams: HybridFilterParams = {
      type: options.type, tier: options.tier, scope: options.scope, filters: options.filters,
    };
    const hasOptionalFilters = hasAnyFilter(filterParams);

    // Steps 2–5: legs → degrade → fusion → filters → paging. The
    // anti-starvation loop (IC-47) re-runs with a wider overfetch window
    // while filters keep dropping candidates and candidates remain.
    let n = hasOptionalFilters ? Math.min(limit * HYBRID_OVERFETCH, HYBRID_MAX_CANDIDATES) : limit;
    for (;;) {
      const settled = await Promise.allSettled<LegResult>([
        this.vectorLeg.search(guard.vector, projectId, n),
        this.bm25Leg.search(query, scopeCtx, {
          limit: n, tier: options.tier, type: options.type,
          filters: options.filters, includeWorkerFindings: options.includeWorkerFindings,
        }),
        this.graphLeg.search(query, projectId, n),
      ]);
      const resolved = resolveLegResults(settled, scopeCtx);
      const { ranked } = await this.fusion.fuse(resolved.legs, scopeCtx);
      const filtered = hasOptionalFilters ? await this.filterPipeline.apply(ranked, filterParams) : ranked;
      const exhausted = resolved.legs.every((leg) => leg.rankedEntryIds.length < n);
      if (!hasOptionalFilters || filtered.length >= limit || exhausted || n >= HYBRID_MAX_CANDIDATES) {
        return this.buildResult(filtered, filtered.slice(0, limit), resolved, options);
      }
      n = Math.min(n * HYBRID_OVERFETCH, HYBRID_MAX_CANDIDATES);
    }
  }

  /** Assemble the response — packaging runs only when a budget is requested. */
  private async buildResult(
    filtered: readonly HybridResult[],
    paged: readonly HybridResult[],
    resolved: ResolvedLegs,
    options: HybridSearchOptions,
  ): Promise<HybridSearchResult> {
    const packaged = options.budgetTokens !== undefined
      ? await this.packager.package(paged as HybridResult[], options.budgetTokens)
      : null;
    return {
      results: paged as HybridResult[],
      degraded: resolved.degraded,
      degrade_reason: resolved.degradeReason,
      leg_errors: resolved.legErrors,
      packaged,
      total_candidates: filtered.length,
    };
  }
}

/** Do any OPTIONAL filters exist? (mandatory project/scope bind at legs) */
function hasAnyFilter(params: HybridFilterParams): boolean {
  return params.type !== undefined || params.tier !== undefined || params.scope !== undefined
    || params.page !== undefined || params.heading !== undefined
    || params.filters?.sourcePrefix !== undefined || Boolean(params.filters?.tags?.length)
    || params.filters?.module !== undefined;
}
