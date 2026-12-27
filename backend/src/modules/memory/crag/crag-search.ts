/**
 * SA4E-470 — mem_search with corrective retrieval (kbRag.cragEnabled). The KB retrieval is the existing
 * path (hybrid when enabled, else the legacy engine search), masked at source; CRAG then evaluates,
 * rewrites and falls back. Narrowed searches (type/source/tags/module filter) skip the fallbacks so a
 * filter is never widened. With the flag off this module is not reached.
 */
import { getKbRag } from '../../../config/kb-rag/kb-rag-store.js';
import type { MemoryEngine } from '../engine/core.js';
import { isHybridSearchEnabled } from '../engine/hybrid/hybrid-config.js';
import { HybridSearchError } from '../engine/hybrid/types.js';
import { isChunkSchemaMissing } from '../engine/hybrid/chunk-schema-degrade.js';
import type { ScopeContext, SearchResult } from '../models.js';
import type { ParsedSearchFilters } from '../search-filters.js';
import { auditSearch, buildHybridOptions, createHybridService } from '../dispatchers/search-hybrid.js';
import { maskHybridResult, maskSearchResults } from '../dispatchers/search-guard.js';
import { applyScopeFilter, resolveScope, scopeFetchLimit } from '../dispatchers/search-scope.js';
import { CorrectiveRetrievalService } from './CorrectiveRetrievalService.js';
import { defaultFallbackChain } from './FallbackChain.js';
import { QueryRewriter } from './QueryRewriter.js';
import { getCragLlm } from './crag-llm.js';
import { formatCragJson, formatCragText } from './crag-format.js';
import type { CragItem } from './models/CragTypes.js';
type Args = Record<string, unknown>;
/** A KB search result as a CRAG item (also used by the eval harness). */
export const toItem = (r: SearchResult): CragItem => ({
  id: String(r.entry.id), entryId: r.entry.id, type: r.entry.type, summary: r.entry.summary ?? '',
  content: r.entry.content ?? '', source: r.entry.source ?? '', score: r.score, origin: 'kb_semantic',
});
/** KB retrieval through the legacy engine search (masked, scope-filtered, ref-isolated with NULL fallback). */
async function legacyRetrieve(engine: MemoryEngine, scopeCtx: ScopeContext, a: Args, parsed: ParsedSearchFilters, query: string): Promise<CragItem[]> {
  const scope = resolveScope(parsed.scope);
  const limit = (a.limit as number) ?? 10;
  const fetchLimit = scopeFetchLimit(limit, scope);
  const opts = { includeWorkerFindings: parsed.includeWorkerFindings === true };
  let hits = await engine.search(query, fetchLimit, a.tier as string, parsed.type, scopeCtx, parsed.filters, opts);
  // SA4E-481 (SEC-05): Pass 2 explicit NULL fallback when active ref yields 0 hits (preserves user_id isolation).
  if (hits.length === 0 && parsed.filters.refName && !parsed.filters.refNameNullOnly) {
    const fallbackFilters = { ...parsed.filters, refName: null, refNameNullOnly: true };
    hits = await engine.search(query, fetchLimit, a.tier as string, parsed.type, scopeCtx, fallbackFilters, opts);
  }
  return (await maskSearchResults(applyScopeFilter(hits, scope).slice(0, limit))).map(toItem);
}
/** KB retrieval through the hybrid service (masked). A HybridSearchError propagates so the caller surfaces its code. */
async function hybridRetrieve(engine: MemoryEngine, scopeCtx: ScopeContext, a: Args, parsed: ParsedSearchFilters, query: string): Promise<CragItem[]> {
  const res = await maskHybridResult(await createHybridService(engine).search(buildHybridOptions(scopeCtx, { ...a, query }, parsed, resolveScope(parsed.scope))));
  return res.results.map((r) => toItem(r));
}
/** The same refusal envelope as runHybridSearch (audited, attempt state only) — an outage is never "no data". */
async function hybridRefusal(engine: MemoryEngine, scopeCtx: ScopeContext, a: Args, parsed: ParsedSearchFilters, err: HybridSearchError): Promise<string> {
  await auditSearch(engine, scopeCtx, a, resolveScope(parsed.scope));
  return JSON.stringify({ data: null, error: { code: err.code, message: err.message } });
}
/** Run mem_search with corrective retrieval. */
export async function runCorrectiveSearch(engine: MemoryEngine, scopeCtx: ScopeContext, a: Args, parsed: ParsedSearchFilters): Promise<string> {
  const k = getKbRag();
  const query = a.query as string;
  const hybrid = isHybridSearchEnabled();
  const narrowed = Boolean(parsed.type || parsed.filters.sourcePrefix || parsed.filters.tags || parsed.filters.module);
  const retrieve = (q: string) => (hybrid ? hybridRetrieve : legacyRetrieve)(engine, scopeCtx, a, parsed, q);
  const fallbacks = narrowed ? [] : defaultFallbackChain(engine.getAdapter(), scopeCtx.projectId!, (a.limit as number) ?? 10);
  const service = new CorrectiveRetrievalService({ retrieve, rewriter: new QueryRewriter(getCragLlm()), fallbacks },
    { threshold: k.cragThreshold, maxRounds: k.cragMaxRounds, tokenBudget: k.cragTokenBudget });
  let outcome;
  try { outcome = await service.run(query); } catch (err) {
    if (isChunkSchemaMissing(err)) throw err; // handleSearch degrades to lexical-only + warning
    if (err instanceof HybridSearchError) return hybridRefusal(engine, scopeCtx, a, parsed, err);
    throw err;
  }
  await auditSearch(engine, scopeCtx, a, resolveScope(parsed.scope));
  for (const i of outcome.items) if (i.entryId !== undefined) await engine.recordAccess(i.entryId);
  return hybrid ? formatCragJson(query, outcome) : formatCragText(query, outcome, Boolean(a.detail));
}
