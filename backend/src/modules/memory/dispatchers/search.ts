/** SA4E-445 JJ14 — mem_search dispatcher.
 *
 * The `scope` argument is finally honoured and the SA4E-79 pending-enrichment
 * block is opt-in (`include_pending: true`):
 *   1. `parseSearchFilters` validates `scope` (KBScope values + 'all') and
 *      `applyScopeFilter` narrows the engine result to that scope.
 *   2. The pending block is a WORK QUEUE for the enrichment client, not a
 *      search result — it is no longer concatenated into every caller's
 *      output (that is how unrelated blueprint chunks reached leaf workers).
 */
import type { MemoryEngine } from '../engine/core.js';
import type { ScopeContext, SearchResult } from '../models.js';
import { isPegaQuery, executeGraphFallback, type GraphFallbackResult } from './graph-fallback.js';
import { parseSearchFilters, validateWorkerFindingsRequest, type ParsedSearchFilters } from '../search-filters.js';
import { applyScopeFilter, scopeFetchLimit, resolveScope } from './search-scope.js';
import { formatPendingBlock, queryPendingEntries } from './search-pending.js';
import { resolveAuditActor, writeGovernedAudit } from '../security/governed-audit.js';
import { isHybridSearchEnabled } from '../engine/hybrid/hybrid-config.js';
import { HybridSearchService } from '../engine/hybrid/HybridSearchService.js';
import { createEntryVectorSearch } from '../engine/hybrid/entry-vector-search.js';
import { HybridSearchError, type HybridSearchResult } from '../engine/hybrid/types.js';
import { checkSearchBudget, maskSearchResults, maskHybridResult } from './search-guard.js';
import { EmbeddingService } from '../../../engine/parsers/embedding/EmbeddingService.js';

type Args = Record<string, unknown>;

/**
 * SA4E-461 IC-52 (AC2.8): the default packaged-context budget of the hybrid
 * path — overridable per call with `max_context_tokens`.
 */
export const HYBRID_DEFAULT_PACKAGING_BUDGET = 4000;

export async function handleSearch(engine: MemoryEngine, scopeCtx: ScopeContext | undefined, a: Args): Promise<string> {
  const query = a.query as string;
  if (!query) return 'Error: query required';
  // SA4E-461 IC-52 (AC2.8): missing project context is a CALLER error — a
  // structured refusal, never the ambiguous "No knowledge found" (a valid
  // zero-result inside the authenticated project keeps its own shape).
  if (!scopeCtx?.projectId) return formatProjectContextRequired();
  // SA4E-463 AC4.9: query-length cap + per-actor rate limit, before any query runs.
  const budgetError = checkSearchBudget(query, scopeCtx);
  if (budgetError) return budgetError;
  const parsed = parseSearchFilters(a);
  if ('error' in parsed) return `Error: ${parsed.error}`;
  // SA4E-468: the fail-closed gate — the flag is rejected before any query.
  const wf = validateWorkerFindingsRequest(parsed.includeWorkerFindings, parsed.filters.sourcePrefix);
  if (!wf.ok) return `Error: ${wf.error}`;
  // SA4E-461 Wave 2: the hybrid path rides behind the H6 flag (dark by
  // default — DPG §5.3; exposure gated on QA execution + C8). The legacy
  // path below is untouched when the flag is off.
  if (isHybridSearchEnabled()) return runHybridSearch(engine, scopeCtx, a, parsed);
  const scopeNorm = resolveScope(parsed.scope);
  const narrowed = Boolean(parsed.type || parsed.filters.sourcePrefix || parsed.filters.tags || parsed.filters.module);
  const hits = await engine.search(query, scopeFetchLimit(a.limit as number ?? 10, scopeNorm), a.tier as string, parsed.type, scopeCtx, parsed.filters, { includeWorkerFindings: parsed.includeWorkerFindings === true });
  // SA4E-463 AC4.3: the returned context is masked (secrets/PII never leave raw).
  const results = await maskSearchResults(applyScopeFilter(hits, scopeNorm).slice(0, a.limit as number ?? 10));
  await auditSearch(engine, scopeCtx, a, scopeNorm);
  for (const r of results) await engine.recordAccess(r.entry.id);
  // SA4E-461 FIX-461-03: thread the trusted projectId (gate at the top of this
  // function guarantees it is present) into the graph fallback — SEC-461-03.
  if (results.length === 0 && !narrowed && isPegaQuery(query)) return handleGraphFallback(query, a.limit as number ?? 10, scopeCtx.projectId);
  return buildOutput(results, Boolean(a.detail), engine, scopeCtx, a.include_pending === true, query);
}

/** B-22 (TDD §7.3): the actor-attributed audit row of the SEARCH operation. */
async function auditSearch(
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

// ─── SA4E-461 Wave 2 — the hybrid path (H6 flag-gated) ───────────────

/** The hybrid search run — JSON envelope with results + degrade + packaging. */
async function runHybridSearch(
  engine: MemoryEngine, scopeCtx: ScopeContext, a: Args, parsed: ParsedSearchFilters,
): Promise<string> {
  const service = new HybridSearchService({
    db: engine.getAdapter(), engine, embedder: EmbeddingService.getInstance(),
    entryVectors: createEntryVectorSearch(engine.getAdapter()),
  });
  const scopeNorm = resolveScope(parsed.scope);
  try {
    const result = await service.search({
      query: a.query as string,
      scopeCtx,
      limit: a.limit as number ?? 10,
      tier: a.tier as string,
      type: parsed.type,
      filters: parsed.filters,
      scope: scopeNorm,
      includeWorkerFindings: parsed.includeWorkerFindings === true,
      budgetTokens: (a.max_context_tokens as number) ?? HYBRID_DEFAULT_PACKAGING_BUDGET,
    });
    for (const r of result.results) await engine.recordAccess(r.entry.id);
    await auditSearch(engine, scopeCtx, a, scopeNorm);
    return formatHybridOutput(await maskHybridResult(result), a.query as string);
  } catch (err) {
    if (err instanceof HybridSearchError) {
      // B-22: the refusal event is audited (IC-52 pt 3) — attempt state only.
      await auditSearch(engine, scopeCtx, a, scopeNorm);
      return JSON.stringify({ data: null, error: { code: err.code, message: err.message } });
    }
    throw err;
  }
}

/** The hybrid envelope — machine-readable (QA/C8 evidence) + labels + degrade. */
function formatHybridOutput(result: HybridSearchResult, query: string): string {
  return JSON.stringify({
    data: {
      query,
      results: result.results.map((r) => ({
        id: r.entry.id,
        summary: r.entry.summary,
        type: r.entry.type,
        tier: r.entry.tier,
        scope: r.entry.scope ?? 'USER',
        source: r.entry.source,
        score: Number(r.score.toFixed(4)),
        matchType: r.matchType,
        contributing: r.contributing,
      })),
      degraded: result.degraded,
      degrade_reason: result.degrade_reason,
      leg_errors: result.leg_errors,
      packaged: result.packaged,
      total_candidates: result.total_candidates,
    },
    error: null,
  });
}

/** IC-52 (AC2.8): the structured refusal — never a silent "No knowledge found". */
function formatProjectContextRequired(): string {
  return JSON.stringify({
    data: null,
    error: {
      code: 'PROJECT_CONTEXT_REQUIRED',
      message: 'Project context required — authenticated project_id/scope missing. This is a caller error, not an empty result set.',
    },
  });
}

async function buildOutput(
  results: SearchResult[], detail: boolean,
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, includePending: boolean, query: string,
): Promise<string> {
  const blocks: string[] = [];
  if (results.length === 0) blocks.push(`No knowledge found for "${query}"`);
  else {
    blocks.push(formatResults(results, detail));
    if (includePending) blocks.push(formatPendingBlock(await queryPendingEntries(engine, scopeCtx)));
  }
  return blocks.filter(Boolean).join('\n');
}

function formatResults(results: SearchResult[], detail: boolean): string {
  if (results.length === 0) return '';
  const lines = [`Found ${results.length} results:\n`];
  for (const r of results) {
    const src = r.entry.source ? ` | Source: ${r.entry.source}` : '';
    lines.push(`[${r.entry.type}] ${r.entry.summary}`);
    lines.push(`  ID: ${r.entry.id} | Tier: ${r.entry.tier} | Scope: ${r.entry.scope ?? 'USER'}${src} | Score: ${r.score.toFixed(3)}`);
    if (detail) lines.push(`  Content: ${r.entry.content.slice(0, 500)}`);
    lines.push('');
  }
  return lines.join('\n');
}

async function handleGraphFallback(query: string, limit: number, projectId: string): Promise<string> {
  const graphResults: GraphFallbackResult[] = await executeGraphFallback(query, limit, projectId);
  if (graphResults.length === 0) return `No knowledge found for "${query}"`;
  const lines: string[] = [`Found ${graphResults.length} results (source: graph_fallback):\n`];
  for (const r of graphResults) {
    lines.push(`[${r.type}] ${r.summary}`);
    lines.push(`  ID: ${r.id} | Source: ${r.source} | Score: ${r.score.toFixed(3)}`);
    lines.push(`  Content: ${r.content}`);
    lines.push('');
  }
  return lines.join('\n');
}

export function handleDiscover(a: Args): string {
  const action = (a.action as string) || 'suggest';
  switch (action) {
    case 'suggest': { const q = a.query as string; return q ? 'No suggestions' : 'Error: query required'; }
    case 'related': { const id = a.entry_id as number; return id ? 'No related' : 'Error: entry_id required'; }
    default: return `Unknown discover action: ${action}`;
  }
}

// Re-export from search-tags.ts (line-count gate).
export { handleTags, handleCitations } from './search-tags.js';