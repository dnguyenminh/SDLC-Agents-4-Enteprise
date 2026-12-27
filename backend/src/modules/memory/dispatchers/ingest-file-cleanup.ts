/**
 * The stale-data cleanup of a re-ingested file.
 *
 * Graph nodes are removed BEFORE entries (while the IDs still exist); the
 * `pending_tasks` rows are removed BEFORE the entries because
 * `pending_tasks.entry_id` has no ON DELETE CASCADE (a re-ingest would
 * otherwise fail with SQLITE_CONSTRAINT_FOREIGNKEY).
 */
import type { MemoryEngine } from '../engine/core.js';
import type { ScopeContext } from '../models.js';
import { buildIngestFileDeleteClause, buildIngestFileStaleTaskDeleteClause } from '../IsolationLayer.js';
import { deleteStaleGraphNodes } from './graph-node-cleanup.js';
import { logger } from './crud-shared.js';

/** Delete the stale KB entries + the graph nodes + the pending tasks of a file. */
export async function deleteStaleIngestFileData(
  engine: MemoryEngine, scopeCtx: ScopeContext | undefined, filePath: string,
): Promise<void> {
  if (scopeCtx) {
    const { clause, params } = buildIngestFileDeleteClause(scopeCtx as never, filePath);
    await deleteStaleGraphNodes(engine, filePath, (scopeCtx as { projectId?: string }).projectId ?? '');
    try {
      const staleTasks = buildIngestFileStaleTaskDeleteClause(scopeCtx as never, filePath);
      await engine.getAdapter().runAsync(staleTasks.clause, staleTasks.params);
    } catch (err) { logger.debug({ err }, '[ingest-file] Failed to delete stale pending tasks (non-fatal)'); }
    await engine.getAdapter().runAsync(clause, params);
    return;
  }
  await deleteStaleGraphNodes(engine, filePath, null);
  try {
    const staleTasks = buildIngestFileStaleTaskDeleteClause(undefined, filePath);
    await engine.getAdapter().runAsync(staleTasks.clause, staleTasks.params);
  } catch (err) { logger.debug({ err }, '[ingest-file] Failed to delete stale pending tasks (non-fatal)'); }
  await engine.getAdapter().runAsync('DELETE FROM knowledge_entries WHERE source = ?', [filePath]);
}
