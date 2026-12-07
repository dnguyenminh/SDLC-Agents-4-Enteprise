/**
 * SA4E-445 — build an INTERNAL continuation self-turn task (worker-as-coordinator).
 * Extracted from bus.ts to keep it within the 200-line guardrail.
 */
import { v4 as uuidv4 } from 'uuid';
import type { PeerTask } from './types.js';
import type { PeerBus } from './bus.js';
import { INBOUND_QUEUE_CAP } from './constants.js';

/** A self-addressed internal task carrying the children's consolidated summary. */
export function buildContinuationTask(tabId: string, summary: string, continuationOf: string): PeerTask {
  return {
    taskId: `t-${uuidv4()}`,
    fromTabId: tabId,
    toTabId: tabId,
    message: summary,
    mode: 'async',
    state: 'queued',
    turnOrigin: 'peer',
    createdAt: new Date().toISOString(),
    internal: true,
    continuationOf,
  };
}

/** Enqueue an INTERNAL continuation self-turn for a worker (worker-as-coordinator). */
export function enqueueContinuation(bus: PeerBus, tabId: string, summary: string, continuationOf: string): void {
  if (bus.isDisposed() || !summary) return;
  const queue = bus.inboundQueues.get(tabId) ?? [];
  if (queue.length >= INBOUND_QUEUE_CAP) return;
  const task = buildContinuationTask(tabId, summary, continuationOf);
  bus.deps.tasks.create(task);
  queue.push(task.taskId);
  bus.inboundQueues.set(tabId, queue);
  setImmediate(() => void bus.deps.dispatch(tabId));
}