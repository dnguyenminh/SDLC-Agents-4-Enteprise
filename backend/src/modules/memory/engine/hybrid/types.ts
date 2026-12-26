/**
 * SA4E-461 Wave 2 — hybrid retrieval types (TDD §5.3, FSD §6.3).
 *
 * The hybrid pipeline fuses THREE legs (BM25/FTS, vector, graph) over ONE
 * fusion key: the `knowledge_entries.id` (entry id). Rationale: the vector
 * leg joins `knowledge_chunk_vector → knowledge_chunk` (chunk → entry), the
 * BM25 leg searches `knowledge_entries` directly, and graph nodes carry
 * `entry_id` — the entry id is the only key all three legs share (TDD §5.1.5:
 * "graph nodes map về entry/chunk qua entry_id — node không map được entry
 * thì loại khỏi ứng viên fusion").
 */
import type { KnowledgeEntry, ScopeContext } from '../../models.js';
import type { SearchFilters } from '../../search-filters.js';

/** The three retrieval legs — the `fuseRankedList` source union (IC-45). */
export type HybridLegName = 'vector' | 'bm25' | 'graph';

/** One leg's ranked output — entry ids, highest rank first. */
export interface LegResult {
  readonly leg: HybridLegName;
  /** Ranked `knowledge_entries.id` list (fusion key) — rank = position + 1. */
  readonly rankedEntryIds: readonly number[];
  /** Vector leg only: cosine similarity per entry id. */
  readonly similarities?: ReadonlyMap<number, number>;
  /** Vector leg only: the BEST-matching chunk id per entry id (the source label of the segment). */
  readonly bestChunks?: ReadonlyMap<number, number>;
  /** Vector leg only: stored vectors skipped for a wrong model/dimension (never silent). */
  readonly skippedVectors?: number;
}

/** A leg that failed — surfaced, never swallowed (IC-43, AC2.9). */
export interface LegError {
  readonly leg: HybridLegName;
  readonly reason: string;
}

/** Optional request options of the hybrid search (FSD §6.3 Input). */
export interface HybridSearchOptions {
  readonly query: string;
  /** The authenticated scope — the project predicate binds from here. */
  readonly scopeCtx: ScopeContext;
  /** Top-k (default 10). */
  readonly limit?: number;
  readonly tier?: string;
  readonly type?: string;
  /** SA4E-445/445-v2.11/468 narrowing (source prefix, tags, module). */
  readonly filters?: SearchFilters;
  /** Caller scope narrowing (USER/WORKSPACE/PROJECT/SHARED/all). */
  readonly scope?: string;
  /** IC-48: packaged-context budget — when set, packaging runs. */
  readonly budgetTokens?: number;
  /** SA4E-468 mode flag (worker findings). */
  readonly includeWorkerFindings?: boolean;
}

/** One packaged context segment WITH its source label (AC2.5, BR-W2-07). */
export interface ContextSegment {
  readonly content: string;
  readonly disclosure_level: 'full' | 'signature' | 'reference';
  /** SA4E-463: the content carried injection patterns and was marked untrusted. */
  readonly injection_flagged?: boolean;
  readonly source: {
    readonly source_file: string | null;
    readonly page_or_heading: string | null;
    readonly chunk_id: number | null;
    readonly entry_id: number;
  };
}

/** Why a ranked result was NOT packaged (IC-48 — visible, never silent). */
export type PackagingExclusionReason =
  | 'MISSING_SOURCE_METADATA' | 'BUDGET_EXHAUSTED' | 'TOKEN_BUDGET';

/** One exclusion record of the packaging manifest (Phase 3 citations input). */
export interface PackagingManifestEntry {
  readonly entry_id: number;
  readonly reason: PackagingExclusionReason;
}

/** The packaged context (FSD §6.4 Output — budget + labels + manifest). */
export interface PackagedContext {
  readonly segments: readonly ContextSegment[];
  readonly total_tokens: number;
  readonly disclosures: readonly ('full' | 'signature' | 'reference')[];
  readonly manifest: readonly PackagingManifestEntry[];
  readonly included: readonly string[];
  readonly excluded: readonly string[];
}

/** One ranked hybrid result — the fused + composite-scored entry. */
export interface HybridResult {
  readonly entry: KnowledgeEntry;
  /** finalScore = fusedScore × compositeScore (BR-W2-05, multiplicative). */
  readonly score: number;
  readonly matchType: string;
  /** The chunk that matched the query (vector leg) — absent when only the lexical/graph legs hit. */
  readonly matchedChunkId?: number;
  /** The legs that contributed (for transparency + recall metrics). */
  readonly contributing: ReadonlyArray<{ source: string; rank: number }>;
  /** SA4E-469: cross-encoder score when the rerank stage reordered this result. */
  readonly rerankScore?: number;
}

/** SA4E-481 (SEC-05): optional branch ref isolation filter passed to legs & fusion. */
export type RefFilter = Pick<SearchFilters, 'refName' | 'refNameNullOnly'>;

/** The hybrid search outcome (FSD §6.3 Output). */
export interface HybridSearchResult {
  readonly results: readonly HybridResult[];
  /** IC-55: the vector leg failed — lexical-only WITH the structured log. */
  readonly degraded: boolean;
  readonly degrade_reason: string | null;
  /** IC-43/IC-45: non-vector leg errors — surfaced, never swallowed. */
  readonly leg_errors: readonly LegError[];
  /** IC-48: packaged context — present when budgetTokens was requested. */
  readonly packaged: PackagedContext | null;
  readonly total_candidates: number;
  /** SA4E-469: rerank outcome (absent when the reranker flag is off). */
  readonly rerank?: { readonly applied: boolean; readonly reason?: string; readonly cacheHit: boolean; readonly elapsedMs: number };
  /** SA4E-481 (SEC-05): true when Pass 2 explicit `ref_name IS NULL` fallback returned hits. */
  readonly refFallbackUsed?: boolean;
}

/** The fail-closed refusal of the hybrid search — carries a contract code. */
export class HybridSearchError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
    this.name = 'HybridSearchError';
  }
}

/** The overfetch constants of the filter-before-paging loop (IC-47). */
export const HYBRID_OVERFETCH = 4;
export const HYBRID_MAX_CANDIDATES = 200;

/** The default top-k of `mem_search` (mirrors the legacy dispatcher). */
export const HYBRID_DEFAULT_LIMIT = 10;

/** Normalize a ScopeContext into the ProjectContext shape the legs bind. */
export function toLegScope(scopeCtx: ScopeContext): { projectId: string; userId: string } {
  return { projectId: scopeCtx.projectId ?? '', userId: scopeCtx.userId };
}
