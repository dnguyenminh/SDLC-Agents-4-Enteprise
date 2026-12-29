/**
 * SA4E-445 — per-session index of compacted context chunks stored in the KB.
 *
 * File: {workspace}/.pi/sessions/{sessionId}/context-history-index.json.
 * Holds only KB ids + metadata (never the chunk text) so the session can
 * recall selectively after auto-compaction.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';
import { logger } from '../../logger.js';

/** One row of the context-history index (pointer to a KB entry). */
export const ContextHistoryIndexEntrySchema = z.object({
  /** KB entry id, or null when the ingest failed (see error). */
  kbId: z.number().int().nullable(),
  /** Chunk ordinal within this compact event (0-based). */
  chunkIndex: z.number().int().min(0),
  /** Number of transcript messages in the chunk. */
  messageCount: z.number().int().min(0),
  /** Stored chunk length (chars). */
  chars: z.number().int().min(0),
  createdAt: z.string(),
  error: z.string().optional(),
});
export type ContextHistoryIndexEntry = z.infer<typeof ContextHistoryIndexEntrySchema>;

/** Persisted index file shape. */
export const ContextHistoryIndexFileSchema = z.object({
  entries: z.array(ContextHistoryIndexEntrySchema),
});

/** Absolute path of a session's index file. */
function indexPath(workspaceRoot: string, sessionId: string): string {
  return path.join(workspaceRoot, '.code-intel', 'sessions', sessionId, 'context-history-index.json');
}

/**
 * Read a session's compacted-context index.
 * @returns Entries in ingest order; [] when absent. Corrupt file → [].
 */
export function readContextHistoryIndex(sessionId: string, workspaceRoot: string): ContextHistoryIndexEntry[] {
  if (!sessionId || !workspaceRoot) return [];
  const file = indexPath(workspaceRoot, sessionId);
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = ContextHistoryIndexFileSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    if (parsed.success) return parsed.data.entries;
    logger.warn('[ContextHistoryIndex] invalid index file ignored', { file, error: parsed.error.message });
  } catch (err) {
    logger.warn('[ContextHistoryIndex] unreadable index file ignored', { file, error: String(err) });
  }
  return [];
}

/**
 * Replace a session's compacted-context index (one call per compact event).
 * @throws Error when the index cannot be written (caller reports the gap)
 */
export function writeContextHistoryIndex(
  sessionId: string,
  workspaceRoot: string,
  entries: readonly ContextHistoryIndexEntry[],
): void {
  if (!sessionId || !workspaceRoot) throw new Error('context-history index requires sessionId and workspaceRoot');
  const file = indexPath(workspaceRoot, sessionId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ entries }, null, 2), 'utf8');
}

/** KB ids recorded for a session (failed ingests excluded). */
export function contextHistoryKbIds(sessionId: string, workspaceRoot: string): number[] {
  return readContextHistoryIndex(sessionId, workspaceRoot)
    .map((e) => e.kbId)
    .filter((id): id is number => id !== null);
}
