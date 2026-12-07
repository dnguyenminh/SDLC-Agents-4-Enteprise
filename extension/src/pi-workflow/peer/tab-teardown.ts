/**
 * SA4E-445 — tab teardown resources (extracted from bus.ts to keep it within
 * the 200-line guardrail). Single cleanup point (I-8).
 */
import type { PeerBus } from './bus.js';
import { PEER_MESSAGES, peerError } from './errors.js';
import { getAgentRuns, LIVE_AGENT_STATES } from './agent-runs.js';
import { killWorkerRun } from './agent-run-claim.js';
import { logger } from '../../logger.js';

/**
 * SA4E-445: release every agent run hosted on (or spawned by) a closing tab.
 *
 * Without this the run stays `running` forever after the tab is gone (cascade
 * close, user close, awaiting-children watchdog), so `liveRunForScope()` keeps
 * returning the dead owner and every later review of that scope is refused as
 * DUPLICATE_SCOPE (the exact failure Epic SA4E-411 must prevent).
 */
function releaseRunsOfTab(tabId: string): void {
  for (const run of getAgentRuns().list()) {
    if (run.tabId !== tabId && run.parentTabId !== tabId) continue;
    if (!LIVE_AGENT_STATES.has(run.state)) continue;
    killWorkerRun(run.runId, 'tab closed');
  }
}

/** Deregister a tab and release every resource attached to it (I-8). */
export function teardownTabResources(bus: PeerBus, tabId: string): void {
  const workspaceRoot = bus.deps.registry.getEntry(tabId)?.workspaceRoot;
  bus.deps.registry.deregister(tabId);
  bus.deps.tasks.cancelQueuedFor(tabId, (taskId) => peerError('PEER_009', PEER_MESSAGES.PEER_009(taskId)));
  bus.inboundQueues.delete(tabId);
  bus.deps.threads.dropThreadsInvolving(tabId);
  bus.deps.guards.releaseTab(tabId);
  releaseRunsOfTab(tabId);
  if (workspaceRoot) {
    try { bus.deps.gateway.evictSessionHost(workspaceRoot, tabId); } catch { /* host may not exist */ }
  }
  logger.info('peer tab closed', { tabId });
}