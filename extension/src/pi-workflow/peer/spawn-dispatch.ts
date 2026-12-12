/**
 * SA4E-445 — the dispatch of a task to a spawned child tab.
 *
 * Moved out of tab-tools.ts so every file stays inside the 200-line budget.
 * The logic is UNCHANGED — it is a move.
 */
import { wrapPeerReply } from './envelope.js';
import { getCurrentTurnImages } from './runtime.js';
import { blockingSpawnTimeoutMs } from './constants.js';
import type { PeerBus } from './bus.js';
import type { PeerTaskMode, SendResult } from './types.js';

/**
 * Send the task to the child tab.
 *
 * SA4E-445 D4: a BLOCKING spawn is bounded — the parent must never freeze
 * inside the tool call for 20 minutes (UAT: the whole worker tree was killed
 * while the child was still running).
 *
 * SA4E-445 Z5: `taskRef` carries the claim-check pointer — the child hydrates
 * the FULL brief from the KB/disk before its first model call.
 */
export async function dispatchSpawnTask(
  bus: PeerBus,
  callerTabId: string,
  targetTabId: string,
  task?: string,
  async?: boolean,
  taskRef?: { taskKbId?: number | null; localTaskPath?: string; uiPreview?: string },
): Promise<SendResult | undefined> {
  if (typeof task !== 'string' || task.trim().length === 0) return undefined;
  const images = getCurrentTurnImages(callerTabId);
  const mode: PeerTaskMode = async ? 'async' : 'blocking';
  const timeoutMs = mode === 'blocking' ? blockingSpawnTimeoutMs() : undefined;
  const result = await bus.send(callerTabId, targetTabId, task, mode, 'agent', images, undefined, timeoutMs, taskRef);
  if (result.reply !== undefined) {
    return { ...result, reply: wrapPeerReply(targetTabId, result.reply) };
  }
  return result;
}
