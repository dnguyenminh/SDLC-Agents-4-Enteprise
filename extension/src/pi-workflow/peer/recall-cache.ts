/**
 * SA4E-445 D8 — recall cache (stability + speed).
 *
 * UAT (2026-11-26): 17 recalls cost 533 s (avg 31 s, max 99 s) and the SAME
 * entry was answered differently depending on `maxChars` — the selector LLM
 * re-interpreted the worker output on every call, so the coordinator saw two
 * different stories about one finding (one of them contradicting itself).
 *
 * Two bounded caches:
 *  - the KB BODY per (workspace, session, entry) — `mem_get` is the expensive
 *    round trip,
 *  - the SELECTION per (workspace, session, entry, question) — the same
 *    question always gets the same answer, independent of the char budget.
 *
 * ROOT CAUSE of the first (broken) implementation: the key was only
 * (sessionId, kbId) in a PROCESS-GLOBAL map. Two different entries that
 * share a session id and an id (a re-created KB, a second workspace, a
 * restarted backend) got each other's body — the coordinator then read
 * findings that belonged to a DIFFERENT entry (and a KB outage was masked by
 * a stale cache hit). The cache is therefore scoped by
 * (KB port instance, workspace root, session id, entry id).
 */
import { debugLog } from '../../debug-logger.js';

/** How long a cached body/selection stays valid. */
const TTL_MS = 5 * 60 * 1000;
/** Bounded cache size per port (oldest entries are dropped when exceeded). */
const MAX_ENTRIES = 64;
/** Bounded number of cached KB ports (the extension has one in production). */
const MAX_PORTS = 8;

interface CacheEntry { at: number; value: string }
interface PortCache { bodies: Map<string, CacheEntry>; selections: Map<string, CacheEntry> }

/** One cache per KB port instance (a new port ⇒ a fresh cache). */
const portCaches = new Map<object, PortCache>();

/** The cache of one KB port (created on demand, FIFO-bounded). */
function cacheFor(port: object): PortCache {
  const hit = portCaches.get(port);
  if (hit) return hit;
  if (portCaches.size >= MAX_PORTS) {
    const oldest = portCaches.keys().next().value as object | undefined;
    if (oldest !== undefined) portCaches.delete(oldest);
  }
  const fresh: PortCache = { bodies: new Map(), selections: new Map() };
  portCaches.set(port, fresh);
  return fresh;
}

/** Read a live entry (expired entries are dropped on read). */
function read<T extends CacheEntry>(cache: Map<string, T>, key: string): string | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > TTL_MS) { cache.delete(key); return undefined; }
  return hit.value;
}

/** Write a live entry (bounded FIFO eviction). */
function write(cache: Map<string, CacheEntry>, key: string, value: string): void {
  if (cache.size >= MAX_ENTRIES) {
    const oldest = cache.keys().next().value as string | undefined;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), value });
}

/** Cache key of the stored KB body of one entry. */
export function bodyKey(workspaceRoot: string, sessionId: string, kbId: number): string {
  return `${workspaceRoot}\u0000${sessionId}\u0000${kbId}`;
}

/** Cache key of the LLM selection for one (entry, question) pair. */
export function selectionKey(workspaceRoot: string, sessionId: string, kbId: number, query: string): string {
  return `${bodyKey(workspaceRoot, sessionId, kbId)}\u0000${query.trim().replace(/\s+/g, ' ').toLowerCase()}`;
}

/** Cached KB body (undefined when it must be fetched again). */
export function getCachedBody(port: object, key: string): string | undefined {
  return read(cacheFor(port).bodies, key);
}

/** Cache a KB body. */
export function setCachedBody(port: object, key: string, body: string): void {
  write(cacheFor(port).bodies, key, body);
}

/** Cached selection (undefined when the selector must run again). */
export function getCachedSelection(port: object, key: string): string | undefined {
  return read(cacheFor(port).selections, key);
}

/** Cache a selection. */
export function setCachedSelection(port: object, key: string, picked: string): void {
  write(cacheFor(port).selections, key, picked);
}

/**
 * Run the selector LLM with a hard timeout.
 *
 * On expiry the deterministic excerpt is used — a slow model must never block
 * the coordinator for minutes (UAT: one recall took 99 s).
 */
export async function withLlmTimeout<T>(work: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return work;
  let timer: NodeJS.Timeout | undefined;
  const guard = new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      debugLog(`[WorkerFindingsRecall] selector LLM exceeded ${timeoutMs}ms — deterministic excerpt used`);
      resolve(fallback);
    }, timeoutMs);
    if (timer.unref) timer.unref();
  });
  try {
    return await Promise.race([work, guard]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Effective selector-LLM budget (env override; 0 = no timeout). */
export function recallLlmTimeoutMs(): number {
  const raw = Number(process.env.SDLC_RECALL_LLM_TIMEOUT_MS ?? 20_000);
  return Number.isFinite(raw) && raw >= 0 ? raw : 20_000;
}

/** Test hook — drop every cached body/selection. */
export function resetRecallCache(): void {
  portCaches.clear();
  timedOutSessions.clear();
}

/** SA4E-445 X2: sessions whose selector LLM already timed out (skip the 20 s wait). */
const timedOutSessions = new Set<string>();

/** Mark a session's selector LLM as timed out (skip further LLM calls). */
export function markRecallLlmTimedOut(workspaceRoot: string, sessionId: string): void {
  timedOutSessions.add(`${workspaceRoot}\u0000${sessionId}`);
}

/** True when this session's selector LLM already timed out. */
export function isRecallLlmTimedOut(workspaceRoot: string, sessionId: string): boolean {
  return timedOutSessions.has(`${workspaceRoot}\u0000${sessionId}`);
}
