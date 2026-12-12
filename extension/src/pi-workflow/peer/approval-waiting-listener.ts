/**
 * B3 — UI-bridge subscription to `peer:approval-waiting` (non-aborting reminder
 * that a peer tool approval is still waiting for the user).
 */
import { initPeerRuntime } from './runtime.js';
import type { PeerApprovalWaitingEvent } from './approval-gate-factory.js';

/**
 * Subscribe to approval reminders.
 * @param listener - Called once per pending approval after the reminder delay
 * @returns Unsubscribe function
 */
export function onPeerApprovalWaiting(listener: (e: PeerApprovalWaitingEvent) => void): () => void {
  const bus = initPeerRuntime().bus;
  bus.on('peer:approval-waiting', listener);
  return () => bus.off('peer:approval-waiting', listener);
}
