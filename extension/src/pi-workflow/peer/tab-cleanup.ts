/**
 * SA4E-445 — shared cleanup for spawned peer tabs.
 *
 * Every place that spawns a worker must release it the same way: close the
 * UI tab, deregister it from the peer bus, purge its evidence store and
 * notify the tab manager.  Each step is best-effort on its own — a tab that
 * is already gone must never leave the rest of the cleanup undone, and a
 * failed worker must never stay registered as idle.
 */
import type { PeerBus } from './bus.js';
import type { PeerTabManager } from './tab-types.js';
import { purgeSessionEvidence } from '../session-host/session-evidence-store.js';

/**
 * Close a spawned peer tab and release every resource attached to it.
 *
 * @param bus peer bus that owns the registry, tasks, threads and guards
 * @param tabManager optional host-side tab manager (absent in unit harnesses)
 * @param tabId the tab to release
 * @param workspaceRoot root of the worker session — required to purge its evidence
 */
export async function closeSpawnedWorker(
  bus: PeerBus,
  tabManager: PeerTabManager | undefined,
  tabId: string,
  workspaceRoot?: string,
): Promise<void> {
  await closeTab(tabManager, tabId);
  // SA4E-445: cascade-close running children (worker-as-coordinator teardown) —
  // a worker must not leave orphaned subagents behind when it closes.
  await closeChildren(bus, tabManager, tabId, workspaceRoot);
  try {
    bus.handleTabClosed(tabId);
  } catch { /* the registry may already be clean */ }
  await purgeEvidence(tabId, workspaceRoot);
  notifyClosed(tabManager, tabId);
}

/** Close the UI tab (best-effort — it may already be gone). */
async function closeTab(tabManager: PeerTabManager | undefined, tabId: string): Promise<void> {
  try {
    if (tabManager) await tabManager.closeTab(tabId);
  } catch { /* the tab may already be gone */ }
}

/** Cascade-close the running children of a worker (worker-as-coordinator). */
async function closeChildren(
  bus: PeerBus,
  tabManager: PeerTabManager | undefined,
  tabId: string,
  workspaceRoot?: string,
): Promise<void> {
  try {
    for (const child of bus.deps.registry.childrenOf(tabId)) {
      await closeSpawnedWorker(bus, tabManager, child.tabId, child.workspaceRoot ?? workspaceRoot);
    }
  } catch { /* best-effort cascade */ }
}

/** Purge the evidence store of the tab (best-effort — evidence is disposable). */
async function purgeEvidence(tabId: string, workspaceRoot?: string): Promise<void> {
  try {
    await purgeSessionEvidence(tabId, workspaceRoot);
  } catch { /* best-effort — evidence is disposable */ }
}

/** Notify the host-side tab manager (best-effort notification). */
function notifyClosed(tabManager: PeerTabManager | undefined, tabId: string): void {
  try {
    tabManager?.notifyTabClosed?.(tabId);
  } catch { /* best-effort notification */ }
}
