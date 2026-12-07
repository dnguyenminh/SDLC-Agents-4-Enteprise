/**
 * SA4E-445 — the live TOOL-ACTIVITY handler of one peer turn: the heartbeat that
 * feeds the idle watchdog, the abort re-arm, the bus forwarding and the
 * reverse-request plea.
 * (Split out of dispatch.ts — one concern per file, ≤20 lines per function.)
 */
import { isPeerStopped } from './peer-stop.js';
import { requestCoordinatorHelp } from './dispatch-coordinator.js';
import { getAgentRuns } from './agent-runs.js';
import { recordWorkerFiles } from './agent-run-files.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { PeerBus } from './bus.js';
import type { PeerRegistryEntry, PeerSessionTurnExecutor, PeerToolLiveEvent } from './types.js';
import type { ThinkingForwarder } from './thinking-forwarder.js';
import type { WatchdogActivity } from './worker-watchdog.js';

/** The live tool-activity handler of one turn. */
export function createToolEventHandler(bus: PeerBus, peer: PeerRegistryEntry, host: PeerSessionTurnExecutor,
  activity: WatchdogActivity, thinking: ThinkingForwarder): (event: ToolLiveEvent) => void {
  return (event: ToolLiveEvent) => {
    thinking.flush();
    // SA4E-445 D4: a tool event is a HEARTBEAT — the worker is alive; an
    // in-flight tool call pauses the idle clock entirely.
    activity.mark();
    if (event.phase === 'start') activity.toolStart(); else activity.toolEnd();
    // SA4E-445 A6: the files the worker REALLY read are fed into its agent
    // run after EVERY finished tool call - filesCovered used to stay 0 for
    // the whole run, so a retry re-read every file.
    if (event.phase !== 'start') recordFilesOfRun(peer);
    rearmAbortIfStopped(peer, host);
    emitToolLive(bus, peer, event);
    // SA4E-445 Bug #2 item 3 — reverse-request: a worker that trips the
    // circuit breaker asks its coordinator for help BEFORE the abort settles
    // (best-effort, async; the failure envelope stays the guaranteed channel).
    requestCoordinatorHelp(bus, peer, event);
  };
}

/** Record the files the worker covered so far (live filesCovered). */
function recordFilesOfRun(peer: PeerRegistryEntry): void {
  const run = getAgentRuns().getByTab(peer.tabId);
  if (!run) return;
  recordWorkerFiles(run.runId, peer.tabId, peer.workspaceRoot);
}

/**
 * SA4E-445 D1: the tab was stopped (watchdog timeout / user cancel) -
 * re-arm the abort at every tool boundary so the SDK run really ends
 * instead of continuing with the next tool call (UAT: the worker ran
 * for ~3 hours after its timeout).
 */
function rearmAbortIfStopped(peer: PeerRegistryEntry, host: PeerSessionTurnExecutor): void {
  if (isPeerStopped(peer.tabId)) { void host.abort?.(); }
}

/** Forward the worker's live tool activity onto the bus (never breaks the turn). */
function emitToolLive(bus: PeerBus, peer: PeerRegistryEntry, event: ToolLiveEvent): void {
  try { bus.emit('peer:tool-live', { tabId: peer.tabId, event } satisfies PeerToolLiveEvent); } catch { /* never break */ }
}
