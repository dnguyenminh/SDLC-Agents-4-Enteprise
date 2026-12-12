/**
 * SA4E-445 fix #7 — the late-result collector of a spawn whose wait expired.
 *
 * A worker whose blocking wait expired is ALIVE (PEER_006) — it keeps
 * working. The scope stays owned (correct), but the claim MUST be released
 * when the worker finally ends: without the collector the run stays 'running'
 * FOREVER and the scope can never be claimed again (every later review of it
 * is refused as DUPLICATE_SCOPE).
 */
import { collectExpiredWorker } from './expired-worker-collector.js';
import type { WorkerRoundHints } from './worker-findings-store.js';
import type { PeerBus } from './bus.js';
import type { PeerTabManager } from './tab-types.js';

/** The late collector of a SINGLE spawn (`peer_spawn_tab`). */
export function collectLateSingleSpawn(
  bus: PeerBus,
  callerTabId: string,
  workspaceRoot: string,
  workerTabId: string,
  taskId: string,
  role: string,
  title: string,
  headless: boolean,
  tabManager: PeerTabManager | undefined,
  runId: string,
): void {
  void collectExpiredWorker({
    bus, callerTabId, workspaceRoot, workerTabId, taskId, role, title,
    hints: {}, headless, tabManager, runId,
  });
}

/** The late collector of ONE worker of the BLOCKING parallel spawn. */
export function collectLateParallelWorker(
  bus: PeerBus,
  callerTabId: string,
  workspaceRoot: string,
  workerTabId: string,
  taskId: string,
  role: string,
  title: string,
  headless: boolean,
  tabManager: PeerTabManager | undefined,
  runId: string,
  hints: WorkerRoundHints,
): void {
  void collectExpiredWorker({
    bus, callerTabId, workspaceRoot, workerTabId, taskId, role, title,
    hints, headless, tabManager, runId,
  });
}
