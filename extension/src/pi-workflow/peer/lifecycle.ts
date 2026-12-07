/**
 * SA4E-369 Phase 5.7 S-01 — peer lifecycle wiring. The +39 diff in
 * chat-panel/conversation-manager.ts added the onTabCreated/onTabClosed
 * listeners, but no consumer existed at runtime: tab close never deregistered
 * (I-8 dead wire — zombie hosts) and a user message never reset the anti-loop
 * chain (BR-9 dead wire — pair locked at PEER_004 forever). This module is the
 * single wiring point the runtime lacked; it touches ONLY existing peer APIs
 * (register / handleTabClosed / notifyUserActivity) and never breaks the chat
 * flow (fail-safe: peer errors are swallowed here, chat keeps working).
 */
import { peekPeerRuntime } from './runtime.js';
import { bootstrapMeta, registerPeerTabIdentity } from './lifecycle-identity.js';
import type { PeerRegistryRegistration } from './types.js';

export { registerPeerTabIdentity, renamePeerTabIdentity, updatePeerTabModel } from './lifecycle-identity.js';

/** Structural source — ConversationManager satisfies this via its listeners. */
export interface PeerTabLifecycleSource {
  /** Subscribes a tab-opened listener; returns the unsubscribe function. */
  onTabCreated(listener: (tab: { id: string; name?: string }) => void): () => void;
  /** Subscribes a tab-closed listener; returns the unsubscribe function. */
  onTabClosed(listener: (tabId: string) => void): () => void;
}

export interface PeerTabLifecycleOptions {
  /** Workspace root stamped into the bootstrap registration (I-1 upgrades it). */
  resolveWorkspaceRoot?: () => string | undefined;
  /** DI seam (tests): registration primitive; default = runtime singleton. */
  register?: (meta: PeerRegistryRegistration & { tabId: string }) => void;
  /** DI seam (tests): close/cleanup primitive; default = runtime singleton. */
  close?: (tabId: string) => void;
  /** DI seam (tests): user-activity reset primitive; default = runtime singleton. */
  activity?: (tabId: string) => void;
}

/** Rebinding contract returned to the caller (BR-9 user message reset). */
export interface PeerLifecycleBinding {
  notifyUserActivity(tabId: string): void;
  dispose(): void;
}

/**
 * Wire type for the UI model (SA4E-369 S-01): any holder of an onTabCreated/
 * onTabClosed pair can bind via this — Class stays UI-pure (never imports
 * the peer runtime directly; the deliverable here is dependency-injected).
 */
export interface PeerTabLifecycleBinder {
  wiring: (source: PeerTabLifecycleSource) => unknown;
}

/**
 * Round-6 (manual UAT: "Không thấy tên của tab" — peer_list still showed raw
 * UUIDs): the ConversationManager→peer lifecycle binding exists only in
 * tests, so NOTHING in production ever carried the tab DISPLAY name into the
 * registry; the nameless tab:switch bootstrap was the only registrant. The
 * webview's chat:saveState payload is the production tab-source that carries
 * EVERY tab (id + name) on every save — sync names through it. Idempotent +
 * guarded: upgrades UUID fallbacks, never stomps real/agent identities.
 */
export function syncPeerTabNames(
  tabs: ReadonlyArray<{ id?: unknown; name?: unknown; archived?: unknown }>,
  workspaceRoot?: string
): void {
  const live = new Set<string>();
  for (const t of tabs ?? []) {
    const id = t && typeof t.id === 'string' ? t.id : '';
    if (!id.trim()) continue;
    if (t.archived === true) {
      closeArchivedPeerTab(id); // soft-closed in the webview ⇒ closed for peers
      continue;
    }
    live.add(id);
    const name = typeof t.name === 'string' ? t.name : '';
    if (!name.trim()) continue;
    peekPeerRuntime()?.registry.revive(id); // webview shows it un-archived: authoritative
    registerPeerTabIdentity(id, workspaceRoot, name);
  }
  reconcileAbsentPeerTabs(live);
}
/** Webview reports the tab archived: tombstone + full I-8 cleanup if registered. */
function closeArchivedPeerTab(tabId: string): void {
  const rt = peekPeerRuntime();
  if (!rt) return;
  if (rt.registry.has(tabId)) handlePeerTabClosed(tabId);
  else rt.registry.markClosed(tabId);
}
/**
 * The webview tab set is the authority for user tabs: a registered tab it no
 * longer has (reload / restore / state replaced) is closed. Peer-spawned
 * workers are exempt (headless ones never exist in the webview; visible ones
 * may not have reached it yet). An empty set never wipes the registry.
 */
function reconcileAbsentPeerTabs(live: ReadonlySet<string>): void {
  const rt = peekPeerRuntime();
  if (!rt || live.size === 0) return;
  for (const id of rt.registry.ids()) {
    if (live.has(id) || rt.registry.getEntry(id)?.spawnedByPeer) continue;
    handlePeerTabClosed(id);
  }
}

/** (2) tab-closed → bus.handleTabClosed — the I-8 SINGLE cleanup point. */
export function handlePeerTabClosed(tabId: string): void {
  if (!tabId || tabId === 'default') return;
  try {
    peekPeerRuntime()?.bus.handleTabClosed(tabId);
  } catch { /* cleanup must never break tab closing */ }
}

/** (3) BR-9: user message in a tab resets every pair chain the tab belongs to. */
export function notifyPeerUserActivity(tabId: string): void {
  if (!tabId) return;
  try {
    peekPeerRuntime()?.bus.notifyUserActivity(tabId);
  } catch { /* guard reset must never break the turn */ }
}

/** Wires a tab lifecycle source to the peer runtime (one call per source). */
export function wirePeerTabLifecycle(source: PeerTabLifecycleSource, opts: PeerTabLifecycleOptions = {}): PeerLifecycleBinding {
  const unsubs: Array<() => void> = [];
  unsubs.push(
    source.onTabCreated((tab) => {
      if (!tab?.id) return;
      if (opts.register) {
        try {
          opts.register(bootstrapMeta(tab.id, tab.name ?? tab.id, opts.resolveWorkspaceRoot?.()));
        } catch { /* registration must never break tab creation */ }
      } else {
        registerPeerTabIdentity(tab.id, opts.resolveWorkspaceRoot?.(), tab.name);
      }
    }),
    source.onTabClosed((tabId) => (opts.close ? tryClose(tabId, opts.close) : handlePeerTabClosed(tabId))),
  );
  return {
    notifyUserActivity: (tabId) => (opts.activity ? opts.activity(tabId) : notifyPeerUserActivity(tabId)),
    dispose: () => { for (const unsub of unsubs) unsub(); },
  };
}

function tryClose(tabId: string, close: (tabId: string) => void): void {
  if (!tabId || tabId === 'default') return;
  try {
    close(tabId);
  } catch { /* cleanup must never break tab closing */ }
}
