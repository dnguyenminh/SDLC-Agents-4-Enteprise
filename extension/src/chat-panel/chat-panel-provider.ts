/** ChatPanelProvider — KSA-210: thin wiring hub over status/models/state +
 *  ./chat-panel-provider/ modules (context usage, engine factory, dispatch). */

import * as vscode from "vscode";
import { IServerManager } from "../types/server-types";
import type { PiWorkflowAdapter } from "../pi-workflow";
import { MessageHandler } from "./message-handler";
import { ChatWebviewToExtMessage, ChatExtToWebviewMessage } from "./message-protocol";
import { ContextUsageTracker } from "./context-usage-tracker";
import type { SessionCompactor } from "../pi-agent/session-compactor";
import { ChatStatusManager } from "./ChatStatusManager";
import { ChatModelManager } from "./ChatModelManager";
import { ChatStateManager } from "./ChatStateManager";
import { syncPeerTabNames } from "../pi-workflow/peer/lifecycle";
import { wireWebviewTabManager } from "./webview-tab-manager";
import type { ClearChatHistoryResult } from "./chat-history-clear";
import { CountedFlags } from "./chat-panel-provider/counted-flags";
import { sendInitialContextUsage, syncDetectedContextWindow, syncResolvedWindowIfAny, updateContextUsageFromSavedState, recordLiveContextUpdate } from "./chat-panel-provider/context-usage";
import type { ContextUsageDeps } from "./chat-panel-provider/context-usage";
import { updateContextUsageAfterTurn } from "./chat-panel-provider/context-compaction";
import { createChatEngine } from "./chat-panel-provider/engine-factory";
import type { EngineSessionClientConfig } from "../pi-agent/engine-session-client";
import { applyChatConfigChange } from "./chat-panel-provider/config-change";
import { routeWebviewMessage, handleReadyMessage, dispatchToMessageHandler, type ReadyMessageDeps } from "./chat-panel-provider/message-dispatch";
import { applyCodeToEditor, insertCodeToEditor, pickAttachmentFiles, pickChatContext } from "./chat-panel-provider/code-actions";
import { runProgrammaticChatPrompt, resolveTabIdFromSources, type ProgrammaticChatOptions, type ProgrammaticChatResult } from "./chat-panel-provider/programmatic-chat";
import { setLlmModelConfig, getLlmModelConfig } from "./chat-panel-provider/model-config";
import { collectProviderChatDiagnostics, type ChatDiagnosticsSnapshot } from "./chat-panel-provider/chat-diagnostics";
import { createSessionCompactor } from "./chat-panel-provider/compaction-provider";
import { clearProviderChatHistory } from "./chat-panel-provider/chat-panel-provider-history";
import { OriginTabStamper } from "./chat-panel-provider/origin-tab-stamper";
import { WebviewSink } from "./chat-panel-provider/webview-sink";
import { setupChatPanelView } from "./chat-panel-provider/webview-view";

export class ChatPanelProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  public static readonly viewType = "sdlcChatPanel";

  private view: vscode.WebviewView | undefined;
  private engine: PiWorkflowAdapter | null = null;
  private messageHandler: MessageHandler | null = null;
  private contextUsageTracker: ContextUsageTracker = new ContextUsageTracker();
  private sessionCompactor: SessionCompactor;
  private readonly countedFlags = new CountedFlags();
  private readonly originStamper = new OriginTabStamper();
  private readonly webviewSink: WebviewSink;
  private disposables: vscode.Disposable[] = [];
  private readonly statusManager: ChatStatusManager;
  private readonly modelManager: ChatModelManager;
  private readonly stateManager: ChatStateManager;
  private readonly engineListeners = new Set<(msg: ChatExtToWebviewMessage) => void>();
  private lastActiveTabId: string | undefined;
  private diffTracker: import('../chat/diff/IDiffTracker').IDiffTracker | null = null;
  private readonly contextUsageDeps: ContextUsageDeps = {
    getOrCreateEngine: () => this.getEngine(), peekEngine: () => this.engine,
    getTabId: () => this.getEngine().getActiveTabId(),
    getTracker: () => this.contextUsageTracker,
    getFlags: () => this.countedFlags,
    getCompactor: () => this.sessionCompactor,
    sendToWebview: (msg) => this.sendToWebview(msg),
    getModelId: () => getLlmModelConfig(),
  };

  constructor(
    private readonly extensionUri: vscode.Uri, private readonly mcpManager: IServerManager,
    private readonly workspaceRoot: string, private readonly secrets?: vscode.SecretStorage,
    private readonly workspaceState?: vscode.Memento, private readonly extensionContext?: vscode.ExtensionContext,
    private readonly engineSessionConfig?: EngineSessionClientConfig,
  ) {
    this.extensionContext = extensionContext;
    this.sessionCompactor = createSessionCompactor(secrets, workspaceRoot);
    this.webviewSink = new WebviewSink({ getView: () => this.view, stamper: this.originStamper, recordEngineRun: (msg) => this.stateManager?.recordEngineRunFromMessage(msg) });
    this.stateManager = new ChatStateManager(workspaceRoot, workspaceState, this.extensionContext, (msg) => this.sendToWebview(msg), () => this.getEngine());
    this.statusManager = new ChatStatusManager(mcpManager, secrets, (msg) => this.sendToWebview(msg));
    this.modelManager = new ChatModelManager((msg) => this.sendToWebview(msg), this.secrets, this.extensionContext?.globalState);
    this.disposables.push(this.stateManager);
    // dot 8.6 Muc 5: a spawned tab carries the REAL model — never an empty label.
    wireWebviewTabManager((msg) => this.sendToWebview(msg as ChatExtToWebviewMessage),
      () => { const m = getLlmModelConfig(); return m && m !== 'auto' ? m : undefined; });
    // dot 8.3.1: Settings fires this after a profile mutation → picker refresh, no reload.
    this.disposables.push(vscode.commands.registerCommand("sdlcAgents.refreshChatModels",
      () => { void this.modelManager.sendModels(); void this.statusManager.sendCombinedStatus(); }));
  }

  /** SA4E-183: Set the DiffTracker for file change tracking. */
  setDiffTracker(tracker: import('../chat/diff/IDiffTracker').IDiffTracker): void { this.diffTracker = tracker; }

  resolveWebviewView(webviewView: vscode.WebviewView, _context: vscode.WebviewViewResolveContext, _token: vscode.CancellationToken): void {
    this.view = webviewView;
    setupChatPanelView(webviewView, this.extensionUri, (msg) => this.routeMessage(msg), () => { this.view = undefined; }, (v) => this.webviewSink.flushTo(v), () => { void this.statusManager.sendCombinedStatus(); }, (e) => this.onConfigChange(e), this.mcpManager, this.disposables);
  }

  notifyLlmStatusChanged(status: "connected" | "disconnected"): void {
    console.log(`[ChatPanel] notifyLlmStatusChanged: ${status}, view=${!!this.view}`);
    this.statusManager.notifyLlmStatusChanged(status);
  }

  saveChatState(state: { tabs: unknown[]; activeTabId: string; messageHistory?: string[] }): void {
    if (state.activeTabId) this.lastActiveTabId = state.activeTabId;
    this.stateManager.saveChatState(state);
    // SA4E-369 round-6: the webview's tab list (id + name) reaches the peer registry on every save (then SA4E-182 usage).
    syncPeerTabNames(state.tabs as ReadonlyArray<{ id?: unknown; name?: unknown }>, this.workspaceRoot);
    updateContextUsageFromSavedState(this.contextUsageDeps, state);
  }

  /** SA4E-445: clear ALL chat history — webview + persisted state + engine + session evidence. */
  clearAllChatHistory(): Promise<ClearChatHistoryResult> {
    return clearProviderChatHistory({ getEngine: () => this.getEngine(), stateManager: this.stateManager, sendToWebview: (msg) => this.sendToWebview(msg), getTracker: () => this.contextUsageTracker, getFlags: () => this.countedFlags });
  }

  sendContextUsage(tabId: string): void {
    this.sendToWebview({ type: "chat:contextUsage", payload: this.contextUsageTracker.getUsagePayload(tabId) });
  }

  getContextUsageTracker(): ContextUsageTracker { return this.contextUsageTracker; }

  onEngineMessage(listener: (msg: ChatExtToWebviewMessage) => void): vscode.Disposable {
    this.engineListeners.add(listener);
    return { dispose: () => { this.engineListeners.delete(listener); } };
  }

  /** SA4E-423/425 (Wave 6A): resume a durable engine run (emits ResumeSummary). */
  resumeEngineRun(threadId: string, runId?: string) { return this.getEngine().resumeEngineRunForThread(threadId, runId); }

  /** Programmatically send a user prompt through the real SDLC Chat routeMessage path. */
  submitProgrammaticPrompt(text: string, opts?: ProgrammaticChatOptions): Promise<ProgrammaticChatResult> {
    return runProgrammaticChatPrompt(text, {
      focusView: () => vscode.commands.executeCommand("sdlcChatPanel.focus"),
      onEngineMessage: (l) => this.onEngineMessage(l), routeMessage: (m) => this.routeMessage(m),
      resolveTabId: (r) => this.resolveProgrammaticTabId(r),
      getEnginePin: (t) => this.getEngine().getEnginePin(t),
      getContextUsage: (t) => { syncResolvedWindowIfAny(this.contextUsageDeps); return this.contextUsageTracker.getUsagePayload(t); },
      cancelTurn: (t) => this.cancelEngineTurn(t),
    }, opts);
  }

  /** SA4E-445: cancel is tab-scoped — abort only the active turn on timeout (OI-04). */
  private cancelEngineTurn(tabId: string): void {
    try { this.getEngine().cancel(tabId, "current_only"); } catch { /* best-effort cancel on timeout */ }
  }

  /** Read-only diagnostics of live backend/LLM config and engine pin (never secret values). */
  getChatDiagnostics(): Promise<ChatDiagnosticsSnapshot> {
    return collectProviderChatDiagnostics({ mcpManager: this.mcpManager, workspaceRoot: this.workspaceRoot, engineSessionConfig: this.engineSessionConfig, resolveTabId: () => this.resolveProgrammaticTabId(), getEnginePin: this.engine ? (id) => this.engine!.getEnginePin(id) : undefined });
  }

  private resolveProgrammaticTabId(requested?: string): string {
    return resolveTabIdFromSources({ requested, engineTabId: this.engine?.getActiveTabId()?.trim(), turnTabId: this.originStamper.currentTurnTabId(), lastActiveTabId: this.lastActiveTabId });
  }

  dispose(): void {
    this.engine?.dispose();
    this.disposables.forEach(d => d.dispose());
    this.disposables = [];
  }

  private routeMessage(msg: ChatWebviewToExtMessage): void {
    routeWebviewMessage({ noteUserMessage: (t) => this.originStamper.noteUserMessage(t), saveChatState: (p) => this.saveBuiltinChatState(p), onReady: () => handleReadyMessage(this.readyDeps()), dispatch: (m) => { void this.handleMessage(m); } }, msg);
  }

  /** SA4E-369 round-6b: the REAL hot path — routeMessage wires the state manager directly, so peer-name sync lives HERE. */
  private saveBuiltinChatState(payload: { tabs: unknown[]; activeTabId: string; messageHistory?: string[] }): void {
    if (payload.activeTabId) this.lastActiveTabId = payload.activeTabId;
    this.stateManager.saveChatState(payload);
    syncPeerTabNames(payload.tabs as ReadonlyArray<{ id?: unknown; name?: unknown }>, this.workspaceRoot);
  }

  private readyDeps(): ReadyMessageDeps {
    return {
      sendCombinedStatus: () => this.statusManager.sendCombinedStatus(), sendModels: () => this.modelManager.sendModels(),
      restoreChatState: () => this.stateManager.restoreChatState(), sendSteeringInfo: () => this.stateManager.sendSteeringInfo(),
      sendAgentsInfo: () => this.stateManager.sendAgentsInfo(), sendSkillsInfo: () => this.stateManager.sendSkillsInfo(),
      runInitialContextUsage: () => sendInitialContextUsage(this.contextUsageDeps),
    };
  }

  private onConfigChange(e: vscode.ConfigurationChangeEvent): void {
    applyChatConfigChange(e, { peekEngine: () => this.engine, getSecrets: () => this.secrets, sendModels: () => this.modelManager.sendModels(), sendCombinedStatus: () => this.statusManager.sendCombinedStatus(), workspaceRoot: this.workspaceRoot, getActiveTabId: () => this.engine?.getActiveTabId?.() });
  }

  private sendToWebview(msg: ChatExtToWebviewMessage): void { recordLiveContextUpdate(this.contextUsageTracker, msg); this.webviewSink.send(msg); }

  private getEngine(): PiWorkflowAdapter {
    if (!this.engine) this.engine = createChatEngine(this.mcpManager, this.workspaceRoot, this.secrets, (msg) => this.sendToWebview(msg), this.engineListeners, this.engineSessionConfig, (w) => { syncDetectedContextWindow(this.contextUsageDeps, w); });
    return this.engine;
  }

  private getMessageHandler(): MessageHandler {
    if (!this.messageHandler) {
      this.messageHandler = new MessageHandler(() => this.getEngine(), (msg) => this.sendToWebview(msg), this.workspaceRoot, (ct) => pickChatContext(this.workspaceRoot, (m) => this.sendToWebview(m), ct), () => pickAttachmentFiles((m) => this.sendToWebview(m)), (code, filePath) => applyCodeToEditor(code, filePath), (code) => insertCodeToEditor(code), (model) => setLlmModelConfig(model), () => this.updateContextUsageAfterTurn(), () => this.stateManager.broadcastInitialState(), () => this.contextUsageTracker, () => this.contextUsageTracker.getUsagePayload(this.contextUsageDeps.getTabId()).maxTokens, () => this.countedFlags, () => this.secrets, () => this.extensionContext?.globalState, () => { void this.modelManager.sendModels(); void this.statusManager.sendCombinedStatus(); });
    }
    return this.messageHandler;
  }

  private handleMessage(msg: ChatWebviewToExtMessage): Promise<void> {
    return dispatchToMessageHandler({ handle: (m) => this.getMessageHandler().handle(m), sendToWebview: (m) => this.sendToWebview(m), engineListeners: this.engineListeners }, msg);
  }

  /** SA4E-182: context usage after each LLM turn — returns the promise so callers/tests can await it. */
  private updateContextUsageAfterTurn(): Promise<void> { return updateContextUsageAfterTurn(this.contextUsageDeps); }
}