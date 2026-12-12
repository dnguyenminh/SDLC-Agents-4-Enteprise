/**
 * B3 — builds the peer runtime ToolApprovalGate with NO auto-reject timeout.
 * The gate waits for the user indefinitely; after PEER_APPROVAL_REMINDER_MS a
 * non-aborting `peer:approval-waiting` event lets the UI remind the user.
 *
 * SA4E-445 — this file is now a thin FACADE: the implementation was split into
 * cohesive modules so every file stays inside the repo standard
 * (≤200 lines/file, ≤20 lines/function). The public API is UNCHANGED — every
 * caller keeps importing from `approval-gate-factory.js`.
 *
 * - approval-gate-types.ts   — the gate handle + waiting-event types
 * - approval-gate-pending.ts — the pending-approval registry
 * - approval-gate-build.ts   — the ToolApprovalGate wiring
 */
export { createPeerApprovalGate } from './approval-gate-build.js';
export type { PeerApprovalWaitingEvent, PeerApprovalGateHandle } from './approval-gate-types.js';
