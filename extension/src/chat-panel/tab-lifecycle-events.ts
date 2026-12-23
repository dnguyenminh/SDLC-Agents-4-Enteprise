/**
 * SA4E-369 — tab lifecycle listeners of ConversationManager (Observer).
 * Extracted from conversation-manager.ts (200-line limit). A failing listener
 * never breaks the tab flow, but its error is now LOGGED (it used to be
 * swallowed by an empty catch).
 */
import { debugError } from "../debug-logger";
import type { ConversationTab } from "./conversation-types";

/** Listener of a created tab. */
export type TabCreatedListener = (tab: ConversationTab) => void;
/** Listener of a closed tab. */
export type TabClosedListener = (tabId: string) => void;

/** Subscribe/emit registry for the tab created/closed events. */
export class TabLifecycleEvents {
  private readonly created: TabCreatedListener[] = [];
  private readonly closed: TabClosedListener[] = [];

  /** Subscribe to tab creation. @returns the unsubscribe function */
  onCreated(listener: TabCreatedListener): () => void {
    return subscribe(this.created, listener);
  }

  /** Subscribe to tab close. @returns the unsubscribe function */
  onClosed(listener: TabClosedListener): () => void {
    return subscribe(this.closed, listener);
  }

  /** Update-then-emit (I-3): listeners observe post-mutation state only. */
  emitCreated(tab: ConversationTab): void {
    notifyAll(this.created, (l) => l(tab), "tab-created");
  }

  /** Notify the close listeners of `tabId`. */
  emitClosed(tabId: string): void {
    notifyAll(this.closed, (l) => l(tabId), "tab-closed");
  }
}

/** Add `listener` to `list`; returns the function that removes it again. */
function subscribe<T>(list: T[], listener: T): () => void {
  list.push(listener);
  return () => {
    const idx = list.indexOf(listener);
    if (idx >= 0) list.splice(idx, 1);
  };
}

/** Call every listener (snapshot); a throwing listener is logged, not fatal. */
function notifyAll<T>(list: readonly T[], call: (l: T) => void, event: string): void {
  for (const listener of [...list]) {
    try { call(listener); } catch (err) { debugError(`[ConversationManager] ${event} listener failed`, err as Error); }
  }
}
