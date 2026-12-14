/**
 * Session-host registry — the ONE home of the per-tab host cache (SA4E-334/336,
 * SA4E-370 S3). Cached per workspaceRoot+tabId; 30s ensure timeout so turns
 * never hang. Per-tab isolation: each tab gets its own AgentSession with
 * independent history, token accounting, and compaction (BR-05, F01).
 */
import { createHost } from './create-host.js';
import type { EngineSessionPin, SessionHost, SessionHostOptions } from './types.js';

const hosts = new Map<string, Promise<SessionHost>>();

/** Composite registry key: workspaceRoot + tabId (never "default"). */
export function sessionKey(workspaceRoot: string, tabId: string): string {
  return `${workspaceRoot}+${tabId}`;
}

/** Rejects tabId="default" — every tab must have a real identifier (BR-S3-02, TC-409). */
function validateTabId(tabId: string): void {
  if (!tabId || tabId === "default") {
    throw new Error(`PI_INVALID_TAB_ID: tabId must not be "default" or empty, got: '${tabId}'`);
  }
}

/** Cached per workspaceRoot+tabId; 60s ensure timeout so turns never hang.
 *  SA4E-445: 30s was too tight for 2-3 concurrent peer workers on a 16K
 *  local model (session creation + model load) → PI_SESSION_TIMEOUT → PEER_007. */
export function ensureSessionHost(opts: SessionHostOptions & { tabId: string }): Promise<SessionHost> {
  validateTabId(opts.tabId);
  const key = sessionKey(opts.workspaceRoot || '(default)', opts.tabId);
  const hit = hosts.get(key);
  if (hit) return hit;
  const job = Promise.race([
    createHost(opts),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('PI_SESSION_TIMEOUT: AgentSession ensure >60s')), 60_000)
    ),
  ]);
  hosts.set(key, job);
  job.catch(() => {
    if (hosts.get(key) === job) hosts.delete(key);
  });
  return job;
}

/** Evict a cached session host for a tab (used on agent switch / tab close / context recovery). */
export function evictSessionHost(workspaceRoot: string, tabId?: string): void {
  if (tabId === undefined) {
    const actualTabId = workspaceRoot;
    validateTabId(actualTabId);
    for (const k of hosts.keys()) {
      if (k.endsWith(`+${actualTabId}`)) {
        hosts.delete(k);
      }
    }
    hosts.delete(sessionKey('(default)', actualTabId));
    return;
  }
  validateTabId(tabId);
  const key = sessionKey(workspaceRoot || '(default)', tabId);
  hosts.delete(key);
}

/**
 * SA4E-454 m3 Bug #6: read a tab's CACHED host WITHOUT creating one
 * (the `/compact` command compacts the live session of the open tab only).
 */
export async function getSessionHost(workspaceRoot: string, tabId: string): Promise<SessionHost | undefined> {
  if (!tabId || tabId === 'default') return undefined;
  const hit = hosts.get(sessionKey(workspaceRoot || '(default)', tabId));
  if (!hit) return undefined;
  try {
    return await hit;
  } catch {
    return undefined;
  }
}

/**
 * Abort the in-flight turn of a tab's cached host (user cancel / timeout).
 * No-op when the tab has no host yet or the host is idle. Best-effort: never
 * throws — cancel must not surface errors for a turn that already settled.
 */
export async function abortSessionHost(workspaceRoot: string, tabId: string): Promise<boolean> {
  validateTabId(tabId);
  const hit = hosts.get(sessionKey(workspaceRoot || '(default)', tabId));
  if (!hit) return false;
  try {
    const host = await hit;
    await host.abort();
    return true;
  } catch {
    return false;
  }
}

/**
 * SA4E-445 coordinator gate: shrink/restore the ACTIVE tool set of a tab's
 * cached host while it awaits its spawned children. Best-effort: a tab with no
 * host yet (or an older host without the method) is a no-op.
 */
export async function setSessionHostToolGate(
  workspaceRoot: string,
  tabId: string,
  closed: boolean,
): Promise<boolean> {
  if (!tabId || tabId === 'default') return false;
  const hit = hosts.get(sessionKey(workspaceRoot || '(default)', tabId));
  if (!hit) return false;
  try {
    (await hit).setCoordinatorGate?.(closed);
    return true;
  } catch {
    return false;
  }
}

/** Inspect a cached host's pinned engine session without creating a new host. */
export async function getSessionHostEnginePin(workspaceRoot: string, tabId: string): Promise<EngineSessionPin | undefined> {
  if (!tabId || tabId === 'default') return undefined;
  const hit = hosts.get(sessionKey(workspaceRoot || '(default)', tabId));
  if (!hit) return undefined;
  try {
    return (await hit).getEnginePin?.();
  } catch {
    return undefined;
  }
}

/** Test hook. */
export function clearSessionHostCache(): void {
  hosts.clear();
}
