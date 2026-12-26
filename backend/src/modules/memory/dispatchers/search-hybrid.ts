/**
 * SA4E-461 Wave 2 — the hybrid path of mem_search (H6 flag-gated), split out of
 * search.ts (200-line gate): run, envelope formatting, refusal and audit row.
 */
import type { MemoryEngine } from '../engine/core.js';
import type { ScopeContext } from '../models.js';
import type { ParsedSearchFilters } from '../search-filters.js';
import { resolveScope } from './search-scope.js';
import { resolveAuditActor, writeGovernedAudit } from '../security/governed-audit.js';
import { HybridSearchService } from '../engine/hybrid/HybridSearchService.js';
import { createEntryVectorSearch } from '../engine/hybrid/entry-vector-search.js';
import { HybridSearchError, type HybridSearchResult } from '../engine/hybrid/types.js';
import { isChunkSchemaMissing } from '../engine/hybrid/chunk-schema-degrade.js';
import { maskHybridResult } from './search-guard.js';
import { EmbeddingService } from '../../../engine/parsers/embedding/EmbeddingService.js';
type Args = Record<string, unknown>;
/**
 * SA4E-461 IC-52 (AC2.8): the default packaged-context budget of the hybrid
 * path — overridable per call with `max_context_tokens`.
 */
export const HYBRID_DEFAULT_PACKAGING_BUDGET = 4000;
/** B-22 (TDD §7.3): the actor-attributed audit row of the SEARCH operation. */
export async function auditSearch(
  engine: MemoryEngine, scopeCtx: ScopeContext, a: Args, scope: string | undefined,
): Promise<void> {
  await writeGovernedAudit(engine.getAdapter(), {
    operation: 'SEARCH',
    projectId: scopeCtx.projectId ?? 'legacy',
    scope: scope ?? 'PROJECT',
    actor: resolveAuditActor({ args: a, sessionUserId: scopeCtx.userId }),
    sessionId: engine.getSessionId(),
  });
}
/** The production HybridSearchService of an engine (shared with the SA4E-470 CRAG retrieval). */
export function createHybridService(engine: MemoryEngine): HybridSearchService {
  return new HybridSearchService({
    db: engine.getAdapter(), engine, embedder: EmbeddingService.getInstance(),
    entryVectors: createEntryVectorSearch(engine.getAdapter()),
  });
}
/** The hybrid search run — JSON envelope with results + degrade + packaging. */
export async function runHybridSearch(
  engine: MemoryEngine, scopeCtx: ScopeContext, a: Args, parsed: ParsedSearchFilters,
): Promise<string> {
  const service = createHybridService(engine);
  const scopeNorm = resolveScope(parsed.scope);
  try {
    const result = await service.search(buildHybridOptions(scopeCtx, a, parsed, scopeNorm));
    for (const r of result.results) await engine.recordAccess(r.entry.id);
    await auditSearch(engine, scopeCtx, a, scopeNorm);
    return formatHybridOutput(await maskHybridResult(result), a.query as string);
  } catch (err) {
    // Legacy DB without the chunk store: the caller degrades to lexical-only (search.ts / crag-search.ts).
    if (isChunkSchemaMissing(err)) throw err;
    if (err instanceof HybridSearchError) {
      // B-22: the refusal event is audited (IC-52 pt 3) — attempt state only.
      await auditSearch(engine, scopeCtx, a, scopeNorm);
      return JSON.stringify({ data: null, error: { code: err.code, message: err.message } });
    }
    throw err;
  }
}
/** The HybridSearchService options of one mem_search call. */
export function buildHybridOptions(
  scopeCtx: ScopeContext, a: Args, parsed: ParsedSearchFilters, scope: ReturnType<typeof resolveScope>,
) {
  return {
    query: a.query as string,
    scopeCtx,
    limit: a.limit as number ?? 10,
    tier: a.tier as string,
    type: parsed.type,
    filters: parsed.filters,
    scope,
    includeWorkerFindings: parsed.includeWorkerFindings === true,
    budgetTokens: (a.max_context_tokens as number) ?? HYBRID_DEFAULT_PACKAGING_BUDGET,
  };
}
/** One result row of the hybrid envelope. */
function formatHybridRow(r: HybridSearchResult['results'][number]) {
  return {
    id: r.entry.id,
    summary: r.entry.summary,
    type: r.entry.type,
    tier: r.entry.tier,
    scope: r.entry.scope ?? 'USER',
    source: r.entry.source,
    score: Number(r.score.toFixed(4)),
    ...(r.rerankScore !== undefined ? { rerankScore: Number(r.rerankScore.toFixed(4)) } : {}),
    matchType: r.matchType,
    contributing: r.contributing,
  };
}
/** The hybrid envelope — machine-readable (QA/C8 evidence) + labels + degrade. */
function formatHybridOutput(result: HybridSearchResult, query: string): string {
  return JSON.stringify({
    data: {
      query,
      results: result.results.map(formatHybridRow),
      degraded: result.degraded,
      degrade_reason: result.degrade_reason,
      leg_errors: result.leg_errors,
      packaged: result.packaged,
      total_candidates: result.total_candidates,
      ...(result.refFallbackUsed ? { ref_fallback_used: true } : {}),
      ...(result.rerank ? { rerank: result.rerank } : {}),
    },
    error: null,
  });
}
/** IC-52 (AC2.8): the structured refusal — never a silent "No knowledge found". */
export function formatProjectContextRequired(): string {
  return JSON.stringify({
    data: null,
    error: {
      code: 'PROJECT_CONTEXT_REQUIRED',
      message: 'Project context required — authenticated project_id/scope missing. This is a caller error, not an empty result set.',
    },
  });
}
