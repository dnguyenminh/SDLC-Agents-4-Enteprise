/**
 * SA4E-445 — per-session index of worker findings stored in the KB.
 *
 * File: {workspace}/.pi/sessions/{sessionId}/worker-findings-index.json.
 * Holds only KB ids + metadata (never the findings text) so the parent can
 * list what exists, recall selectively, and purge exactly its own entries.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { logger } from '../../logger.js';
import {
  WorkerFindingsIndexFileSchema,
  type WorkerFindingIndexEntry,
} from './worker-findings-types.js';

/** Absolute path of a session's index file. */
function indexPath(workspaceRoot: string, sessionId: string): string {
  return path.join(workspaceRoot, '.code-intel', 'sessions', sessionId, 'worker-findings-index.json');
}

/**
 * Read a session's findings index.
 * @returns Entries in ingest order; [] when absent. A corrupt file is logged and treated as empty.
 */
export function readWorkerFindingsIndex(sessionId: string, workspaceRoot: string): WorkerFindingIndexEntry[] {
  if (!sessionId || !workspaceRoot) return [];
  const file = indexPath(workspaceRoot, sessionId);
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = WorkerFindingsIndexFileSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    if (parsed.success) return parsed.data.entries;
    logger.warn('[WorkerFindingsIndex] invalid index file ignored', { file, error: parsed.error.message });
  } catch (err) {
    logger.warn('[WorkerFindingsIndex] unreadable index file ignored', { file, error: String(err) });
  }
  return [];
}

/**
 * Append one entry to a session's findings index.
 * @throws Error when the index cannot be written (caller reports the gap)
 */
export function appendWorkerFindingsIndex(
  sessionId: string,
  workspaceRoot: string,
  entry: WorkerFindingIndexEntry,
): void {
  if (!sessionId || !workspaceRoot) throw new Error('worker findings index requires sessionId and workspaceRoot');
  const file = indexPath(workspaceRoot, sessionId);
  const entries = [...readWorkerFindingsIndex(sessionId, workspaceRoot), entry];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ entries }, null, 2), 'utf8');
}

/**
 * The KB ids recorded for a session (the two-way claim-check purge).
 *
 * SA4E-445 Z5: the set is the union of
 *   - `e.kbId` — the REPLY id (it IS the findings entry id),
 *   - `e.taskKbId` — the OUTBOUND task brief of the worker,
 *   - `extraTaskKbIds` — the task briefs of the workers that died before they
 *     could write an index row (they only live in the AgentRunRegistry).
 *
 * There is NO separate `replyKbId` term: the reply id IS `e.kbId`, adding one
 * would purge the same entry twice.
 */
export function indexedKbIds(sessionId: string, workspaceRoot: string, extraTaskKbIds: readonly number[] = []): number[] {
  const ids = new Set<number>();
  for (const e of readWorkerFindingsIndex(sessionId, workspaceRoot)) {
    if (e.kbId !== null) ids.add(e.kbId);
    if (typeof e.taskKbId === 'number') ids.add(e.taskKbId);
  }
  for (const id of extraTaskKbIds) ids.add(id);
  return [...ids];
}
