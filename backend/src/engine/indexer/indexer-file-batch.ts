/**
 * Indexing batch pipeline — file registration + symbol indexing (BR-18
 * extraction from indexing-engine.ts). SA4E-53/SA4E-78/SA4E-101/SA4E-449 semantics kept.
 */

import * as fs from 'fs';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { DialectHelper } from '../../database/dialect/DialectHelper.js';
import type { AppConfig } from '../config.js';
import type { ScannedFile } from './file-scanner.js';
import type { TreeSitterIndexer } from '../parsers/tree-sitter-indexer.js';
import { isFileUnchanged, indexFileSymbolsRegex } from './index-helper.js';
import { detectModule } from './module-helper.js';
import type { ProgressPhase } from './types.js';
import { ChecksumService } from './checksum-service.js';
import { FileStatusRepository } from '../../database/repositories/FileStatusRepository.js';
import type pino from 'pino';

export type EmitProgressFn = (
  projectId: string, phase: ProgressPhase, current: number, total: number,
  currentFile?: string, skipped?: number,
) => void;

export interface FileBatchCtx {
  adapter: DatabaseAdapter;
  dialect: DialectHelper;
  config: AppConfig;
  logger: pino.Logger;
  treeSitterIndexer: TreeSitterIndexer | null;
  treeSitterReady: boolean;
  emitProgress: EmitProgressFn;
}

/** Result of indexing a single file. */
interface FileIndexResult {
  relativePath: string;
  success: boolean;
  error?: string;
}

/**
 * Register files into DB and collect those needing symbol indexing.
 * SA4E-53: replaces prepare()+transaction() with runAsync()+transactionAsync().
 * SA4E-78: abort check at batch boundaries. SA4E-101: checksum-based skip.
 * SA4E-449: updates per-file status to INDEXING before processing.
 */
export async function registerFilesForIndex(
  ctx: FileBatchCtx, files: ScannedFile[], projectId: string,
  signal: AbortSignal | undefined, storedChecksums: Map<string, string> | undefined,
  checksumService: ChecksumService | undefined,
  fileStatusRepo?: FileStatusRepository,
): Promise<{ filesToIndex: ScannedFile[]; skippedCount: number }> {
  const { adapter, dialect, emitProgress } = ctx;
  const filesToIndex: ScannedFile[] = [];
  let skippedCount = 0;
  const BATCH = 200;
  const insertSql = adapter.getEngine() === 'sqlite'
    ? `INSERT OR REPLACE INTO files (project_id,path,relative_path,language,module,content_hash,size_bytes,line_count,last_indexed,file_created_at,file_author,file_version) VALUES (?,?,?,?,?,?,?,?,${dialect.now()},?,?,?)`
    : `INSERT INTO files (project_id,path,relative_path,language,module,content_hash,size_bytes,line_count,last_indexed,file_created_at,file_author,file_version) VALUES (?,?,?,?,?,?,?,?,${dialect.now()},?,?,?) ON CONFLICT (project_id, path) DO UPDATE SET content_hash=EXCLUDED.content_hash, size_bytes=EXCLUDED.size_bytes, line_count=EXCLUDED.line_count, last_indexed=EXCLUDED.last_indexed, file_created_at=EXCLUDED.file_created_at, file_author=EXCLUDED.file_author, file_version=EXCLUDED.file_version`;
  for (let i = 0; i < files.length; i += BATCH) {
    if (signal?.aborted) break; // SA4E-78: cooperative cancellation
    const batch = files.slice(i, i + BATCH);
    await adapter.transactionAsync(async () => {
      for (const file of batch) {
        // SA4E-101: checksum-based skip
        if (storedChecksums && checksumService) {
          try {
            const content = fs.readFileSync(file.absolutePath);
            const checksum = checksumService.computeChecksum(content);
            if (storedChecksums.get(file.relativePath) === checksum) {
              skippedCount++;
              continue;
            }
          } catch {
            // fall through to normal check
          }
        }
        if (await isFileUnchanged(adapter, file, projectId)) { skippedCount++; continue; }
        filesToIndex.push(file);
        await adapter.runAsync(insertSql, [
          projectId, file.absolutePath, file.relativePath, file.language,
          detectModule(file.relativePath), file.contentHash, file.sizeBytes, file.lineCount,
          file.fileCreatedAt ?? null, file.fileAuthor ?? null, file.fileVersion ?? null,
        ]);
      }
    });
    const lastFile = batch[batch.length - 1]?.relativePath || '';
    emitProgress(projectId, 'indexing', Math.min(i + BATCH, files.length), files.length, lastFile, skippedCount);
    await new Promise<void>(resolve => setImmediate(resolve));
  }
  return { filesToIndex, skippedCount };
}

/**
 * Index file symbols using tree-sitter or regex fallback.
 * SA4E-449: Updates per-file status to INDEXING before processing,
 * then to INDEXED (with temp file cleanup) or FAILED after processing.
 */
export async function indexFileSymbolsTreeSitter(
  ctx: FileBatchCtx, filesToIndex: ScannedFile[], projectId: string, signal?: AbortSignal,
  fileStatusRepo?: FileStatusRepository, userId?: string,
): Promise<{ treeSitterCount: number; regexCount: number }> {
  let treeSitterCount = 0;
  let regexCount = 0;
  const results = new Map<string, FileIndexResult>();

  for (let i = 0; i < filesToIndex.length; i += 50) {
    if (signal?.aborted) break; // SA4E-78: cooperative cancellation
    const batch = filesToIndex.slice(i, i + 50).map(f => ({ absolutePath: f.absolutePath, relativePath: f.relativePath }));

    // SA4E-449: Update status to INDEXING for this batch
    if (fileStatusRepo) {
      for (const file of batch) {
        await fileStatusRepo.updateStatus(projectId, file.relativePath, 'INDEXING');
      }
    }

    for (const result of await ctx.treeSitterIndexer!.indexFiles(batch, projectId)) {
      const success = result.parseErrors === 0;
      results.set(result.filePath, {
        relativePath: result.filePath,
        success,
        error: success ? undefined : `${result.parseErrors} parse error(s)`,
      });
      if (result.method === 'tree-sitter') treeSitterCount++; else regexCount++;
    }

    // SA4E-449: Update status based on results
    if (fileStatusRepo) {
      for (const file of batch) {
        const result = results.get(file.relativePath);
        if (result?.success) {
          await fileStatusRepo.updateStatus(projectId, file.relativePath, 'INDEXED', {
            indexed_at: new Date(),
            deleteTempFile: true,
          });
        } else {
          await fileStatusRepo.updateStatus(projectId, file.relativePath, 'FAILED', {
            attempts: { increment: 1 },
            last_error: result?.error || 'Unknown indexing error',
          });
        }
      }
    }
  }
  return { treeSitterCount, regexCount };
}

/**
 * SA4E-53: replaced prepare()+transaction() with transactionAsync()+runAsync().
 * SA4E-78: abort check at batch boundaries.
 * SA4E-449: Updates per-file status to INDEXING/INDEXED/FAILED.
 */
export async function indexFileSymbolsRegexFallback(
  ctx: FileBatchCtx, filesToIndex: ScannedFile[], projectId: string, signal?: AbortSignal,
  fileStatusRepo?: FileStatusRepository,
): Promise<{ treeSitterCount: number; regexCount: number }> {
  ctx.logger.error('[indexer] Tree-sitter not available, using regex extraction');
  let regexCount = 0;
  const BATCH = 25;
  const results = new Map<string, FileIndexResult>();

  for (let i = 0; i < filesToIndex.length; i += BATCH) {
    if (signal?.aborted) break; // SA4E-78: cooperative cancellation
    const batch = filesToIndex.slice(i, i + BATCH);

    // SA4E-449: Update status to INDEXING for this batch
    if (fileStatusRepo) {
      for (const file of batch) {
        await fileStatusRepo.updateStatus(projectId, file.relativePath, 'INDEXING');
      }
    }

    await ctx.adapter.transactionAsync(async () => {
      for (const file of batch) {
        const fileRow = await ctx.adapter.getAsync<{ id: number }>(
          'SELECT id FROM files WHERE relative_path = ? AND project_id = ?',
          [file.relativePath, projectId],
        );
        if (!fileRow) {
          results.set(file.relativePath, { relativePath: file.relativePath, success: false, error: 'File row not found' });
          continue;
        }
        await ctx.adapter.runAsync('DELETE FROM symbols WHERE file_id = ?', [fileRow.id]);
        const result = await indexFileSymbolsRegex(file, fileRow.id, projectId, ctx.adapter, ctx.logger);
        results.set(file.relativePath, { relativePath: file.relativePath, success: true });
        regexCount++;
      }
    });

    // SA4E-449: Update status based on results
    if (fileStatusRepo) {
      for (const file of batch) {
        const result = results.get(file.relativePath);
        if (result?.success) {
          await fileStatusRepo.updateStatus(projectId, file.relativePath, 'INDEXED', {
            indexed_at: new Date(),
            deleteTempFile: true,
          });
        } else {
          await fileStatusRepo.updateStatus(projectId, file.relativePath, 'FAILED', {
            attempts: { increment: 1 },
            last_error: result?.error || 'Regex indexing failed',
          });
        }
      }
    }

    await new Promise<void>(resolve => setImmediate(resolve));
  }
  return { treeSitterCount: 0, regexCount };
}