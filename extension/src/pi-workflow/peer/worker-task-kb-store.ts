/**
 * SA4E-445 Z5 — the CLAIM-CHECK store of the delegated task briefs.
 *
 * The full brief never travels through the LLM context: the HOST stores it in
 * the KB (type `WORKER_TASK` — hidden from normal `mem_search`) + on disk and
 * passes only the POINTER (`taskKbId` / `localTaskPath`) through the bus.
 *
 * The child tab hydrates the brief ITSELF before its first model call:
 *   RAM cache (0 ms) → local disk → `mem_get` (KB) → the wire message.
 * The brief therefore survives `evictToolResultsByScore` on a 16K window.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { logger } from '../../logger.js';
import { tryWorkerFindingsKb, type WorkerFindingsKbPort } from './worker-findings-kb-port.js';
import { extractText } from '../../pi-agent/context-retrieval/search-provider.js';
import { WORKER_TASK_KB_TYPE, type SubagentTaskRef } from './models/claim-check-envelope.js';

/** The RAM cache of the briefs (keyed by the child tab id). */
const cache = new Map<string, string>();

/** SA4E-445 X3: retry a transient KB ingest failure (fetch failed / ECONNRESET). */
const INGEST_RETRY_DELAYS_MS = [500, 1500, 3000];

/** The metadata of one delegated task brief. */
export interface WorkerTaskMeta {
  parentTabId: string;
  workerTabId: string;
  role: string;
  scope: string;
  round: number;
}

/** The absolute path of the local copy of one task brief. */
export function workerTaskPath(workspaceRoot: string, parentTabId: string, workerTabId: string, round = 1): string {
  const tab8 = (workerTabId || 'unknown').slice(0, 8);
  return path.join(workspaceRoot, '.code-intel', 'sessions', parentTabId, 'tasks', `${tab8}-r${round}.md`);
}

/** The KB `source` of one task brief (one entry per child tab + round). */
export function workerTaskSource(meta: WorkerTaskMeta): string {
  const tab8 = (meta.workerTabId || 'unknown').slice(0, 8);
  return `worker-tasks/${meta.parentTabId}/r${meta.round}/${meta.role}/${tab8}`;
}

/** Write the local copy of the brief (the KB-outage fallback). */
function writeLocalCopy(meta: WorkerTaskMeta, workspaceRoot: string, briefText: string): string | undefined {
  if (!workspaceRoot || !meta.parentTabId || !meta.workerTabId) return undefined;
  try {
    const file = workerTaskPath(workspaceRoot, meta.parentTabId, meta.workerTabId, meta.round);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, briefText, 'utf8');
    return file;
  } catch (err) {
    logger.warn('[WorkerTaskKb] local copy failed', { error: String(err) });
    return undefined;
  }
}

/** The `mem_ingest` arguments of one task brief. */
function ingestArgs(meta: WorkerTaskMeta, briefText: string): Record<string, unknown> {
  return {
    content: briefText,
    summary: `Worker task brief — ${meta.role} — ${meta.scope} (round ${meta.round})`,
    type: WORKER_TASK_KB_TYPE,
    scope: 'PROJECT',
    source: workerTaskSource(meta),
    tags: ['worker-tasks', meta.role, `round-${meta.round}`, `tab:${meta.workerTabId}`].join(','),
    agent_name: meta.role,
  };
}

/** Extract the new entry id from `mem_ingest`'s answer. */
function parseIngestedId(result: string): number {
  const match = /id=(\d+)/.exec(extractText(result) ?? '');
  if (!match) throw new Error(`mem_ingest did not return an id: ${String(result).slice(0, 160)}`);
  return Number(match[1]);
}

/** True when an ingest error is a transient network failure worth retrying. */
function isTransientIngestError(message: string): boolean {
  return /fetch failed|ECONNRESET|ETIMEDOUT|socket hang up|network/i.test(message);
}

/** Ingest one brief into the KB (with the X3 retry). */
async function ingestToKb(meta: WorkerTaskMeta, briefText: string): Promise<number> {
  const kb = tryWorkerFindingsKb();
  if (!kb) throw new Error('Worker task KB is not available (no MCP bridge registered).');
  let lastErr: unknown;
  for (const delay of [0, ...INGEST_RETRY_DELAYS_MS]) {
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    try {
      return parseIngestedId(await kb.callTool('mem_ingest', ingestArgs(meta, briefText)));
    } catch (err) {
      lastErr = err;
      if (!isTransientIngestError((err as Error).message)) throw err;
    }
  }
  throw lastErr;
}

/**
 * Persist ONE task brief (KB + local disk + RAM cache).
 * A KB failure is NOT fatal — the local copy still lets the child hydrate.
 */
export async function ingestWorkerTask(
  meta: WorkerTaskMeta,
  workspaceRoot: string,
  briefText: string,
): Promise<SubagentTaskRef> {
  const text = briefText ?? '';
  const localTaskPath = writeLocalCopy(meta, workspaceRoot, text);
  cache.set(meta.workerTabId, text);
  let taskKbId: number | null = null;
  if (text) {
    try {
      taskKbId = await ingestToKb(meta, text);
    } catch (err) {
      logger.warn('[WorkerTaskKb] KB ingest failed — the local copy is kept', { error: String(err) });
    }
  }
  return { taskKbId, ...(localTaskPath ? { localTaskPath } : {}), chars: text.length };
}

/** The brief from the RAM cache (undefined when it is not cached). */
function fromCache(workerTabId?: string): string | undefined {
  return workerTabId ? cache.get(workerTabId) : undefined;
}

/** The brief from the local disk copy (undefined when it is gone). */
function fromDisk(localTaskPath?: string): string | undefined {
  if (!localTaskPath) return undefined;
  try {
    if (!fs.existsSync(localTaskPath)) return undefined;
    return fs.readFileSync(localTaskPath, 'utf8');
  } catch { return undefined; }
}

/** The brief from the KB (`mem_get`) — undefined when the KB is unavailable. */
async function fromKb(taskKbId: number | null | undefined, kb?: WorkerFindingsKbPort): Promise<string | undefined> {
  if (typeof taskKbId !== 'number') return undefined;
  const port = kb ?? tryWorkerFindingsKb();
  if (!port) return undefined;
  try {
    const text = extractText(await port.callTool('mem_get', { id: taskKbId })) ?? '';
    return text.trim() ? text : undefined;
  } catch { return undefined; }
}

/** The reference the child tab receives on the wire. */
export interface WorkerTaskHydrateRef {
  taskKbId?: number | null;
  localTaskPath?: string;
  workerTabId?: string;
  /** The wire message — the last-resort fallback (fail-open). */
  fallbackMessage?: string;
  kb?: WorkerFindingsKbPort;
}

/**
 * Hydrate the FULL task brief of one worker.
 * @returns '' when the brief is nowhere to be found (fail-open).
 */
export async function hydrateWorkerTask(ref: WorkerTaskHydrateRef): Promise<string> {
  const cached = fromCache(ref.workerTabId);
  if (cached !== undefined) return cached;
  const disk = fromDisk(ref.localTaskPath);
  if (disk !== undefined) {
    if (ref.workerTabId) cache.set(ref.workerTabId, disk);
    return disk;
  }
  const kbText = await fromKb(ref.taskKbId, ref.kb);
  if (kbText !== undefined) return kbText;
  return ref.fallbackMessage ?? '';
}
