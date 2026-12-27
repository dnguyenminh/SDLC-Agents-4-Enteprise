/**
 * SA4E-469 / SA4E-471 — optional stages of the hybrid pipeline, each behind its kbRag flag:
 *  - doc-graph expansion: the top fused hits seed a multi-hop walk; the neighbours join the graph leg and
 *    the fusion runs again (scope / project / hold filters are re-applied by RrfFusionStage);
 *  - cross-encoder rerank of the RRF window (plain RRF + warning when the model is absent).
 * Both are off by default; when off the pipeline is exactly the pre-existing one.
 */
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { getKbRag } from '../../../../config/kb-rag/kb-rag-store.js';
import { expandDocGraph } from '../../doc-graph/MultiHopExpander.js';
import { isRerankerEnabled, rerankHybridResults, rerankWindow } from '../../rerank/hybrid-rerank.js';
import type { ScopeContext } from '../../models.js';
import type { RrfFusionStage } from './RrfFusionStage.js';
import type { HybridResult, HybridSearchResult, LegResult, RefFilter } from './types.js';
/** How many top fused hits seed the doc-graph walk. */
const SEED_COUNT = 5;
/** Replace the graph leg ids by (graph leg ids + neighbour ids), keeping the leg order. */
function withNeighbors(legs: readonly LegResult[], neighborIds: readonly number[]): LegResult[] {
  const graph = legs.find((l) => l.leg === 'graph');
  const merged = [...new Set([...(graph?.rankedEntryIds ?? []), ...neighborIds])];
  const leg: LegResult = { leg: 'graph', rankedEntryIds: merged };
  return graph ? legs.map((l) => (l === graph ? leg : l)) : [...legs, leg];
}
export class HybridPostStages {
  constructor(private readonly db: DatabaseAdapter, private readonly fusion: RrfFusionStage) {}
  /** Candidate window the legs must deliver (the rerank window when the reranker is on). */
  window(n: number): number {
    return isRerankerEnabled() ? Math.max(n, rerankWindow()) : n;
  }
  /** Fuse the legs; with the doc-graph flag on, expand the top hits and fuse again. */
  async fuse(legs: readonly LegResult[], scopeCtx: ScopeContext, refFilter?: RefFilter): Promise<{ ranked: HybridResult[] }> {
    const first = await this.fusion.fuse(legs, scopeCtx, refFilter);
    if (!getKbRag().docGraphEnabled) return first;
    const seeds = first.ranked.slice(0, SEED_COUNT).map((r) => r.entry.id);
    const expanded = await expandDocGraph(this.db, seeds, scopeCtx.projectId!);
    if (expanded.neighbors.length === 0) return first;
    return this.fusion.fuse(withNeighbors(legs, expanded.neighbors.map((n) => n.entryId)), scopeCtx, refFilter);
  }
  /** Rerank the (already scope-filtered) results when the flag is on. */
  async rerank(query: string, results: HybridResult[]): Promise<{ results: HybridResult[]; rerank?: HybridSearchResult['rerank'] }> {
    if (!isRerankerEnabled()) return { results };
    const out = await rerankHybridResults(query, results);
    const { applied, reason, cacheHit, elapsedMs } = out.outcome;
    return { results: out.results, rerank: { applied, reason, cacheHit, elapsedMs } };
  }
}
