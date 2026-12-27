/**
 * SA4E-369 — PeerRegistry query operations (snapshot, children, views, etc.).
 */
import type { PeerInfo, PeerRegistryEntry, PeerStatus } from './types.js';
import { detectedNCtxForModel as findDetectedNCtxForModel } from './registry-context.js';
import { buildPeerIdentityView, buildPeerStateView } from './registry-views.js';
import type { PeerIdentityView, PeerStateView } from './registry-views.js';

export type { PeerIdentityView, PeerStateView } from './registry-views.js';

/** Cheap state read for admission (primitives only, no clone). */
export function peekState(entries: Map<string, PeerRegistryEntry>, busy: { reasons: (tabId: string) => string[] }, tabId: string): PeerStateView | undefined {
  const e = entries.get(tabId);
  if (!e) return undefined;
  return buildPeerStateView(e, busy.reasons(tabId), Date.now());
}

/** Cheap identity read for admission (primitives only, no clone). */
export function peekIdentity(entries: Map<string, PeerRegistryEntry>, tabId: string): PeerIdentityView | undefined {
  const e = entries.get(tabId);
  if (!e) return undefined;
  return buildPeerIdentityView(e);
}

/**
 * SA4E-445 / A8 — the detected context window of a tab that runs `model`.
 * (The rule lives in registry-context.ts — the registry file stays small.)
 */
export function detectedNCtxForModel(entries: Map<string, PeerRegistryEntry>, model: string): number | undefined {
  return findDetectedNCtxForModel(entries.values(), model);
}

/** peer_list snapshot: deep copies + self flag relative to the caller (I-4). */
export function snapshot(entries: Map<string, PeerRegistryEntry>, callerTabId: string): PeerInfo[] {
  return Array.from(entries.values()).map((entry) => ({
    tabId: entry.tabId,
    agentName: entry.agentName,
    role: entry.role,
    capabilities: [...entry.capabilities],
    // SA4E-391: surface the capability blurb so peers choose the right one.
    ...(entry.advertise ? { advertise: entry.advertise } : {}),
    model: entry.model,
    status: entry.status,
    self: entry.tabId === callerTabId,
  }));
}

/** childrenOf(parentTabId: string): PeerRegistryEntry[] */
export function childrenOf(entries: Map<string, PeerRegistryEntry>, parentTabId: string): PeerRegistryEntry[] {
  return Array.from(entries.values()).filter((e) => e.parentTabId === parentTabId).map((e) => structuredClone(e));
}

/** findIdleChild - SA4E-445 fix #6: find an IDLE child tab by role and parentTabId for reuse. */
export function findIdleChild(entries: Map<string, PeerRegistryEntry>, parentTabId: string, role: string): PeerRegistryEntry | undefined {
  for (const entry of entries.values()) {
    if (entry.parentTabId === parentTabId && entry.role === role && entry.status === 'idle') {
      return structuredClone(entry);
    }
  }
  return undefined;
}