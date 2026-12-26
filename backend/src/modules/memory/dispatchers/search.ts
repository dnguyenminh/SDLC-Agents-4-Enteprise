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
import { isHybridSearchEnabled } from '../engine/hybrid/hybrid-config.js';
import { auditSearch, formatProjectContextRequired, runHybridSearch } from './search-hybrid.js';
import { checkSearchBudget, maskSearchResults } from './search-guard.js';
import { getKbRag } from '../../../config/kb-rag/kb-rag-store.js';
import { runCorrectiveSearch } from '../crag/crag-search.js';
import { isChunkSchemaMissing, logChunkSchemaDegrade, withChunkSchemaWarning } from '../engine/hybrid/chunk-schema-degrade.js';
import { normalizeRefName } from '../../../shared/git-ref-normalizer.js';

type Args = Record<string, unknown>;

/** The validated inputs of one search call, or the refusal text to return. */
type SearchRequest = { parsed: ParsedSearchFilters } | { refusal: string };
/** Validate query, project context, budget, filters and the worker-findings gate (fail-closed, before any query). */
function validateSearchRequest(scopeCtx: ScopeContext | undefined, a: Args): SearchRequest {
  const query = a.query as string;
  if (!query) return { refusal: 'Error: query required' };
  // SA4E-461 IC-52 (AC2.8): missing project context is a CALLER error — a
  // structured refusal, never the ambiguous "No knowledge found" (a valid
  // zero-result inside the authenticated project keeps its own shape).
  if (!scopeCtx?.projectId) return { refusal: formatProjectContextRequired() };
  // SA4E-463 AC4.9: query-length cap + per-actor rate limit, before any query runs.
  const budgetError = checkSearchBudget(query, scopeCtx);
  if (budgetError) return { refusal: budgetError };
  const parsed = parseSearchFilters(a);
  if ('error' in parsed) return { refusal: `Error: ${parsed.error}` };
  // SA4E-468: the fail-closed gate — the flag is rejected before any query.
  const wf = validateWorkerFindingsRequest(parsed.includeWorkerFindings, parsed.filters.sourcePrefix);
  if (!wf.ok) return { refusal: `Error: ${wf.error}` };
  // SA4E-481: normalize optional ref_name (preserves exact case, strips refs/heads/).
  try {
    const rawRef = parsed.filters.refName ?? scopeCtx.refName ?? null;
    parsed.filters.refName = normalizeRefName(rawRef);
  } catch (err) {
    return { refusal: `Error: ${err instanceof Error ? err.message : String(err)}` };
  }
  return { parsed };
}
/** Flag-gated paths: corrective retrieval (SA4E-470), then hybrid (SA4E-461). null = legacy path. */
async function routeFlaggedSearch(engine: MemoryEngine, scopeCtx: ScopeContext, a: Args, parsed: ParsedSearchFilters): Promise<string | null> {
  if (getKbRag().cragEnabled) return runCorrectiveSearch(engine, scopeCtx, a, parsed);
  if (isHybridSearchEnabled()) return runHybridSearch(engine, scopeCtx, a, parsed);
  return null;
}
/** mem_search entry: hybrid on a DB without the chunk store degrades to the lexical-only legacy path + explicit warning. */
export async function handleSearch(engine: MemoryEngine, scopeCtx: ScopeContext | undefined, a: Args): Promise<string> {
  try { return await searchRouted(engine, scopeCtx, a, false); } catch (err) {
    if (!isChunkSchemaMissing(err)) throw err;
    logChunkSchemaDegrade(scopeCtx!);
    return withChunkSchemaWarning(await searchRouted(engine, scopeCtx, a, true));
  }
}
async function searchRouted(engine: MemoryEngine, scopeCtx: ScopeContext | undefined, a: Args, forceLegacy: boolean): Promise<string> {
  const query = a.query as string;
  const request = validateSearchRequest(scopeCtx, a);
  if ('refusal' in request) return request.refusal;
  const { parsed } = request;
  const projectId = scopeCtx!.projectId!;
  // SA4E-461 / SA4E-470: the hybrid and corrective paths ride behind kbRag flags; the legacy path below is untouched when both are off.
  const routed = forceLegacy ? null : await routeFlaggedSearch(engine, scopeCtx!, a, parsed);
  if (routed !== null) return routed;
  const scopeNorm = resolveScope(parsed.scope);
  const narrowed = Boolean(parsed.type || parsed.filters.sourcePrefix || parsed.filters.tags || parsed.filters.module);
  const activeRef = parsed.filters.refName ?? null;
  let hits = await engine.search(query, scopeFetchLimit(a.limit as number ?? 10, scopeNorm), a.tier as string, parsed.type, scopeCtx, parsed.filters, { includeWorkerFindings: parsed.includeWorkerFindings === true });
  let refFallbackUsed = false;
  // SA4E-481 (SEC-05): Pass 2 explicit NULL fallback when active ref yields 0 hits (preserves user_id isolation).
  if (hits.length === 0 && activeRef) {
    const fallbackFilters = { ...parsed.filters, refName: null, refNameNullOnly: true };
    hits = await engine.search(query, scopeFetchLimit(a.limit as number ?? 10, scopeNorm), a.tier as string, parsed.type, scopeCtx, fallbackFilters, { includeWorkerFindings: parsed.includeWorkerFindings === true });
    refFallbackUsed = hits.length > 0;
  }
  // SA4E-463 AC4.3: the returned context is masked (secrets/PII never leave raw).
  const results = await maskSearchResults(applyScopeFilter(hits, scopeNorm).slice(0, a.limit as number ?? 10));
  await auditSearch(engine, scopeCtx!, a, scopeNorm);
  for (const r of results) await engine.recordAccess(r.entry.id);
  // SA4E-461 FIX-461-03: thread the trusted projectId (gate at the top of this
  // function guarantees it is present) into the graph fallback — SEC-461-03.
  if (results.length === 0 && !narrowed && isPegaQuery(query)) return handleGraphFallback(query, a.limit as number ?? 10, projectId);
  return buildOutput(results, Boolean(a.detail), engine, scopeCtx, a.include_pending === true, query, refFallbackUsed);
}

async function buildOutput(
  results: SearchResult[], detail: boolean,
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, includePending: boolean, query: string,
  refFallbackUsed = false,
): Promise<string> {
  const blocks: string[] = [];
  if (results.length === 0) blocks.push(`No knowledge found for "${query}"`);
  else {
    if (refFallbackUsed) blocks.push('[refFallbackUsed: true — showing shared/legacy ref_name IS NULL entries]');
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