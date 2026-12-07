/**
 * SA4E-445 — the pending-approval registry of the peer approval gate.
 */
import type { PeerToolApprovalRequest } from './types.js';
import type { PeerApprovalWaitingEvent } from './approval-gate-types.js';

/** The approvals that are still waiting for the user. */
export interface PendingApprovals {
  /** Remember which tool/tab a pending id belongs to (for the reminder text). */
  track(req: Pick<PeerToolApprovalRequest, 'toolUseId' | 'toolName' | 'tabId'>): void;
  /** The tracked info of a pending id (undefined when unknown/resolved). */
  get(toolUseId: string): PeerApprovalWaitingEvent | undefined;
  /** Drop tracked entries that were resolved (approved/rejected/disposed). */
  prune(liveIds: Set<string>): void;
  /** The ids of every pending approval of a closed tab. */
  idsOfTab(tabId: string): string[];
}

/** Create the pending-approval registry of the peer gate. */
export function createPendingApprovals(): PendingApprovals {
  const pending = new Map<string, PeerApprovalWaitingEvent>();
  return {
    track: (req) => {
      pending.set(req.toolUseId, { toolUseId: req.toolUseId, toolName: req.toolName, tabId: req.tabId ?? '' });
    },
    get: (toolUseId) => pending.get(toolUseId),
    prune: (liveIds) => {
      for (const id of pending.keys()) if (!liveIds.has(id)) pending.delete(id);
    },
    idsOfTab: (tabId) => [...pending.values()].filter((info) => info.tabId === tabId).map((info) => info.toolUseId),
  };
}
