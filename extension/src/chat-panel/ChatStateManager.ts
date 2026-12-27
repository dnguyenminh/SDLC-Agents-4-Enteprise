/**
 * ChatStateManager — chat state persistence, restoration, steering info.
 * Watchers + fs helpers live in ./ChatStateManager/ (facade keeps the API).
 */

import * as vscode from "vscode";
import { debugLog, debugError } from "../debug-logger";
import { PiWorkflowAdapter } from "../pi-workflow";
import { ChatExtToWebviewMessage } from "./message-protocol";
import {
  WorkspaceDirWatcher,
  createAgentWatcher,
  createHooksWatcher,
  createSkillsWatcher,
  createSteeringWatcher,
} from "./ChatStateManager/dir-watchers";
import { collectSteeringRules, readAgentInfos, readSkillInfos } from "./ChatStateManager/fs-helpers";
import { syncPeerTabNames } from "../pi-workflow/peer/lifecycle";
import { StateManager } from "./StateManager";
import { EngineRunTabStore, extractEngineRunFromMessage } from "./ChatStateManager/engine-run-state";
import { registerChatStateSource, clearChatStateSource } from "./chat-state-source";
import type { ChatStateSnapshot } from "./models/chat-state-snapshot";

export class ChatStateManager implements vscode.Disposable {
  private agentWatcher: WorkspaceDirWatcher;
  private steeringWatcher: WorkspaceDirWatcher;
  private hooksWatcher: WorkspaceDirWatcher;
  private skillsWatcher: WorkspaceDirWatcher;
  /** SA4E-370 S4: per-tab active agent for badge display (tabId -> agentId). */
  private readonly activeAgentByTab = new Map<string, string>();
  private readonly engineRunStore = new EngineRunTabStore();
  private readonly stateManager: StateManager;

  constructor(
    private readonly workspaceRoot: string,
    private readonly workspaceState: vscode.Memento | undefined,
    private readonly context: vscode.ExtensionContext | undefined,
    private readonly sendToWebview: (msg: ChatExtToWebviewMessage) => void,
    private readonly getEngine: () => PiWorkflowAdapter
  ) {
    this.agentWatcher = createAgentWatcher(workspaceRoot, () => this.sendAgentsInfo());
    this.agentWatcher.start();
    this.steeringWatcher = createSteeringWatcher(workspaceRoot, () => this.sendSteeringInfo());
    this.steeringWatcher.start();
    this.hooksWatcher = createHooksWatcher(workspaceRoot);
    this.hooksWatcher.start();
    this.skillsWatcher = createSkillsWatcher(workspaceRoot, () => this.sendSkillsInfo());
    this.skillsWatcher.start();
    this.stateManager = new StateManager(context);
    // Expose persisted tabs to read-only MCP tools (ide_current_chat*).
    registerChatStateSource(() => this.loadChatState());
    this.broadcastInitialState();
    if (workspaceState) { // one-time migration from workspaceState to file storage
      void this.stateManager.migrateFromWorkspaceState(workspaceState);
    }
  }

  /** SA4E-370 S4: set/get the active agent id for a tab (badge display). */
  setActiveAgentForTab(tabId: string, agentId: string | null): void {
    if (agentId) this.activeAgentByTab.set(tabId, agentId); else this.activeAgentByTab.delete(tabId);
  }
  getActiveAgentForTab(tabId: string): string | null { return this.activeAgentByTab.get(tabId) ?? null; }

  /** SA4E-423/425: persist engineRunId into tab state for reload resume. */
  setEngineRunIdForTab(tabId: string, runId: string): Promise<void> {
    return this.engineRunStore.setAndPersist(tabId, runId, this.stateManager);
  }
  getEngineRunIdForTab(tabId: string): string | undefined { return this.engineRunStore.get(tabId); }
  /** SA4E-445: clear a tab's engineRunId when its turn finished (no stuck "running"). */
  clearEngineRunForTab(tabId: string): Promise<void> {
    return this.engineRunStore.clearAndPersist(tabId, this.stateManager);
  }
  recordEngineRunFromMessage(msg: ChatExtToWebviewMessage): void {
    const found = extractEngineRunFromMessage(msg); if (found) void this.setEngineRunIdForTab(found.tabId, found.runId);
  }

  public broadcastInitialState(): void {
    try { this.sendAgentsInfo(); } catch (e) { debugError("[ChatPanel] initial sendAgentsInfo failed", e as Error); }
    try { this.sendSteeringInfo(); } catch (e) { debugError("[ChatPanel] initial sendSteeringInfo failed", e as Error); }
    try { this.sendSkillsInfo(); } catch (e) { debugError("[ChatPanel] initial sendSkillsInfo failed", e as Error); }
  }

  dispose(): void {
    this.agentWatcher.dispose();
    this.steeringWatcher.dispose();
    this.hooksWatcher.dispose();
    this.skillsWatcher.dispose();
    clearChatStateSource();
  }

  /** Save current chat state (called from webview via message) */
  saveChatState(state: { tabs: unknown[]; activeTabId: string; messageHistory?: string[] }): Promise<void> {
    debugLog(` saveChatState: ${(state.tabs as any[])?.length || 0} tabs, activeTab=${state.activeTabId}`);
    const tabs = this.engineRunStore.mergeIntoTabs(state.tabs || []);
    return this.stateManager.save({ tabs: tabs as any, activeTabId: state.activeTabId, messageHistory: state.messageHistory });
  }

  /** SA4E-445: wipe the persisted chat state file (clear ALL chat history). */
  clearPersistedState(): Promise<void> {
    return this.stateManager.clear();
  }

  /**
   * Read-only snapshot of persisted chat tabs for tool consumers.
   * @returns Saved state plus its last-write timestamp
   */
  async loadChatState(): Promise<ChatStateSnapshot> {
    const [state, savedAt] = await Promise.all([this.stateManager.load(), this.stateManager.lastSavedAt()]);
    return { state, savedAt };
  }
  /** Restore chat state on webview ready */
  restoreChatState(): Promise<void> {
    return this.stateManager.load().then(state => {
      debugLog(` restoreChatState: state=${state ? "found" : "null"}`);
      if (!state || !state.tabs || state.tabs.length === 0) { return; }
      this.engineRunStore.seedFromTabs(state.tabs);
      // SA4E-369: register every restored tab as a peer on startup.
      try { syncPeerTabNames(state.tabs as ReadonlyArray<{ id?: unknown; name?: unknown }>, this.workspaceRoot); }
      catch (e) { debugError("[ChatPanel] restore peer registration failed (non-fatal)", e as Error); }
      this.sendToWebview({ type: "tab:updated", payload: { tabs: state.tabs as any, activeTabId: state.activeTabId, messageHistory: state.messageHistory } as any });
      this.restoreEngineHistory(state);
    });
  }

  /** Send steering files and hooks info to webview. */
  sendSteeringInfo(): void {
    try {
      const rules = collectSteeringRules(this.workspaceRoot);
      if (rules.length > 0) {
        this.sendToWebview({ type: "chat:steeringLoaded", rules });
      }
    } catch (err) {
      debugError("[ChatPanel] sendSteeringInfo failed", err as Error);
    }
  }

  /**
   * SA4E-186: Send available agents to webview (dynamic, from .kiro/agents/*.md).
   * Reads frontmatter to extract name + description for slash menu display.
   */
  sendAgentsInfo(): void {
    try {
      const agents = readAgentInfos(this.workspaceRoot);
      if (agents.length > 0) {
        this.sendToWebview({ type: "chat:agentsLoaded", agents } as any);
      }
    } catch (err) {
      debugError("[ChatPanel] sendAgentsInfo failed", err as Error);
    }
  }

  /**
   * SA4E-188: Send available skills to webview (dynamic, from .code-intel/skills/<id>/SKILL.md).
   * Mirrors sendAgentsInfo — reads the live workspace folder, not bundled resources.
   */
  sendSkillsInfo(): void {
    try {
      const skills = readSkillInfos(this.workspaceRoot);
      debugLog(`[ChatStateManager] sendSkillsInfo: ${skills.length} skills`);
      if (skills.length > 0) {
        this.sendToWebview({ type: "chat:skillsLoaded", skills } as any);
      }
    } catch (err) {
      debugError("[ChatPanel] sendSkillsInfo failed", err as Error);
    }
  }

  private restoreEngineHistory(state: { tabs: unknown[]; activeTabId: string }): void {
    const activeTab = (state.tabs as any[]).find((t: any) => t.id === state.activeTabId);
    if (!activeTab) return;
    this.resumeSavedEngineRun(activeTab, state.activeTabId);
    this.restoreChatMessages(activeTab, state.activeTabId);
  }

  /** Resume the durable engine run the active tab persisted (if any). */
  private resumeSavedEngineRun(activeTab: any, activeTabId: string): void {
    const savedRunId = activeTab?.engineRunId ?? activeTab?.runId;
    if (typeof savedRunId === "string" && savedRunId.trim()) {
      void this.getEngine().resumeEngineRunForThread(activeTabId, savedRunId).catch((e) => { console.debug(`[ChatStateManager] resumeEngineRunForThread failed (non-fatal): ${e}`); });
    }
  }

  /** Replay the last user/assistant messages (≤20) into the engine history. */
  private restoreChatMessages(activeTab: any, activeTabId: string): void {
    if (!activeTab?.messages?.length) { return; }
    try {
      const engine = this.getEngine();
      const chatMsgs = (activeTab.messages as any[])
        .filter((m: any) => m.role === "user" || m.role === "assistant")
        .slice(-20)
        .map((m: any) => ({ id: m.id || require("crypto").randomUUID(), role: m.role, content: m.content, timestamp: m.timestamp || new Date().toISOString() }));
      debugLog(` restoreChatState: restoring ${chatMsgs.length} messages to engine`);
      engine.setChatHistory(chatMsgs, activeTabId);
    } catch (e) {
      debugError(` restoreChatState: engine restore failed:`, (e as Error));
    }
  }
}
