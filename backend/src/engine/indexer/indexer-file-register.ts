/**
 * Indexing registration phase — bulk file registration with checksum-based
 * skip (BR-18 file-size extraction from indexer-file-batch.ts).
 * SA4E-53/SA4E-78/SA4E-101 semantics kept.
 */

import * as fs from 'fs';
import type { ScannedFile } from './file-scanner.js';
import { isFileUnchanged } from './index-helper.js';
import { detectModule } from './module-helper.js';
import { ChecksumService } from './checksum-service.js';
import type { FileStatusRepository } from '../../database/repositories/FileStatusRepository.js';
import type { FileBatchCtx } from './indexer-file-batch.js';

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
