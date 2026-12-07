/**
 * B3 — builds the peer runtime ToolApprovalGate with NO auto-reject timeout.
 * The gate waits for the user indefinitely; after PEER_APPROVAL_REMINDER_MS a
 * non-aborting `peer:approval-waiting` event lets the UI remind the user.
 */
import { ToolApprovalGate } from '../../chat/engine/ToolApprovalGate.js';
import { PEER_APPROVAL_REMINDER_MS, PEER_APPROVAL_TIMEOUT_MS } from './constants.js';
import { createPendingApprovals, type PendingApprovals } from './approval-gate-pending.js';
import type { PeerApprovalGateHandle, PeerApprovalWaitingEvent } from './approval-gate-types.js';

/**
 * Create the peer approval gate.
 * @param emitWaiting - Emits `peer:approval-waiting` on the bus (never rejects)
 * @returns The gate and a pending-request tracker
 */
export function createPeerApprovalGate(
  emitWaiting: (event: PeerApprovalWaitingEvent) => void,
): PeerApprovalGateHandle {
  const pending = createPendingApprovals();
  const gate = createGate(pending, emitWaiting);
  return {
    gate,
    trackPending: (req) => pending.track(req),
    rejectForTab: (tabId) => {
      for (const id of pending.idsOfTab(tabId)) gate.resolveApproval(id, 'reject');
    },
  };
}

/** The ToolApprovalGate wired to the pending registry (NO auto-reject timeout). */
function createGate(
  pending: PendingApprovals,
  emitWaiting: (event: PeerApprovalWaitingEvent) => void,
): ToolApprovalGate {
  return new ToolApprovalGate({
    timeoutMs: PEER_APPROVAL_TIMEOUT_MS,
    warningMs: PEER_APPROVAL_REMINDER_MS,
    onEscalation: (toolCallId) => {
      const info = pending.get(toolCallId);
      if (info) emitWaiting(info);
    },
    onStateChange: (snapshot) => {
      const live = new Set(snapshot.map((s) => s.toolCallId));
      pending.prune(live);
    },
  });
}
