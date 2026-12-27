/**
 * KSA-155: Dependency-graph BFS traversal + edge queries.
 * Extracted from dep-helpers.ts so both modules stay within the repo size gate
 * (≤ 200 lines/file, ≤ 20 logical SLOC/function).
 */
import * as path from 'path';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { FileResolver } from './file-resolver.js';
import { buildCodeScopeFilter } from '../query/code-intel-isolation.js';

/** One dependency node of the BFS result. */
export interface DependencyNode {
  file: string;
  depth: number;
  importedSymbols: string[];
  isExternal: boolean;
}

/** One dependency edge (target file + imported symbol names). */
export interface DepEdge { target: string; symbols: string[] }

/** BFS queue entry. */
interface QueueEntry { file: string; depth: number; path: string[] }

/** Mutable state of one BFS traversal. */
interface BfsState {
  visited: Set<string>;
  results: DependencyNode[];
  cycles: string[][];
  queue: QueueEntry[];
}

/** Default dependency kinds (SA4E-454: 'references' is a dependency edge too). */
const DEFAULT_DEP_KINDS = [
  'imports', 'trigger-on', 'soql', 'dml', 'wire', 'flow-action', 'flow-object',
  'apex-import', 'references', 'calls', 'inherits', 'implements',
];

export function extractModule(targetSymbol: string): string {
  const lastDot = targetSymbol.lastIndexOf('.');
  if (lastDot > 0 && !targetSymbol.includes('/')) return targetSymbol;
  if (lastDot > 0) return targetSymbol.substring(0, lastDot);
  return targetSymbol;
}

export function extractSymbolName(targetSymbol: string): string {
  const lastDot = targetSymbol.lastIndexOf('.');
  if (lastDot > 0 && lastDot < targetSymbol.length - 1) {
    return targetSymbol.substring(lastDot + 1);
  }
  return path.basename(targetSymbol);
}

/** Group raw relationship rows by target file, keeping the imported symbols. */
function groupOutgoingRows(rows: Array<{ target_symbol: string }>): DepEdge[] {
  const grouped = new Map<string, string[]>();
  for (const row of rows) {
    const module = extractModule(row.target_symbol);
    if (!grouped.has(module)) grouped.set(module, []);
    const symbol = extractSymbolName(row.target_symbol);
    if (symbol) grouped.get(module)!.push(symbol);
  }
  return Array.from(grouped.entries()).map(([target, symbols]) => ({ target, symbols }));
}

/** Group raw relationship rows by source file, keeping the imported symbols. */
function groupIncomingRows(rows: Array<{ file_path: string; target_symbol: string }>, filePath: string): DepEdge[] {
  const grouped = new Map<string, string[]>();
  for (const row of rows) {
    if (row.file_path === filePath) continue;
    if (!grouped.has(row.file_path)) grouped.set(row.file_path, []);
    grouped.get(row.file_path)!.push(extractSymbolName(row.target_symbol) || '*');
  }
  return Array.from(grouped.entries()).map(([target, symbols]) => ({ target, symbols }));
}

/** Get outgoing dependency edges from a file (tenant-scoped). */
export function getOutgoingDeps(filePath: string, kinds: string[] | undefined, adapter: DatabaseAdapter, projectId?: string): DepEdge[] {
  const queryKinds = kinds ?? DEFAULT_DEP_KINDS;
  const placeholders = queryKinds.map(() => '?').join(',');
  const scope = buildCodeScopeFilter(projectId, 'relationships');
  const rows = adapter.all<{ target_symbol: string; metadata: string | null; kind: string }>(`
    SELECT target_symbol, metadata, kind
    FROM relationships
    WHERE file_path = ? AND kind IN (${placeholders}) AND ${scope.clause}
    ORDER BY line
  `, [filePath, ...queryKinds, ...scope.params]);
  return groupOutgoingRows(rows);
}

/** Get incoming dependency edges to a file (tenant-scoped). */
export function getIncomingDeps(filePath: string, kinds: string[] | undefined, adapter: DatabaseAdapter, projectId?: string): DepEdge[] {
  const basename = path.basename(filePath, path.extname(filePath));
  const queryKinds = kinds ?? DEFAULT_DEP_KINDS;
  const placeholders = queryKinds.map(() => '?').join(',');
  const scope = buildCodeScopeFilter(projectId, 'relationships');
  const rows = adapter.all<{ file_path: string; target_symbol: string }>(`
    SELECT DISTINCT file_path, target_symbol
    FROM relationships
    WHERE kind IN (${placeholders})
      AND (target_symbol LIKE ? OR target_symbol LIKE ? OR target_symbol LIKE ?)
      AND ${scope.clause}
  `, [...queryKinds, `%/${basename}`, `%${basename}%`, filePath, ...scope.params]);
  return groupIncomingRows(rows, filePath);
}

/** Resolve one dependency edge to its target path (null when unresolvable). */
function resolveDepTarget(
  dep: DepEdge, current: string, fileResolver: FileResolver,
): { isExternal: boolean; resolvedTarget: string } | null {
  const isExternal = fileResolver.isExternal(dep.target);
  const resolvedTarget = isExternal
    ? dep.target
    : fileResolver.resolveImportTarget(current, dep.target);
  if (!resolvedTarget) return null;
  return { isExternal, resolvedTarget };
}

/** Record a resolved dependency: result node + queue entry (when not external). */
function recordDependency(
  dep: DepEdge, resolved: { isExternal: boolean; resolvedTarget: string },
  currentDepth: number, currentPath: string[], maxDepth: number, state: BfsState,
): void {
  state.visited.add(resolved.resolvedTarget);
  state.results.push({
    file: resolved.resolvedTarget,
    depth: currentDepth + 1,
    importedSymbols: dep.symbols,
    isExternal: resolved.isExternal,
  });
  if (!resolved.isExternal && currentDepth + 1 < maxDepth) {
    state.queue.push({
      file: resolved.resolvedTarget,
      depth: currentDepth + 1,
      path: [...currentPath, resolved.resolvedTarget],
    });
  }
}

/** Process the dependencies of the current BFS node. */
function processDependencies(
  deps: DepEdge[], current: string, currentDepth: number, currentPath: string[],
  maxDepth: number, includeExternal: boolean, fileResolver: FileResolver, state: BfsState,
): void {
  for (const dep of deps) {
    if (fileResolver.isExternal(dep.target) && !includeExternal) continue;
    const resolved = resolveDepTarget(dep, current, fileResolver);
    if (!resolved) continue;
    if (currentPath.includes(resolved.resolvedTarget)) {
      state.cycles.push([...currentPath, resolved.resolvedTarget]);
      continue;
    }
    if (state.visited.has(resolved.resolvedTarget)) continue;
    recordDependency(dep, resolved, currentDepth, currentPath, maxDepth, state);
  }
}

/** Breadth-first dependency traversal from `root`. */
export function bfsTraversal(
  root: string,
  direction: 'incoming' | 'outgoing',
  maxDepth: number,
  includeExternal: boolean,
  limit: number,
  kinds: string[] | undefined,
  fileResolver: FileResolver,
  adapter: DatabaseAdapter,
  projectId?: string
): { results: DependencyNode[]; cycles: string[][] } {
  const state: BfsState = {
    visited: new Set<string>([root]),
    results: [],
    cycles: [],
    queue: [{ file: root, depth: 0, path: [root] }],
  };
  while (state.queue.length > 0 && state.results.length < limit) {
    const { file: current, depth: currentDepth, path: currentPath } = state.queue.shift()!;
    if (currentDepth >= maxDepth) continue;
    const deps = direction === 'outgoing'
      ? getOutgoingDeps(current, kinds, adapter, projectId)
      : getIncomingDeps(current, kinds, adapter, projectId);
    processDependencies(deps, current, currentDepth, currentPath, maxDepth, includeExternal, fileResolver, state);
  }
  return { results: state.results, cycles: state.cycles };
}
