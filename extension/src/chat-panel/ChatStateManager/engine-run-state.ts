/**
 * SA4E-423 / SA4E-425 — Per-tab engineRunId persistence helper for ChatStateManager.
 * Keeps engineRunId synced across in-memory map, StateManager disk file, and
 * webview chat:saveState payloads so reload restores and resumes the active run.
 */

import type { ChatExtToWebviewMessage } from "../message-protocol";
import type { ChatState, StateManager } from "../StateManager";

type TabRecord = Record<string, unknown> & { id?: string; engineRunId?: string; runId?: string };

/** Extract { tabId, runId } from engine protocol events when both are present. */
export function extractEngineRunFromMessage(
  msg: ChatExtToWebviewMessage,
): { tabId: string; runId: string } | undefined {
  if (msg.type !== "chat:engineEvent" && msg.type !== "chat:engineResync") return undefined;
  const tabId = msg.originTabId?.trim();
  const dataRunId = msg.type === "chat:engineEvent" && msg.data && typeof msg.data === "object"
    ? (msg.data as { runId?: unknown }).runId
    : undefined;
  const rawRunId = msg.runId ?? (typeof dataRunId === "string" ? dataRunId : undefined);
  const runId = typeof rawRunId === "string" ? rawRunId.trim() : "";
  return tabId && runId ? { tabId, runId } : undefined;
}

/** Tracks and persists per-tab engineRunId alongside StateManager chat-state.json. */
export class EngineRunTabStore {
  private readonly byTab = new Map<string, string>();
  private persistChain: Promise<void> = Promise.resolve();

  get(tabId: string): string | undefined {
    return this.byTab.get(tabId);
  }

  seedFromTabs(tabs: readonly unknown[]): void {
    for (const raw of tabs) {
      const tab = raw as TabRecord;
      const runId = (typeof tab?.engineRunId === "string" ? tab.engineRunId : tab?.runId)?.trim();
      if (typeof tab?.id === "string" && tab.id && runId) this.byTab.set(tab.id, runId);
    }
  }

  mergeIntoTabs(tabs: readonly unknown[]): unknown[] {
    return tabs.map((raw) => {
      const tab = raw as TabRecord;
      if (!tab || typeof tab.id !== "string") return raw;
      const incoming = (typeof tab.engineRunId === "string" ? tab.engineRunId : tab.runId)?.trim();
      if (incoming) {
        this.byTab.set(tab.id, incoming);
        return tab.engineRunId === incoming ? tab : { ...tab, engineRunId: incoming };
      }
      const tracked = this.byTab.get(tab.id);
      return tracked ? { ...tab, engineRunId: tracked } : tab;
    });
  }

  setAndPersist(tabId: string, runId: string, stateManager: StateManager): Promise<void> {
    const cleanTab = tabId.trim();
    const cleanRun = runId.trim();
    if (!cleanTab || !cleanRun) return Promise.resolve();
    this.byTab.set(cleanTab, cleanRun);
    this.persistChain = this.persistChain
      .then(() => this.patchSavedState(cleanTab, cleanRun, stateManager))
      .catch(() => undefined);
    return this.persistChain;
  }

  /** SA4E-445: clear a tab's runId (turn finished) — overrides the racing-save guard. */
  clearAndPersist(tabId: string, stateManager: StateManager): Promise<void> {
    const cleanTab = tabId.trim();
    if (!cleanTab) return Promise.resolve();
    this.byTab.delete(cleanTab);
    this.persistChain = this.persistChain
      .then(() => this.patchClearedState(cleanTab, stateManager))
      .catch(() => undefined);
    return this.persistChain;
  }

  private async patchClearedState(tabId: string, stateManager: StateManager): Promise<void> {
    const state = await stateManager.load();
    if (!state || !Array.isArray(state.tabs)) return;
    let changed = false;
    const nextTabs = state.tabs.map((tab) => {
      if (tab.id !== tabId || !(tab as TabRecord).engineRunId) return tab;
      changed = true;
      const { engineRunId: _drop, ...rest } = tab as TabRecord;
      return rest;
    });
    if (changed) await stateManager.save({ ...state, tabs: nextTabs } as ChatState);
  }

  private async patchSavedState(tabId: string, runId: string, stateManager: StateManager): Promise<void> {
    const state = await stateManager.load();
    if (!state || !Array.isArray(state.tabs)) return;
    let changed = false;
    const nextTabs = state.tabs.map((tab) => {
      if (tab.id !== tabId || tab.engineRunId === runId) return tab;
      changed = true;
      return { ...tab, engineRunId: runId };
    });
    if (changed) await stateManager.save({ ...state, tabs: nextTabs } as ChatState);
  }
}
