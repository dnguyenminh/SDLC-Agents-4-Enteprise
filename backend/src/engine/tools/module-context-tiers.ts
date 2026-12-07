/**
 * SA4E-445 v2.11 — the three TIERS of `get_module_context`.
 *
 * Split out of `module-context-tool.ts` (BR-18 file-size split: every file
 * stays inside the 200-line budget). The tool file keeps the public API
 * (tool definition + handler); the tiers live here.
 *
 *   Tier 1 — LOCATE:  code_search(query) → top symbols in `module`
 *   Tier 2 — CONTEXT: code_traverse(symbol, depth=2) + mem_search(module=...)
 *   Tier 3 — DRILL-DOWN: read_code_block (NOT included here — caller's choice)
 *
 * Every tier is FAIL-OPEN: a failing tier returns an empty list and the tool
 * still answers with the other tiers.
 */
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { QueryLayer } from '../query/query-layer.js';
import { SymbolResolver } from '../graph/symbol-resolver.js';
import { GraphTraverser, type TraverseConfig } from '../graph/traverser.js';
import { buildReadFilter } from '../../modules/memory/IsolationLayer.js';
import { moduleTagPatterns } from '../../modules/memory/engine/search-filter-sql.js';
import { normalizeModulePath } from '../../modules/memory/search-filters.js';
import pino from 'pino';

const logger = pino({ name: 'module-context-tiers' });

/** Max symbols located in Tier 1. */
export const MAX_LOCATED = 8;
/** Max graph nodes in Tier 2. */
export const MAX_GRAPH_NODES = 20;
/** Max KB cards in Tier 2 (severity-ordered by the caller's `tags`). */
export const MAX_CARDS = 3;

/** Tier 1: top symbols in the module (API-surface first, by file-path prefix). */
export async function locateSymbols(
  queryLayer: QueryLayer,
  modulePath: string,
  projectId?: string,
): Promise<Array<{ name: string; kind: string; file: string; line?: number }>> {
  try {
    // SA4E-445 v2.11 FIX: a module is a PATH, not a full-text query. The FTS5
    // `symbols_fts` table indexes only name/signature/doc_comment/kind — the
    // file path is NOT indexed, and sanitizeFtsQuery() AND-s the path tokens,
    // so the previous `searchCode(modulePath)` could never match anything and
    // `located` was always empty. Locate by PATH PREFIX instead.
    const rows = await queryLayer.findSymbolsByPathPrefix(projectId, modulePath, MAX_LOCATED);
    return rows.slice(0, MAX_LOCATED).map((s) => ({
      name: s.name, kind: s.kind ?? 'unknown', file: s.filePath ?? '',
      ...(typeof s.startLine === 'number' ? { line: s.startLine } : {}),
    }));
  } catch (err) {
    logger.warn({ err }, '[get_module_context] locate failed (non-fatal)');
    return [];
  }
}

/** Tier 2a: expand the call graph around a symbol (depth 2). */
export async function expandGraph(
  adapter: DatabaseAdapter,
  workspace: string,
  symbol: string,
  intent: string,
  projectId?: string,
): Promise<Array<{ node: string; edge: string; direction: 'out' | 'in' }>> {
  try {
    const resolver = new SymbolResolver(adapter, projectId);
    const traverser = new GraphTraverser(adapter, resolver, workspace, projectId);
    const startNode = await traverser.resolveNode(symbol);
    if (!startNode) return [];
    const direction: 'outgoing' | 'incoming' | 'both' =
      intent === 'modify' ? 'both' : intent === 'debug' ? 'incoming' : 'outgoing';
    const config: TraverseConfig = {
      edgeTypes: [], nodeTypes: [], direction, maxDepth: 2, maxResults: MAX_GRAPH_NODES,
    };
    const nodes = await traverser.traverse(startNode, config);
    return nodes.slice(0, MAX_GRAPH_NODES).map((n) => ({
      node: n.node?.name ?? String(n.node?.id ?? 'unknown'),
      edge: n.edgeType ?? 'unknown',
      direction: direction === 'incoming' ? ('in' as const) : ('out' as const),
    }));
  } catch (err) {
    logger.warn({ err, symbol }, '[get_module_context] graph expand failed (non-fatal)');
    return [];
  }
}

/** Tier 2b: pull module-scoped KB cards (via the memory engine, if reachable). */
export async function pullKbCards(
  adapter: DatabaseAdapter,
  modulePath: string,
  projectId?: string,
): Promise<Array<{ id: number; summary: string; type: string; severity?: string }>> {
  try {
    // SA4E-445 v2.11: project isolation (BR-16/17/20) — fail CLOSED when there
    // is no project context, exactly like buildReadFilter does for mem_search.
    const scope = buildReadFilter({ projectId: projectId ?? '', userId: '', createdAt: '' });
    // Module matching reuses the canonical normalizer + LIKE patterns from the
    // memory module so this path and mem_search can never drift apart.
    const normalized = normalizeModulePath(modulePath);
    if (!normalized) return [];
    const patterns = moduleTagPatterns(normalized);
    const rows = await adapter.allAsync<{ id: number; summary: string; type: string; tags: string | null }>(
      `SELECT id, summary, type, tags FROM knowledge_entries
       WHERE archived = 0
         AND (${patterns.map(() => `tags LIKE ? ESCAPE '!'`).join(' OR ')})
         AND ${scope.clause}
       ORDER BY CASE WHEN tags LIKE '%severity:critical%' THEN 0
                     WHEN tags LIKE '%severity:high%'     THEN 1
                     WHEN tags LIKE '%severity:medium%'   THEN 2
                     ELSE 3 END
       LIMIT ?`,
      [...patterns, ...scope.params, MAX_CARDS],
    );
    return rows.map((r) => ({
      id: r.id,
      summary: r.summary ?? '',
      type: r.type ?? 'CONTEXT',
      ...(r.tags?.includes('severity:') ? { severity: r.tags.match(/severity:(\w+)/)?.[1] } : {}),
    }));
  } catch (err) {
    logger.warn({ err }, '[get_module_context] KB card pull failed (non-fatal)');
    return [];
  }
}
