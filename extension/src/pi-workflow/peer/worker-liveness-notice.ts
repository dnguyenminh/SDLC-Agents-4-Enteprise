/**
 * The VISIBLE result of one liveness check of a silent worker: a
 * `liveness-check` tool block in the COORDINATOR tab (the parent that owns
 * the decision) and in the WORKER tab, so the user sees "worker X silent 20
 * min → LLM still processing → kept" or "… → killed (reason)" instead of a
 * debug-log line only. Published through the same `peer:tool-live` channel as
 * the worker's own tool blocks (peer-inbound-bridge.ts → chat transcript).
 */
import { peekPeerRuntime } from './runtime.js';
import { debugError } from '../../debug-logger.js';
import type { LivenessProbe } from '../session-host/worker-liveness-probe.js';
import type { PeerRegistryEntry } from './types.js';
import type { PeerToolLiveEvent } from './types-events.js';

/** The decision shown to the user. */
export interface LivenessNotice { kill: boolean; check: number; reason?: string }

/** The text of the block (one line + the probe detail). */
export function livenessNoticeText(peer: PeerRegistryEntry, probe: LivenessProbe, notice: LivenessNotice): string {
  const who = `${peer.role || 'worker'} (${peer.tabId.slice(0, 8)})`;
  const decision = notice.kill
    ? `KILLED — ${notice.reason ?? probe.detail}`
    : `still alive → kept, next check in one idle window (check #${notice.check})`;
  return `Worker ${who} was silent for the idle window. LLM check: ${probe.verdict} — ${probe.detail}.\nDecision: ${decision}`;
}

/** Emit the start/end pair of the block into one tab (the webview needs both). */
function emitBlock(tabId: string, id: string, text: string, isError: boolean, verdict: string): void {
  const bus = peekPeerRuntime()?.bus;
  if (!bus) return;
  const start = { phase: 'start' as const, id, name: 'liveness-check', args: { verdict } };
  const end = { phase: 'end' as const, id, name: 'liveness-check', isError, result: text };
  bus.emit('peer:tool-live', { tabId, event: start } satisfies PeerToolLiveEvent);
  bus.emit('peer:tool-live', { tabId, event: end } satisfies PeerToolLiveEvent);
}

/**
 * Publish one liveness decision to the coordinator tab and the worker tab.
 * Best-effort: the UI notice must never break the watchdog.
 */
export function publishLivenessNotice(peer: PeerRegistryEntry, probe: LivenessProbe, notice: LivenessNotice): void {
  try {
    const text = livenessNoticeText(peer, probe, notice);
    const id = `liveness-${peer.tabId}-${notice.check}-${notice.kill ? 'kill' : 'keep'}`;
    const tabs = [peer.parentTabId, peer.tabId].filter((t): t is string => typeof t === 'string' && t.length > 0);
    for (const tabId of tabs) emitBlock(tabId, `${id}-${tabId.slice(0, 8)}`, text, notice.kill, probe.verdict);
  } catch (err) {
    // The notice is advisory — the decision already stands; never break the watchdog.
    debugError(`[WorkerWatchdog] liveness notice failed for ${peer.tabId}`, err as Error);
  }
}
