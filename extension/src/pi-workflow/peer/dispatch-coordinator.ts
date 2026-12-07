/**
 * SA4E-445 Bug #2 item 3 — reverse-request (Group C `kind:'request'` in spirit).
 * When a worker's circuit breaker trips (doom loop / truncation loop) it asks its
 * coordinator for help BEFORE `requestSessionAbort` settles, instead of dying
 * silently. Best-effort + async: the plea is queued to the parent's inbound queue
 * (delivered on the coordinator's next idle tick); if the parent is gone, busy, or
 * the pair guard rejects, the failure envelope (PEER_007 + category + retryGuidance)
 * remains the guaranteed channel. Never throws.
 *
 * SA4E-445 D7 (UAT 2026-11-26): the plea was sent as a PEER TASK → it opened a
 * NEW turn in the coordinator ("Task from unknown … no action"), burning its
 * context on a message that needs no answer. The plea is now a NOTIFICATION:
 * it never creates a task, never opens a turn. When the parent tab is gone the
 * plea is dropped with a log line (the failure envelope still carries the truth).
 *
 * (Split out of dispatch.ts — one concern per file, ≤20 lines per function.)
 */
import { logger } from '../../logger.js';
import { normalizedPairKey } from './threads.js';
import { PEER_MESSAGE_MAX_CHARS } from './constants.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { PeerBus } from './bus.js';
import type { PeerRegistryEntry } from './types.js';

export function requestCoordinatorHelp(bus: PeerBus, peer: PeerRegistryEntry, event: ToolLiveEvent): void {
  if (event.name !== 'circuit-breaker' || event.phase !== 'end') return;
  const parent = peer.parentTabId;
  if (!parent) return;
  if (!bus.entryOf(parent)) {
    logger.debug('worker loop plea dropped — parent tab is no longer registered', { workerTabId: peer.tabId, parentTabId: parent });
    return;
  }
  try {
    // D7: notification only — a peer:progress event (UI status) + the pair
    // thread (audit trail). NO task ⇒ NO new turn in the coordinator.
    emitLoopPlea(bus, peer, parent, buildLoopHelpMessage(peer, event));
  } catch { /* never break the turn */ }
}

/** The worker's plea, curated (no paths/secrets) and bounded to the peer message cap. */
export function buildLoopHelpMessage(peer: PeerRegistryEntry, event: ToolLiveEvent): string {
  const tool = String(event.args?.toolName ?? 'unknown');
  const detail = typeof event.result === 'string' ? event.result : '';
  const head = `[WORKER_LOOP] ${peer.role} hit the circuit breaker on '${tool}' and cannot make progress. ` +
    'Please clarify the task or provide more context, then re-delegate.';
  return `${head} ${detail}`.slice(0, PEER_MESSAGE_MAX_CHARS);
}

/** D7: the plea is a NOTIFICATION — a peer:progress event + the pair thread (audit trail). */
function emitLoopPlea(bus: PeerBus, peer: PeerRegistryEntry, parent: string, message: string): void {
  bus.emit('peer:progress', {
    tabId: parent,
    workerTabId: peer.tabId,
    role: peer.role,
    title: peer.agentName || peer.role,
    message,
  });
  bus.deps.threads.append(normalizedPairKey(peer.tabId, parent), {
    direction: 'outbound',
    fromTabId: peer.tabId,
    toTabId: parent,
    content: message,
    at: new Date().toISOString(),
  });
}
