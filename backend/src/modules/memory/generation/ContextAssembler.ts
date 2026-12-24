/**
 * ContextAssembler — segment dedupe + ordering + retrieval seam (SA4E-462,
 * TDD §3.1, §6.1, §6.3). Provided Wave 2 segments win; otherwise the retrieval
 * seam (HybridSearchService query pipeline) packages fresh context. Segments
 * are merged/deduped by entryId+chunkId across loop actions (TDD §6.3 pt 4).
 */
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { ScopeContext } from '../models.js';
import { HybridSearchService } from '../engine/hybrid/HybridSearchService.js';
import { createEntryVectorSearch } from '../engine/hybrid/entry-vector-search.js';
import { HybridSearchError } from '../engine/hybrid/types.js';
import type { MemoryEngine } from '../engine/core.js';
import type { EmbeddingSeam } from '../engine/hybrid/HybridSearchService.js';
import type { Logger } from 'pino';
import type { RetrievedContextSegment } from './types.js';
import { hardenSegments } from './ContextHardening.js';

/** The retrieval seam — the Wave 2 query pipeline (HybridSearchService). */
export type RetrievalFn = (
  query: string, scopeCtx: ScopeContext,
) => Promise<readonly RetrievedContextSegment[]>;

/**
 * The production seam — HybridSearchService packaged segments (TDD §6.1).
 * A fail-closed REFUSAL of the hybrid search (HybridSearchError) yields an empty
 * context with a structured log (the sufficiency gate then refuses honestly).
 * Any OTHER failure is logged and RETHROWN — an infrastructure error must not
 * be reported to the user as "not enough data".
 */
export function hybridRetrievalSeam(
  db: DatabaseAdapter, engine: MemoryEngine, embedder: EmbeddingSeam,
  budgetTokens: number, logger?: Logger,
): RetrievalFn {
  const hybrid = new HybridSearchService({ db, engine, embedder, entryVectors: createEntryVectorSearch(db) });
  return async (query, scopeCtx) => {
    try {
      const result = await hybrid.search({ query, scopeCtx, budgetTokens });
      return result.packaged?.segments ?? [];
    } catch (err) {
      if (!(err instanceof HybridSearchError)) {
        logger?.error({ err: err instanceof Error ? err.message : String(err) }, 'hybrid retrieval failed');
        throw err;
      }
      logger?.warn({ code: err.code }, 'hybrid retrieval refused');
      return [];
    }
  };
}

/** The dedupe key — merge/dedupe by entryId+chunkId (TDD §6.3 pt 4). */
export function segmentKey(segment: RetrievedContextSegment): string {
  const chunkId = segment.source?.chunk_id ?? 'none';
  return `${segment.source?.entry_id ?? 'unknown'}:${chunkId}`;
}

/**
 * Dedupe segments (first occurrence wins) and order by entry id then chunk id
 * so the prompt block is stable across rounds (UT-13..16).
 */
export function dedupeAndOrder(
  segments: readonly RetrievedContextSegment[],
): RetrievedContextSegment[] {
  const seen = new Set<string>();
  const unique: RetrievedContextSegment[] = [];
  for (const segment of segments) {
    const key = segmentKey(segment);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(segment);
  }
  return unique.sort((a, b) => {
    const entryDelta = (a.source?.entry_id ?? 0) - (b.source?.entry_id ?? 0);
    if (entryDelta !== 0) return entryDelta;
    return (a.source?.chunk_id ?? 0) - (b.source?.chunk_id ?? 0);
  });
}

export class ContextAssembler {
  constructor(
    private readonly retrieve: RetrievalFn | null,
    private readonly logger?: { warn: (obj: object, msg: string) => void },
  ) {}

  /**
   * Assemble the context for one generation: provided segments (in-process
   * extension path, TDD §6.1) or a fresh retrieval run. Both paths converge
   * on the same dedupe/order pipeline.
   */
  async assemble(
    query: string, scopeCtx: ScopeContext, provided?: readonly RetrievedContextSegment[],
  ): Promise<RetrievedContextSegment[]> {
    if (provided && provided.length > 0) return hardenSegments(dedupeAndOrder(provided));
    if (!this.retrieve) {
      this.logger?.warn({ query_length: query.length }, 'no retrieval seam and no provided segments — empty context');
      return [];
    }
    const retrieved = await this.retrieve(query, scopeCtx);
    // SA4E-463: mask + mark injection on every retrieved segment.
    return hardenSegments(dedupeAndOrder(retrieved));
  }
}
