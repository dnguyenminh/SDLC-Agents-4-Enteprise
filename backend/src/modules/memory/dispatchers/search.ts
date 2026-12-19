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
import { parseSearchFilters, validateWorkerFindingsRequest } from '../search-filters.js';
import { applyScopeFilter, scopeFetchLimit, resolveScope } from './search-scope.js';
import { formatPendingBlock, queryPendingEntries } from './search-pending.js';
import { resolveAuditActor, writeGovernedAudit } from '../security/governed-audit.js';

type Args = Record<string, unknown>;

export async function handleSearch(engine: MemoryEngine, scopeCtx: ScopeContext | undefined, a: Args): Promise<string> {
  const query = a.query as string;
  if (!query) return 'Error: query required';
  if (!scopeCtx?.projectId) return `No knowledge found for "${query}"`;
  const parsed = parseSearchFilters(a);
  if ('error' in parsed) return `Error: ${parsed.error}`;
  // SA4E-468: the fail-closed gate — the flag is rejected before any query.
  const wf = validateWorkerFindingsRequest(parsed.includeWorkerFindings, parsed.filters.sourcePrefix);
  if (!wf.ok) return `Error: ${wf.error}`;
  const scopeNorm = resolveScope(parsed.scope);
  const narrowed = Boolean(parsed.type || parsed.filters.sourcePrefix || parsed.filters.tags || parsed.filters.module);
  const hits = await engine.search(query, scopeFetchLimit(a.limit as number ?? 10, scopeNorm), a.tier as string, parsed.type, scopeCtx, parsed.filters, { includeWorkerFindings: parsed.includeWorkerFindings === true });
  const results = applyScopeFilter(hits, scopeNorm).slice(0, a.limit as number ?? 10);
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