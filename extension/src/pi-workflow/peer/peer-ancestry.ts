/**
 * Group C (design-c D2, §3): ancestry through the registry's `parentTabId`. The host, not the model,
 * decides that a target is an ancestor (and therefore a `request`).
 */
import { getMaxPeerDepth } from './constants.js';
import type { PeerRegistry } from './registry.js';

/** True when `targetTabId` is in the caller's `parentTabId` chain (visited set, bounded by max depth). */
export function isAncestorOf(registry: PeerRegistry, callerTabId: string, targetTabId: string): boolean {
  const visited = new Set<string>([callerTabId]);
  let cur = registry.peekIdentity(callerTabId)?.parentTabId;
  for (let hops = 0; cur && !visited.has(cur) && hops <= getMaxPeerDepth(); hops++) {
    if (cur === targetTabId) return true;
    visited.add(cur);
    cur = registry.peekIdentity(cur)?.parentTabId;
  }
  return false;
}

/** A spawned worker with no parent id cannot have its ancestry computed. */
export function ancestryKnown(registry: PeerRegistry, callerTabId: string): boolean {
  const id = registry.peekIdentity(callerTabId);
  return !(id?.spawnedByPeer && !id.parentTabId);
}
