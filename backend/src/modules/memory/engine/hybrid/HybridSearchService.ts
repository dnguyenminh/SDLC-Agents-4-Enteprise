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
import type { ScopeContext } from '../../models.js';
import { VectorLeg } from './legs/VectorLeg.js';
import type { EntryVectorSeam } from './entry-vector-search.js';
import { Bm25Leg } from './legs/Bm25Leg.js';
import { GraphLeg } from './legs/GraphLeg.js';
import { guardQueryEmbedding } from './QueryEmbedGuard.js';
import { resolveLegResults, type ResolvedLegs } from './DegradeHandler.js';
import { RrfFusionStage } from './RrfFusionStage.js';
import { HybridFilterPipeline, type HybridFilterParams } from './HybridFilterPipeline.js';
import { ContextPackager } from './ContextPackager.js';
import { HybridPostStages } from './HybridPostStages.js';
import { chunkSchemaAvailable } from '../../chunking/GovernedChunkIngest.js';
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
  /** SA4E-467 (B-20): the entry-level vector corpus (ANN + exact-scan fallback). */
  readonly entryVectors?: EntryVectorSeam;
}

/** The query embedding outcome: a guarded vector, or the embedder failure (degrade). */
type EmbedOutcome = { readonly vector: readonly number[] } | { readonly failure: Error };

export class HybridSearchService {
  private readonly vectorLeg: VectorLeg;
  private readonly bm25Leg: Bm25Leg;
  private readonly graphLeg: GraphLeg;
  private readonly fusion: RrfFusionStage;
  private readonly filterPipeline: HybridFilterPipeline;
  private readonly packager: ContextPackager;
  private readonly stages: HybridPostStages;

  constructor(private readonly deps: HybridSearchDeps) {
    this.vectorLeg = new VectorLeg(deps.db, deps.entryVectors);
    this.bm25Leg = new Bm25Leg(deps.engine);
    this.graphLeg = new GraphLeg(deps.db);
    this.fusion = new RrfFusionStage(deps.db);
    this.filterPipeline = new HybridFilterPipeline(deps.db);
    this.packager = new ContextPackager(deps.db);
    this.stages = new HybridPostStages(deps.db, this.fusion);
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
    await this.requireChunkSchema();
    const embedding = await this.embedQuery(query, scopeCtx);
    const pass1 = await this.searchWithAntiStarvation(options, embedding);
    // SA4E-481 (SEC-05): Pass 2 explicit NULL fallback when active ref yields 0 hits.
    if (pass1.results.length > 0 || !options.filters?.refName || options.filters.refNameNullOnly) {
      return pass1;
    }
    const fallbackOpts = { ...options, filters: { ...options.filters, refName: null, refNameNullOnly: true } };
    const pass2 = await this.searchWithAntiStarvation(fallbackOpts, embedding);
    return pass2.results.length > 0 ? { ...pass2, refFallbackUsed: true } : pass1;
  }

  /**
   * Step 0b: the hybrid path reads `knowledge_chunk` (packaging labels) — a database without the controlled
   * migration 010 must get an actionable refusal, not a raw "no such table" driver error.
   * @throws HybridSearchError HYBRID_CHUNK_SCHEMA_MISSING when the chunk schema is not installed
   */
  private async requireChunkSchema(): Promise<void> {
    if (await chunkSchemaAvailable(this.deps.db)) return;
    throw new HybridSearchError('HYBRID_CHUNK_SCHEMA_MISSING',
      'Hybrid search needs the KB chunk store (controlled migration 010/020), which is not installed on this database. '
      + 'Apply it (npm run kb:chunk:migrate:apply) or turn kbRag.hybridSearchEnabled off in the admin Configuration screen.');
  }
  /**
   * Steps 2–5: legs → degrade → fusion → filters → paging. The anti-starvation
   * loop (IC-47) re-runs with a wider window while filters keep dropping candidates.
   */
  private async searchWithAntiStarvation(
    options: HybridSearchOptions, embedding: EmbedOutcome,
  ): Promise<HybridSearchResult> {
    const limit = options.limit ?? HYBRID_DEFAULT_LIMIT;
    const filterParams: HybridFilterParams = {
      type: options.type, tier: options.tier, scope: options.scope, filters: options.filters,
    };
    const hasFilters = hasAnyFilter(filterParams);
    // SA4E-469: the legs deliver the rerank window (RRF top-N) when the reranker is on.
    let n = this.stages.window(hasFilters ? Math.min(limit * HYBRID_OVERFETCH, HYBRID_MAX_CANDIDATES) : limit);
    for (;;) {
      const resolved = await this.runLegs(options, embedding, n);
      const { ranked } = await this.stages.fuse(resolved.legs, options.scopeCtx, options.filters);
      const filtered = hasFilters ? await this.filterPipeline.apply(ranked, filterParams) : ranked;
      const exhausted = resolved.legs.every((leg) => leg.rankedEntryIds.length < n);
      if (!hasFilters || filtered.length >= limit || exhausted || n >= HYBRID_MAX_CANDIDATES) {
        const staged = await this.stages.rerank(options.query, filtered);
        return this.buildResult(staged.results, staged.results.slice(0, limit), resolved, options, staged.rerank);
      }
      n = Math.min(n * HYBRID_OVERFETCH, HYBRID_MAX_CANDIDATES);
    }
  }  /**
   * Step 1 (IC-41): the query embed with the fail-closed model+dimension guard.
   * A guard REJECT (wrong model / dimension / hash fallback) stays a refusal —
   * a wrong similarity is never returned. An embedder that FAILS (throws) is a
   * vector-leg failure: the search degrades to the lexical legs (IC-55) with the
   * structured warning and `degraded: true` — never an exception, never silent.
   */
  private async embedQuery(query: string, scopeCtx: ScopeContext): Promise<EmbedOutcome> {
    let embedding: { vector: number[]; modelId: string };
    try {
      embedding = await this.deps.embedder.generateEmbeddingDetailed(query);
    } catch (err) {
      return { failure: new Error(`query embedding failed: ${err instanceof Error ? err.message : String(err)}`) };
    }
    const guard = guardQueryEmbedding(embedding, scopeCtx);
    if (!guard.ok) throw new HybridSearchError(guard.code, guard.message);
    return { vector: guard.vector };
  }

  /** The three legs in parallel; a failed embedding is a rejected vector leg (degrade handler logs it). */
  private async runLegs(options: HybridSearchOptions, embedding: EmbedOutcome, n: number): Promise<ResolvedLegs> {
    const { query, scopeCtx } = options;
    const vector = 'failure' in embedding
      ? Promise.reject(embedding.failure)
      : this.vectorLeg.search(embedding.vector, scopeCtx.projectId!, n, options.filters);
    const settled = await Promise.allSettled<LegResult>([
      vector,
      this.bm25Leg.search(query, scopeCtx, {
        limit: n, tier: options.tier, type: options.type,
        filters: options.filters, includeWorkerFindings: options.includeWorkerFindings,
      }),
      this.graphLeg.search(query, scopeCtx.projectId!, n),
    ]);
    return resolveLegResults(settled, scopeCtx);
  }
  /** Assemble the response — packaging runs only when a budget is requested. */
  private async buildResult(
    filtered: readonly HybridResult[],
    paged: readonly HybridResult[],
    resolved: ResolvedLegs,
    options: HybridSearchOptions,
    rerank?: HybridSearchResult['rerank'],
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
      ...(rerank ? { rerank } : {}),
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
