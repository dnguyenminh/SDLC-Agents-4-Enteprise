/**
 * ChatStateSnapshot — read-only view of the persisted SDLC Chat state,
 * exposed to tool consumers (ide_current_chat* tools) via chat-state-source.
 */
import type { ChatState } from "../StateManager";

/** Persisted chat state plus the time it was last written to disk. */
export interface ChatStateSnapshot {
  /** Tabs + active tab as last saved by the webview (undefined = never saved). */
  state: ChatState | undefined;
  /** ISO timestamp of the last save — lets readers judge freshness. */
  savedAt?: string;
}

/** Loader that returns the current persisted chat state snapshot. */
export type ChatStateLoader = () => Promise<ChatStateSnapshot>;
