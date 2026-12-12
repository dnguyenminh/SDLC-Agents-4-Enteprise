/**
 * Prunes F2 legacy index rows (files, symbols, relationships, embeddings,
 * graph_nodes, graph_edges) for files deleted or renamed out of a project.
 * Never touches V6 immutable snapshot tables.
 */
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { ScannedFile } from './file-scanner.js';
import type pino from 'pino';

interface IndexedFileRow {
  id: number;
  path: string;
  relative_path: string;
}

interface OptionalTables {
  relationships: boolean;
  bodyEmbeddings: boolean;
  embeddings: boolean;
  graphEdges: boolean;
  graphNodes: boolean;
}

const SQL_BATCH = 200;

function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

function findStaleFiles(existing: IndexedFileRow[], scanned: ScannedFile[]): IndexedFileRow[] {
  const activeRel = new Set(scanned.map((f) => normalizePath(f.relativePath)));
  const activeAbs = new Set(scanned.map((f) => normalizePath(f.absolutePath)));
  return existing.filter((row) => {
    const rel = normalizePath(row.relative_path);
    return rel ? !activeRel.has(rel) : !activeAbs.has(normalizePath(row.path));
  });
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(',');
}

async function tableExists(adapter: DatabaseAdapter, name: string): Promise<boolean> {
  const sql = adapter.getEngine() === 'sqlite'
    ? `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`
    : `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_name = ?`;
  const row = await adapter.getAsync<{ name: string }>(sql, [name]);
  return row?.name === name;
}

async function probeOptionalTables(adapter: DatabaseAdapter): Promise<OptionalTables> {
  return {
    relationships: await tableExists(adapter, 'relationships'),
    bodyEmbeddings: await tableExists(adapter, 'body_embeddings'),
    embeddings: await tableExists(adapter, 'embeddings'),
    graphEdges: await tableExists(adapter, 'graph_edges'),
    graphNodes: await tableExists(adapter, 'graph_nodes'),
  };
}

async function collectStaleSymbolIds(
  adapter: DatabaseAdapter, projectId: string, fileIds: number[],
): Promise<number[]> {
  const symbolIds: number[] = [];
  for (const batch of chunkArray(fileIds, SQL_BATCH)) {
    const rows = await adapter.allAsync<{ id: number }>(
      `SELECT id FROM symbols WHERE project_id = ? AND file_id IN (${placeholders(batch.length)})`,
      [projectId, ...batch],
    );
    for (const r of rows) symbolIds.push(r.id);
  }
  return symbolIds;
}

async function deleteSymbolDependents(
  adapter: DatabaseAdapter, projectId: string, symbolIds: number[], tables: OptionalTables,
): Promise<void> {
  for (const batch of chunkArray(symbolIds, SQL_BATCH)) {
    const ph = placeholders(batch.length);
    if (tables.relationships) {
      await adapter.runAsync(`DELETE FROM relationships WHERE source_symbol_id IN (${ph})`, batch);
      await adapter.runAsync(`UPDATE relationships SET target_symbol_id = NULL WHERE target_symbol_id IN (${ph})`, batch);
    }
    if (tables.bodyEmbeddings) {
      await adapter.runAsync(`DELETE FROM body_embeddings WHERE project_id = ? AND symbol_id IN (${ph})`, [projectId, ...batch]);
    }
    if (tables.embeddings) {
      await adapter.runAsync(`DELETE FROM embeddings WHERE project_id = ? AND symbol_id IN (${ph})`, [projectId, ...batch]);
    }
  }
}

async function deleteStaleFileRelationships(
  adapter: DatabaseAdapter, projectId: string, staleFiles: IndexedFileRow[],
): Promise<void> {
  const relPaths = staleFiles.map((f) => normalizePath(f.relative_path)).filter(Boolean);
  for (const batch of chunkArray(relPaths, SQL_BATCH)) {
    await adapter.runAsync(
      `DELETE FROM relationships WHERE project_id = ? AND file_path IN (${placeholders(batch.length)})`,
      [projectId, ...batch],
    );
  }
}

async function deleteFileDependents(
  adapter: DatabaseAdapter, projectId: string, staleFiles: IndexedFileRow[], tables: OptionalTables,
): Promise<void> {
  if (tables.relationships) await deleteStaleFileRelationships(adapter, projectId, staleFiles);
  for (const batch of chunkArray(staleFiles.map((f) => f.id), SQL_BATCH)) {
    const ph = placeholders(batch.length);
    if (tables.embeddings) {
      await adapter.runAsync(`DELETE FROM embeddings WHERE project_id = ? AND file_id IN (${ph})`, [projectId, ...batch]);
    }
    await adapter.runAsync(`DELETE FROM symbols WHERE project_id = ? AND file_id IN (${ph})`, [projectId, ...batch]);
    await adapter.runAsync(`DELETE FROM files WHERE project_id = ? AND id IN (${ph})`, [projectId, ...batch]);
  }
}

async function deleteGraphArtifacts(
  adapter: DatabaseAdapter, projectId: string, symbolIds: number[], tables: OptionalTables,
): Promise<void> {
  if (symbolIds.length === 0 || (!tables.graphEdges && !tables.graphNodes)) return;
  for (const batch of chunkArray(symbolIds, SQL_BATCH)) {
    const ph = placeholders(batch.length);
    const keys = batch.map((id) => `code:${id}`);
    if (tables.graphEdges) {
      await adapter.runAsync(`DELETE FROM graph_edges WHERE source IN (${ph}) OR target IN (${ph})`, [...keys, ...keys]);
    }
    if (tables.graphNodes) {
      await adapter.runAsync(`DELETE FROM graph_nodes WHERE project_id = ? AND entry_id IN (${ph})`, [projectId, ...keys]);
    }
  }
}

export async function pruneDeletedFiles(
  adapter: DatabaseAdapter, projectId: string, scannedFiles: ScannedFile[], logger: pino.Logger,
): Promise<number> {
  const existing = await adapter.allAsync<IndexedFileRow>(
    'SELECT id, path, relative_path FROM files WHERE project_id = ?',
    [projectId],
  );
  const staleFiles = findStaleFiles(existing, scannedFiles);
  if (staleFiles.length === 0) return 0;
  const tables = await probeOptionalTables(adapter);
  const staleSymbolIds = await collectStaleSymbolIds(adapter, projectId, staleFiles.map((f) => f.id));
  await adapter.transactionAsync(async () => {
    if (staleSymbolIds.length > 0) await deleteSymbolDependents(adapter, projectId, staleSymbolIds, tables);
    await deleteFileDependents(adapter, projectId, staleFiles, tables);
  });
  await deleteGraphArtifacts(adapter, projectId, staleSymbolIds, tables);
  logger.info({ projectId, prunedFiles: staleFiles.length, prunedSymbols: staleSymbolIds.length }, '[indexer] Pruned stale files');
  return staleFiles.length;
}

/** Prune F2 rows for a single deleted relative path (never touches V6 snapshots). */
export async function pruneFileByRelativePath(
  adapter: DatabaseAdapter, projectId: string, relativePath: string, logger: pino.Logger,
): Promise<number> {
  const rel = normalizePath(relativePath);
  const staleFiles = await adapter.allAsync<IndexedFileRow>(
    'SELECT id, path, relative_path FROM files WHERE project_id = ? AND relative_path = ?',
    [projectId, rel],
  );
  if (staleFiles.length === 0) return 0;
  const tables = await probeOptionalTables(adapter);
  const staleSymbolIds = await collectStaleSymbolIds(adapter, projectId, staleFiles.map((f) => f.id));
  await adapter.transactionAsync(async () => {
    if (staleSymbolIds.length > 0) await deleteSymbolDependents(adapter, projectId, staleSymbolIds, tables);
    await deleteFileDependents(adapter, projectId, staleFiles, tables);
  });
  await deleteGraphArtifacts(adapter, projectId, staleSymbolIds, tables);
  logger.info({ projectId, relativePath: rel, prunedSymbols: staleSymbolIds.length }, '[indexer] Pruned deleted file');
  return staleFiles.length;
}
