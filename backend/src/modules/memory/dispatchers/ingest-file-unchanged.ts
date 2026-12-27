/**
 * Unchanged-file check for `mem_ingest_file` — reuses SHA-256 content hashing
 * so re-running batch doc indexing skips files whose stored content is identical
 * (avoiding redundant delete, re-chunking, and pending_tasks creation).
 */
import { createHash } from 'node:crypto';
import type { MemoryEngine } from '../engine/core.js';
import type { ScopeContext } from '../models.js';
import { protectIngestText } from './ingest-protect.js';

/** Lower-case hex SHA-256 of UTF-8 text. */
export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** True when `knowledge_entries` already stores the exact same content for this `(project_id, source)`. */
export async function isIngestFileUnchanged(
  engine: MemoryEngine,
  scopeCtx: ScopeContext | undefined,
  source: string,
  rawText: string,
): Promise<boolean> {
  const projectId = scopeCtx?.projectId ?? null;
  const rows = projectId
    ? await engine.getAdapter().allAsync<{ content: string }>(
      'SELECT content FROM knowledge_entries WHERE source = ? AND project_id = ? LIMIT 1',
      [source, projectId],
    )
    : await engine.getAdapter().allAsync<{ content: string }>(
      'SELECT content FROM knowledge_entries WHERE source = ? LIMIT 1',
      [source],
    );
  const existing = rows[0]?.content;
  if (typeof existing !== 'string') return false;
  const existingHash = sha256Hex(existing);
  const cleanRaw = rawText.split('\x00').join('');
  if (sha256Hex(cleanRaw) === existingHash) return true;
  const guarded = await protectIngestText(cleanRaw, '', '');
  return sha256Hex(guarded.content) === existingHash;
}
