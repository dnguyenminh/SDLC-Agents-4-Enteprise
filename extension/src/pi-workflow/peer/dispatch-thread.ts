/**
 * SA4E-445 — the PAIR THREAD surface of the dispatch loop: the exchange record
 * (outbound prompt, inbound reply) and the failure marker of a failed turn.
 * (Split out of dispatch.ts — one concern per file, ≤20 lines per function.)
 */
import { normalizedPairKey } from './threads.js';
import { wrapPeerReply } from './envelope.js';
import type { PeerBus } from './bus.js';
import type { PeerTask } from './types.js';

/** §5.4: the pair thread records the exchange (outbound prompt, inbound reply). */
export function recordExchange(bus: PeerBus, task: PeerTask, reply: string): void {
  const key = normalizedPairKey(task.fromTabId, task.toTabId);
  bus.deps.threads.append(key, {
    direction: 'outbound', fromTabId: task.fromTabId, toTabId: task.toTabId,
    taskId: task.taskId, content: task.message, at: task.createdAt,
  });
  bus.deps.threads.append(key, {
    direction: 'inbound', fromTabId: task.toTabId, toTabId: task.fromTabId,
    taskId: task.taskId, content: wrapPeerReply(task.toTabId, reply), at: new Date().toISOString(), // S-05: untrusted frame in thread replay too
  });
}

/** The failure marker of a failed turn (the curated code, never the raw error). */
export function recordFailureMarker(bus: PeerBus, taskId: string, tabId: string, code: string): void {
  const task = bus.deps.tasks.get(taskId);
  if (!task) return;
  bus.deps.threads.append(normalizedPairKey(task.fromTabId, task.toTabId), {
    direction: 'inbound', fromTabId: tabId, toTabId: task.fromTabId,
    taskId, content: `[peer task failed: ${code}]`, at: new Date().toISOString(),
  });
}
