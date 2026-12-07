/**
 * ConversationManager — KSA-240
 * Manages multiple conversation tabs with independent contexts.
 * Each tab has its own message history, token count, and state.
 */

import { v4 as uuidv4 } from "uuid";
import { ConversationTab, TabMessage } from "./conversation-types";
import type { PeerTabLifecycleBinder } from "../pi-workflow/peer/lifecycle";
import { purgeSessionEvidence } from "../pi-workflow/session-host/session-evidence-store.js";

/** SA4E-369: tab lifecycle listeners (registry wiring — TDD §6.1). */
export type TabCreatedListener = (tab: ConversationTab) => void;
export type TabClosedListener = (tabId: string) => void;

export class ConversationManager {
  private tabs: Map<string, ConversationTab> = new Map();
  private activeTabId: string = "";
  private readonly maxTabs: number;
  private tabCounter: number = 0;
  private readonly tabCreatedListeners: TabCreatedListener[] = [];
  private readonly tabClosedListeners: TabClosedListener[] = [];
  public workspaceRoot?: string;

  constructor(maxTabs: number = 10, workspaceRoot?: string) {
    this.maxTabs = maxTabs;
    this.workspaceRoot = workspaceRoot;
    // Create initial tab
    this.createTab();
  }

  /** SA4E-369: subscribe to tab creation. Returns an unsubscribe function. */
  onTabCreated(listener: TabCreatedListener): () => void {
    this.tabCreatedListeners.push(listener);
    return () => {
      const idx = this.tabCreatedListeners.indexOf(listener);
      if (idx >= 0) this.tabCreatedListeners.splice(idx, 1);
    };
  }

  /** SA4E-369: subscribe to tab close. Returns an unsubscribe function. */
  onTabClosed(listener: TabClosedListener): () => void {
    this.tabClosedListeners.push(listener);
    return () => {
      const idx = this.tabClosedListeners.indexOf(listener);
      if (idx >= 0) this.tabClosedListeners.splice(idx, 1);
    };
  }

  /**
   * SA4E-369 S-01: wire this manager's tab lifecycle into the peer runtime —
   * tab-opened registers the peer identity (I-1), tab-closed runs the I-8
   * single cleanup point (registry.deregister + queued tasks cancelled +
   * threads dropped + guards released + session host evicted). The binder is
   * injected so the pure UI model never imports the peer runtime directly.
   * Returns the dispose function of the produced binding (undefined earlier no-op).
   */
  bindPeerLifecycle(binder: PeerTabLifecycleBinder): () => void {
    const binding = binder.wiring(this) as { dispose?: () => void } | undefined;
    return () => binding?.dispose?.();
  }

  /** Update-then-emit (I-3): listeners observe post-mutation state only. */
  private emitCreated(tab: ConversationTab): void {
    for (const listener of [...this.tabCreatedListeners]) {
      try { listener(tab); } catch { /* listener errors never break tab flows */ }
    }
  }

  private emitClosed(tabId: string): void {
    for (const listener of [...this.tabClosedListeners]) {
      try { listener(tabId); } catch { /* listener errors never break tab flows */ }
    }
  }

  createTab(customName?: string, headless: boolean = false, initialMaxTokens?: number): ConversationTab {
    const visibleCount = Array.from(this.tabs.values()).filter((t) => !t.headless).length;
    if (!headless && visibleCount >= this.maxTabs) {
      throw new Error(`Maximum ${this.maxTabs} tabs reached`);
    }

    this.tabCounter++;
    const tab: ConversationTab = {
      id: uuidv4(),
      name: customName?.trim() || `Chat ${this.tabCounter}`,
      messages: [],
      tokenCount: 0,
      // Transient placeholder — immediately overwritten by the resolved model's
      // real context window (getModelContextWindow) via syncResolvedWindowIfAny.
      maxTokens: typeof initialMaxTokens === 'number' && initialMaxTokens > 0 ? initialMaxTokens : 128000,
      isActive: !headless,
      createdAt: new Date().toISOString(),
      scrollPosition: 0,
      draftMessage: "",
      headless,
    };

    // Deactivate current active tab only if new tab is visible
    if (!headless) {
      if (this.activeTabId) {
        const current = this.tabs.get(this.activeTabId);
        if (current) {
          current.isActive = false;
        }
      }
      this.activeTabId = tab.id;
    }

    this.tabs.set(tab.id, tab);
    this.emitCreated(tab);
    return tab;
  }

  switchTab(tabId: string): ConversationTab {
    const target = this.tabs.get(tabId);
    if (!target) {
      throw new Error(`Tab ${tabId} not found`);
    }

    // Save current tab state
    if (this.activeTabId && this.activeTabId !== tabId) {
      const current = this.tabs.get(this.activeTabId);
      if (current) {
        current.isActive = false;
      }
    }

    target.isActive = true;
    this.activeTabId = tabId;
    return target;
  }

  private resolveNeighborTab(closedId: string): ConversationTab | null {
    const tabIds = Array.from(this.tabs.keys());
    const idx = tabIds.indexOf(closedId);
    const newIdx = idx > 0 ? idx - 1 : idx + 1;
    const newActiveId = tabIds[newIdx];
    return this.tabs.get(newActiveId) || null;
  }

  closeTab(tabId: string): { closedTab: ConversationTab; newActiveTab: ConversationTab | null } {
    if (this.tabs.size <= 1) throw new Error("Cannot close the last tab");
    const closedTab = this.tabs.get(tabId);
    if (!closedTab) throw new Error(`Tab ${tabId} not found`);

    let newActiveTab: ConversationTab | null = null;
    if (closedTab.isActive) {
      newActiveTab = this.resolveNeighborTab(tabId);
      if (newActiveTab) {
        newActiveTab.isActive = true;
        this.activeTabId = newActiveTab.id;
      }
    }

    this.tabs.delete(tabId);
    this.emitClosed(tabId);
    try { void purgeSessionEvidence(tabId, this.workspaceRoot); } catch {}
    return { closedTab, newActiveTab };
  }

  renameTab(tabId: string, name: string): void {
    const tab = this.tabs.get(tabId);
    if (!tab) {
      throw new Error(`Tab ${tabId} not found`);
    }

    const trimmed = name.trim();
    if (!trimmed) {
      return; // Keep existing name if empty
    }

    tab.name = trimmed.substring(0, 30); // Max 30 chars
  }

  addMessage(tabId: string, message: TabMessage): void {
    const tab = this.tabs.get(tabId);
    if (!tab) {
      throw new Error(`Tab ${tabId} not found`);
    }

    tab.messages.push(message);
    tab.tokenCount += message.tokenCount;
  }

  updateTokenCount(tabId: string, tokenCount: number): void {
    const tab = this.tabs.get(tabId);
    if (tab) {
      tab.tokenCount = tokenCount;
    }
  }

  setMaxTokens(tabId: string, maxTokens: number): void {
    const tab = this.tabs.get(tabId);
    if (tab) {
      tab.maxTokens = maxTokens;
    }
  }

  saveDraft(tabId: string, draft: string): void {
    const tab = this.tabs.get(tabId);
    if (tab) {
      tab.draftMessage = draft;
    }
  }

  saveScrollPosition(tabId: string, position: number): void {
    const tab = this.tabs.get(tabId);
    if (tab) {
      tab.scrollPosition = position;
    }
  }

  getActiveTab(): ConversationTab | undefined {
    return this.tabs.get(this.activeTabId);
  }

  getTab(tabId: string): ConversationTab | undefined {
    return this.tabs.get(tabId);
  }

  getAllTabs(): ConversationTab[] {
    return Array.from(this.tabs.values());
  }

  getVisibleTabs(): ConversationTab[] {
    return Array.from(this.tabs.values()).filter((t) => !t.headless);
  }

  getTabCount(): number {
    return this.tabs.size;
  }

  getActiveTabId(): string {
    return this.activeTabId;
  }

  canCreateTab(): boolean {
    const visibleCount = Array.from(this.tabs.values()).filter((t) => !t.headless).length;
    return visibleCount < this.maxTabs;
  }

  hasMessages(tabId: string): boolean {
    const tab = this.tabs.get(tabId);
    return tab ? tab.messages.length > 0 : false;
  }
}
