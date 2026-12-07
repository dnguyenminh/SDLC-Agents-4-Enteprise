/**
 * SA4E-445 — the shared types and budget of the peer worker delegation plan.
 */

/**
 * P2 global worker budget — bounds the delegation tree so recursion cannot
 * explode (20+ subdirs × 3 roles × 3 rounds would be far too many workers).
 */
export const MAX_DELEGATION_SCOPES = 8;

/** One planned delegation: a role + the narrow scope it owns. */
export interface DelegationPlanItem {
  role: string;
  scope: string;
  task: string;
}
