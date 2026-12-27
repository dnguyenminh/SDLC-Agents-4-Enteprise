/**
 * ConversationManager — KSA-240
 * Manages multiple conversation tabs with independent contexts.
 * Each tab has its own message history, token count, and state.
 */

import { v4 as uuidv4 } from "uuid";
import { ConversationTab, TabMessage } from "./conversation-types";
import type { PeerTabLifecycleBinder } from "../pi-workflow/peer/lifecycle";
import { debugError } from "../debug-logger";
import { purgeSessionEvidence } from "../pi-workflow/session-host/session-evidence-store.js";
import { TabLifecycleEvents, type TabClosedListener, type TabCreatedListener } from "./tab-lifecycle-events";

/** SA4E-369: tab lifecycle listeners (registry wiring — TDD §6.1). */
export type { TabClosedListener, TabCreatedListener } from "./tab-lifecycle-events";

/** Transient placeholder window, overwritten by the resolved model's real window. */
const PLACEHOLDER_MAX_TOKENS = 128000;

export class ConversationManager {
  private tabs: Map<string, ConversationTab> = new Map();
  private activeTabId: string = "";
  private readonly maxTabs: number;
  private tabCounter: number = 0;
  private readonly events = new TabLifecycleEvents();
  public workspaceRoot?: string;

  constructor(maxTabs: number = 10, workspaceRoot?: string) {
    this.maxTabs = maxTabs;
    this.workspaceRoot = workspaceRoot;
    // Create initial tab
    this.createTab();
  }

  /** SA4E-369: subscribe to tab creation. Returns an unsubscribe function. */
  onTabCreated(listener: TabCreatedListener): () => void {
    return this.events.onCreated(listener);
  }

  /** SA4E-369: subscribe to tab close. Returns an unsubscribe function. */
  onTabClosed(listener: TabClosedListener): () => void {
    return this.events.onClosed(listener);
  }

  /**
   * SA4E-369 S-01: wire this manager's tab lifecycle into the peer runtime —
   * tab-opened registers the peer identity (I-1), tab-closed runs the I-8
   * single cleanup point. The binder is injected so the pure UI model never
   * imports the peer runtime directly.
   * Returns the dispose function of the produced binding (undefined earlier no-op).
   */
  bindPeerLifecycle(binder: PeerTabLifecycleBinder): () => void {
    const binding = binder.wiring(this) as { dispose?: () => void } | undefined;
    return () => binding?.dispose?.();
  }

  /** Create a tab (headless tabs do not count against the visible-tab cap). */
  createTab(customName?: string, headless: boolean = false, initialMaxTokens?: number): ConversationTab {
    if (!headless && !this.canCreateTab()) {
      throw new Error(`Maximum ${this.maxTabs} tabs reached`);
    }
    this.tabCounter++;
    const tab = this.buildTab(customName, headless, initialMaxTokens);
    // Deactivate current active tab only if new tab is visible
    if (!headless) this.activate(tab);
    this.tabs.set(tab.id, tab);
    this.events.emitCreated(tab);
    return tab;
  }

  /** A fresh tab record (not yet registered). */
  private buildTab(customName: string | undefined, headless: boolean, initialMaxTokens?: number): ConversationTab {
    return {
      id: uuidv4(),
      name: customName?.trim() || `Chat ${this.tabCounter}`,
      messages: [],
      tokenCount: 0,
      // Real window comes from getModelContextWindow via syncResolvedWindowIfAny.
      maxTokens: typeof initialMaxTokens === 'number' && initialMaxTokens > 0 ? initialMaxTokens : PLACEHOLDER_MAX_TOKENS,
      isActive: !headless,
      createdAt: new Date().toISOString(),
      scrollPosition: 0,
      draftMessage: "",
      headless,
    };
  }

  /** Make `tab` the active one (the previous active tab is deactivated). */
  private activate(tab: ConversationTab): void {
    const current = this.activeTabId ? this.tabs.get(this.activeTabId) : undefined;
    if (current && current !== tab) current.isActive = false;
    tab.isActive = true;
    this.activeTabId = tab.id;
  }

  switchTab(tabId: string): ConversationTab {
    const target = this.requireTab(tabId);
    this.activate(target);
    return target;
  }

  private resolveNeighborTab(closedId: string): ConversationTab | null {
    const tabIds = Array.from(this.tabs.keys());
    const idx = tabIds.indexOf(closedId);
    const newIdx = idx > 0 ? idx - 1 : idx + 1;
    return this.tabs.get(tabIds[newIdx]) || null;
  }

  closeTab(tabId: string): { closedTab: ConversationTab; newActiveTab: ConversationTab | null } {
    if (this.tabs.size <= 1) throw new Error("Cannot close the last tab");
    const closedTab = this.requireTab(tabId);
    let newActiveTab: ConversationTab | null = null;
    if (closedTab.isActive) {
      newActiveTab = this.resolveNeighborTab(tabId);
      if (newActiveTab) this.activate(newActiveTab);
    }
    this.tabs.delete(tabId);
    this.events.emitClosed(tabId);
    // try/catch cannot see an async rejection; attach the handler to the promise.
    purgeSessionEvidence(tabId, this.workspaceRoot).catch((err) => debugError(`Session evidence purge failed for tab ${tabId}`, err as Error));
    return { closedTab, newActiveTab };
  }

  renameTab(tabId: string, name: string): void {
    const tab = this.requireTab(tabId);
    const trimmed = name.trim();
    if (!trimmed) return; // Keep existing name if empty
    tab.name = trimmed.substring(0, 30); // Max 30 chars
  }

  addMessage(tabId: string, message: TabMessage): void {
    const tab = this.requireTab(tabId);
    tab.messages.push(message);
    tab.tokenCount += message.tokenCount;
  }

  updateTokenCount(tabId: string, tokenCount: number): void {
    const tab = this.tabs.get(tabId);
    if (tab) tab.tokenCount = tokenCount;
  }

  setMaxTokens(tabId: string, maxTokens: number): void {
    const tab = this.tabs.get(tabId);
    if (tab) tab.maxTokens = maxTokens;
  }

  saveDraft(tabId: string, draft: string): void {
    const tab = this.tabs.get(tabId);
    if (tab) tab.draftMessage = draft;
  }

  saveScrollPosition(tabId: string, position: number): void {
    const tab = this.tabs.get(tabId);
    if (tab) tab.scrollPosition = position;
  }

  /** The tab, or throw `Tab <id> not found`. */
  private requireTab(tabId: string): ConversationTab {
    const tab = this.tabs.get(tabId);
    if (!tab) throw new Error(`Tab ${tabId} not found`);
    return tab;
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
    return this.getVisibleTabs().length < this.maxTabs;
  }

  hasMessages(tabId: string): boolean {
    const tab = this.tabs.get(tabId);
    return tab ? tab.messages.length > 0 : false;
  }
}
