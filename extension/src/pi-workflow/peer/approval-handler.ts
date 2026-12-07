/**
 * SA4E-369 — SEC-01/C1 L3, D6 Option A: full ToolApprovalGate fail-closed for
 * peer-triggered turns. EVERY tool call inside a peer turn pends explicit
 * human approval (no read-only auto-approve, no autopilot); with no gate
 * handler wired the call is BLOCKED (fail-closed). User turns never reach the
 * gate — turnOrigin defaults to 'user' (AC8 regression boundary).
 */
import type { ToolApprovalGate } from '../../chat/engine/ToolApprovalGate.js';
import type { PeerToolApprovalHandler, PeerToolApprovalRequest } from './types.js';
import { logger } from '../../logger.js';

/** Builds the fail-closed peer-turn handler on top of the SEC-289 gate stack. */
export function createPeerTurnApprovalHandler(
  gate: ToolApprovalGate,
  onPending?: (req: PeerToolApprovalRequest) => void,
): PeerToolApprovalHandler {
  return {
    requestApproval: async (req) => {
      logger.debug('peer turn approval requested', { toolName: req.toolName, tabId: req.tabId });
      // S-02 (b)-reorder: the pending entry MUST be registered BEFORE the UI is
      // notified — a user answering almost instantly must find the id resolvable
      // (notify-first raced resolveApproval into a no-op on a not-yet-pending id).
      const pending = gate.requestApproval(req.toolUseId);
      try {
        onPending?.(req);
      } catch { /* notification must never break the gate */ }
      const result = (await pending) as { decision?: string; reason?: string };
      if (result?.decision === 'approve') return { approved: true };
      return { approved: false, reason: result?.reason || 'Rejected by user' };
    },
  };
}
