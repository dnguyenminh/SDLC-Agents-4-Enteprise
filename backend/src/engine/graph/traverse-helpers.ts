/**
 * KSA-157: Traverse helpers - extracted from GraphTraverser.
 * Pure functions for neighbor resolution and source snippet extraction.
 * SA4E-45: Refactored to use DatabaseAdapter abstraction.
 * SA4E-53: Async API for PostgreSQL compatibility.
 */

import * as fs from 'fs';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { GraphNode, TraverseConfig } from './traverser.js';
import { resolveWithinWorkspace } from '../../shared/path-safety.js';
import { buildCodeScopeFilter } from '../query/code-intel-isolation.js';
import { RELATIONSHIP_KINDS } from './relationship-kinds.js';

/**
 * Legacy edge types accepted by the traversal API but never emitted by the
 * code-graph parsers (kept for backwards compatibility with pre-SA4E-454 rows
 * and with callers that filter on them).
 */
const LEGACY_EDGE_TYPES = ['overrides', 'extends', 'type_of'];

/**
 * Allowed edge types for traversal queries (SEC-01: allowlist prevents SQL injection).
 * SA4E-454: derived from the canonical relationship-kind contract so EVERY kind
 * the schema can store is traversable — a legal row must never be invisible.
 */
const ALLOWED_EDGE_TYPES = new Set<string>([...RELATIONSHIP_KINDS, ...LEGACY_EDGE_TYPES]);

/** SQL of the neighbor query for one direction ('outgoing' | 'incoming'). */
const NEIGHBOR_SQL = {
  outgoing: `
    SELECT s.id, s.name, s.kind, f.relative_path as filePath, s.start_line as startLine, r.kind as _incomingEdgeType
    FROM relationships r
    JOIN symbols s ON s.id = r.target_symbol_id
    JOIN files f ON s.file_id = f.id
    WHERE r.source_symbol_id = ? AND %SCOPE% %EDGE%
    LIMIT %LIMIT%
  `,
  incoming: `
    SELECT s.id, s.name, s.kind, f.relative_path as filePath, s.start_line as startLine, r.kind as _incomingEdgeType
    FROM relationships r
    JOIN symbols s ON s.id = r.source_symbol_id
    JOIN files f ON s.file_id = f.id
    WHERE r.target_symbol_id = ? AND %SCOPE% %EDGE%
    LIMIT %LIMIT%
  `,
} as const;

/** Render the neighbor SQL for one direction with its scope/edge filters. */
function renderNeighborSql(
  direction: 'outgoing' | 'incoming', scopeClause: string, edgeFilter: string, limit: number,
): string {
  return NEIGHBOR_SQL[direction]
    .replace('%SCOPE%', scopeClause)
    .replace('%EDGE%', edgeFilter)
    .replace('%LIMIT%', String(limit));
}

/** Run the neighbor query for one direction. */
async function queryNeighbors(
  adapter: DatabaseAdapter, direction: 'outgoing' | 'incoming', nodeId: number,
  scopeClause: string, scopeParams: readonly unknown[], edgeFilter: string, edgeParams: string[], limit: number,
): Promise<any[]> {
  const sql = renderNeighborSql(direction, scopeClause, edgeFilter, limit);
  return adapter.allAsync(sql, [nodeId, ...scopeParams, ...edgeParams]);
}

/** Retrieve neighbor nodes from the graph within a tenant scope. */
export async function getNeighbors(nodeId: number, config: TraverseConfig, adapter: DatabaseAdapter, projectId?: string): Promise<GraphNode[]> {
  // SEC-01 fix: validate edgeTypes against allowlist, use parameterized placeholders
  const validEdgeTypes = config.edgeTypes.filter(e => ALLOWED_EDGE_TYPES.has(e));
  const edgeFilter = validEdgeTypes.length > 0
    ? `AND r.kind IN (${validEdgeTypes.map(() => '?').join(',')})`
    : '';
  const scope = buildCodeScopeFilter(projectId, 's');
  if (config.direction === 'outgoing') {
    return await queryNeighbors(adapter, 'outgoing', nodeId, scope.clause, scope.params, edgeFilter, validEdgeTypes, 100) as GraphNode[];
  }
  if (config.direction === 'incoming') {
    return await queryNeighbors(adapter, 'incoming', nodeId, scope.clause, scope.params, edgeFilter, validEdgeTypes, 100) as GraphNode[];
  }
  const outgoing = await queryNeighbors(adapter, 'outgoing', nodeId, scope.clause, scope.params, edgeFilter, validEdgeTypes, 50);
  const incoming = await queryNeighbors(adapter, 'incoming', nodeId, scope.clause, scope.params, edgeFilter, validEdgeTypes, 50);
  return [...outgoing, ...incoming] as GraphNode[];
}

/** Extract source snippet from a file for display in traversal results. */
export function getSourceSnippet(filePath: string, startLine: number, contextLines: number, workspace: string): string | null {
  try {
    const fullPath = resolveWithinWorkspace(workspace, filePath);
    if (!fullPath || !fs.existsSync(fullPath)) return null;
    const content = fs.readFileSync(fullPath, 'utf-8');
    const lines = content.split('\n');
    const start = Math.max(0, startLine - 1);
    const end = Math.min(lines.length, start + contextLines);
    return lines.slice(start, end).join('\n');
  } catch {
    return null;
  }
}
