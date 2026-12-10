/**
 * Indexing batch pipeline — symbol indexing + per-run orchestration (BR-18
 * extraction from indexing-engine.ts). File registration lives in
 * indexer-file-register.ts. SA4E-53/SA4E-78/SA4E-101/SA4E-449 semantics kept.
 */

import * as fs from 'fs';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { DialectHelper } from '../../database/dialect/DialectHelper.js';
import type { AppConfig } from '../config.js';
import type { ScannedFile } from './file-scanner.js';
import type { TreeSitterIndexer } from '../parsers/tree-sitter-indexer.js';
import { indexFileSymbolsRegex } from './index-helper.js';
import type { ProgressPhase } from './types.js';
import { ChecksumService } from './checksum-service.js';
import { FileStatusRepository } from '../../database/repositories/FileStatusRepository.js';
import type pino from 'pino';
import { registerFilesForIndex } from './indexer-file-register.js';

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
 * SA4E-53/78/101/449: batch register + symbol indexing + checksum upsert/cleanup.
 * Extracted from IndexingEngine.indexFiles (BR-18 file-size split).
 */
export async function runFileIndexingBatch(
  ctx: FileBatchCtx, files: ScannedFile[], projectId: string, signal?: AbortSignal,
  userId?: string, checksumService?: ChecksumService, storedChecksums?: Map<string, string>,
  fileStatusRepo?: FileStatusRepository,
): Promise<{ skippedCount: number }> {
  const { filesToIndex, skippedCount } = await registerFilesForIndex(ctx, files, projectId, signal, storedChecksums, checksumService, fileStatusRepo);
  if (signal?.aborted) return { skippedCount };
  const counts = ctx.treeSitterReady && ctx.treeSitterIndexer
    ? await indexFileSymbolsTreeSitter(ctx, filesToIndex, projectId, signal, fileStatusRepo, userId)
    : await indexFileSymbolsRegexFallback(ctx, filesToIndex, projectId, signal, fileStatusRepo);
  ctx.logger.error(`[indexer] Indexed ${counts.treeSitterCount} files via tree-sitter, ${counts.regexCount} via regex fallback, ${skippedCount} unchanged`);
  // SA4E-101: upsert checksums for processed files and cleanup deleted
  if (userId && checksumService) {
    const currentPaths = files.map(f => f.relativePath);
    // Upsert checksums for files that were indexed
    await Promise.allSettled(filesToIndex.map(async (file) => {
      try {
        const content = fs.readFileSync(file.absolutePath);
        const checksum = checksumService.computeChecksum(content);
        await checksumService.upsert(userId, projectId, file.relativePath, checksum);
      } catch {
        // non-fatal
      }
    }));
    // Cleanup checksums for files no longer present
    await checksumService.cleanupDeleted(userId, projectId, currentPaths).catch(() => undefined);
  }
  return { skippedCount };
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
