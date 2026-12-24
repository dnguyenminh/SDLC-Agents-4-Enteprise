/**
 * GenerationSeams — SA4E-462 (TDD §6.3). Supplies the Enough-Context Loop
 * action seams (memoryFn / rerankFn / filterFn) and the lazy retrieval seam.
 * Retrieval goes through the same HybridSearchService path as `mem_search`
 * (its ContextPackager already reuses BudgetAllocator + TokenBudgetManager),
 * so no ad-hoc budget trimming exists in the generation module.
 */
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { ScopeContext } from '../models.js';
import type { MemoryEngine } from '../engine/core.js';
import type { EmbeddingSeam } from '../engine/hybrid/HybridSearchService.js';
import { EmbeddingService } from '../../../engine/parsers/embedding/EmbeddingService.js';
import { extractKeyTerms } from './EnoughContextEvaluator.js';
import { hybridRetrievalSeam, segmentKey, type RetrievalFn } from './ContextAssembler.js';
import type { LoopActionDeps } from './EnoughContextLoop.js';
import type { RetrievedContextSegment } from './types.js';
/** The engine/embedder sources — resolved lazily (the module may boot later). */
export interface RetrievalSources {
  db: DatabaseAdapter;
  engine?: MemoryEngine | null | (() => MemoryEngine | null);
  embedder?: EmbeddingSeam | null;
}
function resolveEngine(sources: RetrievalSources): MemoryEngine | null {
  const engine = sources.engine;
  return typeof engine === 'function' ? engine() : (engine ?? null);
}
/**
 * The retrieval seam, or null when no engine can ever be resolved.
 * The engine is resolved per call so a late-booting memory module still works.
 */
export function buildRetrievalSeam(
  sources: RetrievalSources, budgetTokens: number, logger?: Logger,
): RetrievalFn | null {
  if (!sources.engine) return null;
  return async (query, scopeCtx) => {
    const engine = resolveEngine(sources);
    if (!engine) {
      logger?.warn({ query_length: query.length }, 'memory engine not ready — empty retrieval');
      return [];
    }
    const embedder = sources.embedder ?? EmbeddingService.getInstance();
    return hybridRetrievalSeam(sources.db, engine, embedder, budgetTokens, logger)(query, scopeCtx);
  };
}
/** Count of query key terms found in one segment (rerank/filter relevance). */
function termHits(segment: RetrievedContextSegment, terms: readonly string[]): number {
  const text = segment.content.toLowerCase();
  return terms.filter((term) => text.includes(term)).length;
}
/** Action 2 — stable rerank by query-term overlap (ties keep input order). */
export function rerankByTerms(
  segments: RetrievedContextSegment[], query: string,
): Promise<RetrievedContextSegment[]> {
  const terms = extractKeyTerms(query);
  const ranked = segments
    .map((segment, index) => ({ segment, index, hits: termHits(segment, terms) }))
    .sort((a, b) => b.hits - a.hits || a.index - b.index);
  return Promise.resolve(ranked.map((r) => r.segment));
}
/**
 * Action 3 — drop segments with zero query-term overlap. Only ever REMOVES
 * segments already inside the caller's scope, so isolation is never widened
 * (TC-103); when nothing is dropped the loop sees an unchanged context.
 */
export function filterByTerms(
  segments: RetrievedContextSegment[], query: string,
): Promise<RetrievedContextSegment[]> {
  const terms = extractKeyTerms(query);
  const kept = segments.filter((segment) => termHits(segment, terms) > 0);
  return Promise.resolve(kept.length === segments.length ? [] : kept);
}
/**
 * Action 1 — a re-retrieval through the shared retrieval seam; only segments
 * NOT already in the context are returned (none → `skipped_empty`).
 */
export function buildMemoryFn(
  retrieve: RetrievalFn | null,
): NonNullable<LoopActionDeps['memoryFn']> {
  return async (query, _sessionId, scopeCtx: ScopeContext, current = []) => {
    if (!retrieve) return [];
    const known = new Set(current.map(segmentKey));
    const wider = await retrieve(query, scopeCtx);
    return wider.filter((segment) => !known.has(segmentKey(segment)));
  };
}
