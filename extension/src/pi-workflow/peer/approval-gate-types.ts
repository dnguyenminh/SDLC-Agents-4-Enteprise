/**
 * SA4E-445 — the shared types of the peer approval gate.
 *
 * The gate waits for the user indefinitely; after PEER_APPROVAL_REMINDER_MS a
 * non-aborting `peer:approval-waiting` event lets the UI remind the user.
 */
import type { ToolApprovalGate } from '../../chat/engine/ToolApprovalGate.js';
import type { PeerToolApprovalRequest } from './types.js';

/** Payload of the non-aborting reminder event. */
export interface PeerApprovalWaitingEvent {
  toolUseId: string;
  toolName: string;
  tabId: string;
}

/** Peer approval gate plus the hook the runtime calls for each pending request. */
export interface PeerApprovalGateHandle {
  gate: ToolApprovalGate;
  /** Remember which tool/tab a pending id belongs to (for the reminder text). */
  trackPending(req: Pick<PeerToolApprovalRequest, 'toolUseId' | 'toolName' | 'tabId'>): void;
  /** Reject pending approvals of a closed tab so no promise hangs forever. */
  rejectForTab(tabId: string): void;
}
