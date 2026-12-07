/**
 * SA4E-369 — the Tick-1 send steps of PeerBus (§5.3). The pure builders live
 * here so bus.ts stays a thin facade: validate → guards → queue → create →
 * enqueue → emit run inside one synchronous block; delivery exits the tick
 * via setImmediate (deps.dispatch).
 */
import { v4 as uuidv4 } from 'uuid';
import { INBOUND_QUEUE_CAP } from './constants.js';
import { PEER_MESSAGES, peerError } from './errors.js';
import type { PeerInboundEvent, PeerTask, PeerTaskMode } from './types.js';

/** Rejects when the receiver's inbound queue is full (PEER_005). */
export function assertQueueCapacity(queue: string[], targetTabId: string): void {
  if (queue.length >= INBOUND_QUEUE_CAP) {
    throw peerError('PEER_005', PEER_MESSAGES.PEER_005_QUEUE(targetTabId, INBOUND_QUEUE_CAP), { tabId: targetTabId, cap: INBOUND_QUEUE_CAP });
  }
}

/** The claim-check pointer of a task brief (SA4E-445 Z5). */
export interface PeerTaskRef {
  taskKbId?: number | null;
  localTaskPath?: string;
  /**
   * SA4E-445 AA2 — the UI text of the task (the first lines of the brief).
   * The WIRE message is only the claim-check pointer; this preview keeps the
   * receiving tab's transcript readable for the USER.
   */
  uiPreview?: string;
}

/** Creates the queued task record (SA4E-391 forwards the sender's turn images). */
export function createPeerTask(
  fromTabId: string,
  targetTabId: string,
  message: string,
  mode: PeerTaskMode,
  images?: import('../session-host/types.js').TurnImage[],
  taskRef?: PeerTaskRef,
): PeerTask {
  return {
    taskId: `t-${uuidv4()}`,
    fromTabId,
    toTabId: targetTabId,
    message,
    // SA4E-391 multimodal: forward the sender's turn images to the peer.
    ...(images && images.length > 0 ? { images } : {}),
    // SA4E-445 Z5: the claim-check pointer — the child hydrates the FULL brief
    // from the KB / disk before its first model call (0 tool turns).
    ...(taskRef?.taskKbId !== undefined ? { taskKbId: taskRef.taskKbId } : {}),
    ...(taskRef?.localTaskPath ? { localTaskPath: taskRef.localTaskPath } : {}),
    // SA4E-445 AA2: the UI preview of the brief (the wire message is a pointer).
    ...(taskRef?.uiPreview ? { uiPreview: taskRef.uiPreview } : {}),
    mode,
    state: 'queued',
    turnOrigin: 'peer',
    createdAt: new Date().toISOString(),
  };
}

/** Builds the receiving-tab transcript preview event (AC4 / SA4E-445). */
export function createInboundEvent(
  fromTabId: string,
  targetTabId: string,
  taskId: string,
  message: string,
  agentName: string,
  taskKbId?: number | null,
  uiPreview?: string,
): PeerInboundEvent {
  // SA4E-445 AA2: the wire message is the claim-check POINTER — the preview
  // (the real task text) is what the receiving tab shows to the user.
  const shown = uiPreview && uiPreview.trim().length > 0 ? uiPreview : message;
  return {
    tabId: targetTabId,
    fromTabId,
    taskId,
    agentName,
    // AC4: receiving-tab transcript preview — first line of the task,
    // capped at 140 chars (the full prompt stays in the task/thread store).
    preview: shown.split('\n')[0]?.slice(0, 140) ?? '',
    // SA4E-445: the FULL task message so the receiving tab shows its prompt.
    message: shown.slice(0, 4000),
    // SA4E-445 Z5: the claim-check pointer of the persisted brief.
    ...(taskKbId !== undefined ? { taskKbId } : {}),
  };
}
