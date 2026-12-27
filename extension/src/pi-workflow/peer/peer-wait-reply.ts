/**
 * The claim-check of a LARGE `peer_wait` reply — the SAME store + pointer the
 * `peer_send` path uses (peer-reply-compaction.ts).
 *
 * LIVE EVIDENCE (session `19-17-04-973Z`, 2026-12-23): a worker returned a
 * STRUCTURED 8-findings report (> 3000 chars). The old `peer_wait` branch
 * treated every reply > 3000 chars as "raw thinking", cut it to 500 chars,
 * stored it with `mem_ingest(type: 'thinking-fallback')` and said only "Use KB
 * ID to retrieve full content". The coordinator guessed `mem_search(type:
 * WORKER_FINDING)`, found nothing, and re-did the whole scan itself (40 min).
 *
 * Now the full reply goes through `storeWorkerFindings` (recallable by
 * `worker_findings_recall(ids: [kbId])`) and the pointer NAMES that tool.
 */
import { compactPeerToolReply } from './peer-reply-compaction.js';
import { debugError } from '../../debug-logger.js';
import type { PeerBus } from './bus.js';

/** The completed-wait answer shape this module may compact. */
interface CompletedWait {
  taskId?: string;
  state?: string;
  toTabId?: string;
  reply?: string;
}

/**
 * Replace a large completed reply by the KB pointer (small replies pass through).
 * @param bus the peer bus (registry → workspace root + worker role)
 * @param callerTabId the coordinator tab that waited
 * @param answer the `waitAnswer` result (already framed with wrapPeerReply)
 * @returns the answer, with `reply` swapped for the pointer when it was too large
 */
export async function compactWaitReply(bus: PeerBus, callerTabId: string, answer: unknown): Promise<unknown> {
  const a = answer as CompletedWait | null;
  if (!a || a.state !== 'completed' || typeof a.reply !== 'string' || !a.toTabId) return answer;
  const workspaceRoot = bus?.deps?.registry?.getEntry?.(callerTabId)?.workspaceRoot ?? '';
  const role = bus?.deps?.registry?.getEntry?.(a.toTabId)?.role ?? 'worker';
  try {
    const pointer = await compactPeerToolReply({
      callerTabId, workspaceRoot, targetTabId: a.toTabId, role, title: role,
      reply: a.reply, bus, taskId: a.taskId,
    });
    return pointer ? { ...a, reply: pointer } : answer;
  } catch (err) {
    // The store failed: the coordinator still gets the FULL reply (never a silent cut).
    debugError(`[peer_wait] reply claim-check failed for task ${a.taskId}`, err as Error);
    return answer;
  }
}
