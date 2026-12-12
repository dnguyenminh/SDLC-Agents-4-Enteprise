/**
 * SA4E-425 — Lightweight in-process pub/sub hub for live SSE push streams.
 *
 * Events are emitted ONLY after the durable `agent_event` row has committed
 * (AgentEventLog.append via afterCommit, or SseEventTransport.publish).
 * Subscribers are strictly bounded and auto-cleaned on unsubscribe (0 leak).
 */

import type { AgentEventRow } from './agent-event-log.js';

export type SseLiveEvent = Pick<AgentEventRow, 'run_seq' | 'type' | 'payload_json'> & {
  id?: number;
  agent_run_id?: string;
  created_at?: string;
};

export type RunEventListener = (event: SseLiveEvent) => void;

export const MAX_LISTENERS_PER_RUN = 64;
export const MAX_ACTIVE_RUN_CHANNELS = 1024;

const channels = new Map<string, Set<RunEventListener>>();

function getOrCreateChannel(runId: string): Set<RunEventListener> {
  const existing = channels.get(runId);
  if (existing) return existing;
  if (channels.size >= MAX_ACTIVE_RUN_CHANNELS) {
    throw new Error(`SSE_CHANNEL_LIMIT_EXCEEDED: max ${MAX_ACTIVE_RUN_CHANNELS} active run channels`);
  }
  const created = new Set<RunEventListener>();
  channels.set(runId, created);
  return created;
}

function removeListener(runId: string, listener: RunEventListener): void {
  const set = channels.get(runId);
  if (!set) return;
  set.delete(listener);
  if (set.size === 0) channels.delete(runId);
}

/** Subscribe to durable post-commit events for `runId`. Returns idempotent unsubscribe(). */
export function subscribeRunEvents(runId: string, listener: RunEventListener): () => void {
  const key = runId.trim();
  if (!key) throw new Error('SSE_INVALID_RUN_ID: runId is required');
  const set = getOrCreateChannel(key);
  if (set.size >= MAX_LISTENERS_PER_RUN && !set.has(listener)) {
    throw new Error(`SSE_SUBSCRIBER_LIMIT_EXCEEDED: run ${key} reached ${MAX_LISTENERS_PER_RUN} listeners`);
  }
  set.add(listener);
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    removeListener(key, listener);
  };
}

/** Fan out a committed durable event row to active subscribers of `runId`. */
export function emitRunEvent(runId: string, event: SseLiveEvent): number {
  const set = channels.get(runId);
  if (!set || set.size === 0) return 0;
  let notified = 0;
  for (const listener of [...set]) {
    try {
      listener(event);
      notified += 1;
    } catch {
      /* isolate listener failures from durable writers and peer streams */
    }
  }
  return notified;
}

/** Count active live subscribers (for a specific runId or across all runs). */
export function getActiveRunSubscriberCount(runId?: string): number {
  if (runId !== undefined) return channels.get(runId)?.size ?? 0;
  let total = 0;
  for (const set of channels.values()) total += set.size;
  return total;
}

/** Test utility: remove all active subscribers. */
export function clearRunEventSubscribers(): void {
  channels.clear();
}
