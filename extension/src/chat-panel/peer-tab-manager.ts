/**
 * SA4E-369 — ConversationManager to PeerTabManager bridge.
 * Translates peer_spawn_tab and peer_close_tab tool invocations into
 * ConversationManager mutations and webview sync callbacks.
 */
import type { ConversationManager } from './conversation-manager.js';
import type { PeerTabManager, SpawnTabOptions, PeerSpawnedTab } from '../pi-workflow/peer/tab-types.js';

export interface ConversationTabManagerCallbacks {
  notifyTabCreated?: (tab: PeerSpawnedTab) => void;
  notifyTabClosed?: (tabId: string) => void;
}

/**
 * SA4E-445 Bug #1: build a tab label that ALWAYS includes the real role.
 * Format: `{role} — {title}` when title is present, otherwise `{role}`.
 */
function buildTabName(title?: string, role?: string): string | undefined {
  const trimmed = title?.trim();
  const r = role?.trim();
  if (!trimmed && !r) return undefined;
  if (!trimmed) return r;
  if (!r) return trimmed;
  if (trimmed.toLowerCase().includes(r.toLowerCase())) return trimmed;
  return `${r} — ${trimmed}`;
}

export function createConversationTabManager(
  conversationManager: ConversationManager,
  callbacks?: ConversationTabManagerCallbacks,
): PeerTabManager {
  return {
    createTab: (opts?: SpawnTabOptions): PeerSpawnedTab => {
      const isHeadless = opts?.headless ?? false;
      // SA4E-445 Bug #1: tab label must ALWAYS include the real role.
      // A free-form title alone (e.g. "Code Review - extension/src") would
      // make viewers think there is a separate "Code Review" agent.
      const title = buildTabName(opts?.title, opts?.role);
      // ConversationManager API is 0-arg (name defaults to "Chat N");
      // apply the peer title post-create (SA4E-445 spawn path).
      const tab = conversationManager.createTab();
      if (title) tab.name = title;
      const spawned: PeerSpawnedTab = {
        tabId: tab.id,
        title: tab.name,
        role: opts?.role ?? '',
        model: opts?.model,
        headless: isHeadless,
      };
      callbacks?.notifyTabCreated?.(spawned);
      return spawned;
    },
    closeTab: (tabId: string): void => {
      conversationManager.closeTab(tabId);
      callbacks?.notifyTabClosed?.(tabId);
    },
    notifyTabCreated: (tab: PeerSpawnedTab): void => {
      callbacks?.notifyTabCreated?.(tab);
    },
    notifyTabClosed: (tabId: string): void => {
      callbacks?.notifyTabClosed?.(tabId);
    },
  };
}
