/**
 * Full-text fallback for Tier-B files (xml / sql / properties / yml / ...).
 * Split out of tree-sitter-indexer.ts so every module stays within the repo
 * size gate (≤ 200 lines/file, ≤ 20 logical SLOC per function).
 */

import * as fs from 'fs';
import * as path from 'path';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { IndexResult } from './types.js';
import pino from 'pino';

const logger = pino({ name: 'tree-sitter-indexer' });

/** Empty index result used for degraded / failed files. */
export function emptyResult(
  relativePath: string, duration: number, method: IndexResult['method'],
): IndexResult {
  return {
    filePath: relativePath, symbolCount: 0, relationshipCount: 0,
    parseErrors: 1, duration, method, dependencies: [],
  };
}

/** Store the Tier-B file node (SA4E-261). */
async function storeFileSymbol(
  adapter: DatabaseAdapter, fileId: number, relativePath: string, projectId: string, ext: string,
): Promise<void> {
  const fileName = path.basename(relativePath);
  const insertSymSql = 'INSERT OR REPLACE INTO symbols (project_id, file_id, name, kind, signature, start_line, end_line, parent_symbol, visibility, doc_comment) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
  await adapter.runAsync(insertSymSql, [
    projectId, fileId, fileName, 'file', ext, 1, 1, null, null, null
  ]);
}

/** Store the full text of a Tier-B file in knowledge_entries (SA4E-261). */
async function storeFullText(
  adapter: DatabaseAdapter, content: string, relativePath: string, projectId: string, ext: string,
): Promise<void> {
  await adapter.runAsync(
    `INSERT INTO knowledge_entries (content, summary, type, tier, scope, project_id, source, tags)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(source, project_id) DO UPDATE SET content = excluded.content, summary = excluded.summary, updated_at = CURRENT_TIMESTAMP`,
    [content, relativePath, 'CONTEXT', 'WORKING', 'PROJECT', projectId, relativePath, `code,source,${ext}`]
  );
}

/** Index a Tier-B file through the full-text fallback path. */
export async function fullTextFallback(
  adapter: DatabaseAdapter, filePath: string, relativePath: string,
  projectId: string, startTime: number, source?: string,
): Promise<IndexResult> {
  try {
    const ext = path.extname(filePath).toLowerCase().slice(1);
    const content = source ?? fs.readFileSync(filePath, 'utf-8');
    await storeFullText(adapter, content, relativePath, projectId, ext);
    const fileRow = await adapter.getAsync<{ id: number }>(
      'SELECT id FROM files WHERE relative_path = ? AND project_id = ?',
      [relativePath, projectId]
    );
    if (fileRow?.id) await storeFileSymbol(adapter, fileRow.id, relativePath, projectId, ext);
    return { filePath: relativePath, symbolCount: 1, relationshipCount: 0, parseErrors: 0, duration: Date.now() - startTime, method: 'regex-fallback', dependencies: [] };
  } catch (err) {
    logger.warn({ err, relativePath }, '[tree-sitter-indexer] full-text fallback failed');
    return emptyResult(relativePath, Date.now() - startTime, 'regex-fallback');
  }
}
