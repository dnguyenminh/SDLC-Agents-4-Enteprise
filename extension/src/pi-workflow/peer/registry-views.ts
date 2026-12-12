/**
 * SA4E-445 — the cheap READ VIEWS of the peer registry.
 *
 * The admission path needs the state and the identity of a peer WITHOUT
 * cloning the whole entry (I-4: the deep copy is expensive on the hot
 * path). The views live in their own module so registry.ts stays <= 200
 * lines (the size guard of registry-busy.test.ts).
 */
import type { PeerRegistryEntry, PeerStatus } from './types.js';

/** Cheap read of a tab's effective state (no clone). */
export interface PeerStateView { status: PeerStatus; busyForMs: number; reasons: string[] }

/** Primitive identity fields read by receiver admission (no clone). */
export interface PeerIdentityView {
  role: string; activeAgentId: string; workspaceRoot: string;
  spawnedByPeer: boolean; readOnly: boolean; parentTabId?: string;
}

/** The state view of one registered tab. */
export function buildPeerStateView(
  entry: PeerRegistryEntry,
  reasons: string[],
  now: number,
): PeerStateView {
  const busyForMs = entry.busySince ? Math.max(0, now - Date.parse(entry.busySince)) : 0;
  return { status: entry.status, busyForMs, reasons };
}

/** The identity view of one registered tab. */
export function buildPeerIdentityView(entry: PeerRegistryEntry): PeerIdentityView {
  return {
    role: entry.role, activeAgentId: entry.activeAgentId, workspaceRoot: entry.workspaceRoot,
    spawnedByPeer: entry.spawnedByPeer === true, readOnly: entry.readOnly === true, parentTabId: entry.parentTabId,
  };
}
