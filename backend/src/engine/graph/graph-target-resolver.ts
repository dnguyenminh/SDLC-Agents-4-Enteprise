/**
 * Target-symbol resolution for the code relationship graph.
 * Split out of graph-repository.ts so every module stays within the repo size
 * gate (≤ 200 lines/file, ≤ 20 logical SLOC per function).
 */

import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';

/** One unresolved relationship row. */
export interface UnresolvedRelationship { id: number; target_symbol: string }

/** Fetch the relationships whose target symbol is still unresolved. */
export async function findUnresolved(
  adapter: DatabaseAdapter, pid: string | undefined, batchSize: number,
): Promise<UnresolvedRelationship[]> {
  if (pid) {
    return adapter.allAsync<UnresolvedRelationship>(
      'SELECT r.id, r.target_symbol FROM relationships r WHERE r.target_symbol_id IS NULL AND r.project_id = ? LIMIT ?',
      [pid, batchSize],
    );
  }
  return adapter.allAsync<UnresolvedRelationship>(
    'SELECT r.id, r.target_symbol FROM relationships r WHERE r.target_symbol_id IS NULL LIMIT ?',
    [batchSize],
  );
}

/** Look up the symbol id of a target name (tenant-scoped when pid is set). */
export async function findSymbolId(
  adapter: DatabaseAdapter, name: string, pid: string | undefined,
): Promise<{ id: number } | undefined> {
  if (pid) {
    return adapter.getAsync<{ id: number }>(
      'SELECT id FROM symbols WHERE name = ? AND project_id = ? LIMIT 1',
      [name, pid],
    );
  }
  return adapter.getAsync<{ id: number }>(
    'SELECT id FROM symbols WHERE name = ? LIMIT 1',
    [name],
  );
}
