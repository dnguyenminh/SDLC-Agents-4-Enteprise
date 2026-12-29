/**
 * PiWorkflowAdapter core — state, wiring (SEC-289-03 gateHandler), and simple
 * store/probe accessors. Turn orchestration lives in
 * ./adapter-session-turns.ts and ./adapter-legacy-turns.ts.
 */
import { PiWorkflowEngine } from '../pi-workflow';
import { PiStateStore } from '../pi-workflow-state-store.js';
import { PiProvider } from '../pi-provider.js';
import type { IServerManager } from '../../types/server-types';
import type { ChatExtToWebviewMessage, AutopilotMode } from '../../chat-panel/message-protocol';
import { McpBridge } from '../../mcp/mcp-bridge';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import { StreamHandler } from '../../mcp/stream-handler';
import { ToolApprovalGate } from '../../chat/engine/ToolApprovalGate';
import { CommandPatternMatcher } from '../../chat/engine/CommandPatternMatcher';
import type { LlmProvider } from '../../mcp/llm-provider';
import { detectContextWindowEarlyHelper, getDetectedContextWindowHelper } from '../pi-adapter-context-probe.js';
import type { RemoteCheckpointerStore } from '../checkpointer-adapter.js';
import { debugError } from '../../debug-logger';
import * as vscode from 'vscode';
import { buildEngineSessionConfig } from '../session-host/engine-pin.js';
import { getSessionHostEnginePin } from '../session-host/registry.js';
import type { EngineSessionClientConfig, EngineSessionPin } from '../session-host/types.js';
import type { EngineResumePayload } from '../../pi-agent/engine-session-client.js';
import { EngineRunLifecycleTracker } from './engine-lifecycle.js';
import { purgeSessionEvidence, cleanupExpiredEvidenceStores } from '../session-host/session-evidence-store.js';
import { executeSelectAgent, type SelectAgentResult } from './select-agent.js';
import { buildAdapterGateHandler, purgeAdapterEvidence, syncApprovalThreadState } from './adapter-core-helpers.js';

/**
 * Real adapter exposing legacy LangGraphEngine surface on top of PiWorkflowEngine.
 * Handles SEC-289-03 gateHandler, state threading, and tool integration.
 */
export class AdapterCore {
  protected readonly mcpBridge: McpBridge;
  protected readonly streamHandler: StreamHandler;
  protected readonly engine: PiWorkflowEngine;
  protected readonly store = new PiStateStore();
  protected readonly onEvent: (msg: ChatExtToWebviewMessage) => void;
  protected readonly workspaceRoot: string;
  protected readonly engineSessionConfig?: EngineSessionClientConfig;
  protected readonly onContextWindowDetected?: (windowSize: number) => void;
  protected llmProvider?: LlmProvider;
  protected secrets?: vscode.SecretStorage;
  protected contextProbeState = { probeDone: false, detectedWindow: undefined };
  protected turnInFlight: Promise<void> | undefined;
  protected pendingTurnImages?: import('../session-host/types.js').TurnImage[];
  protected turnCancelReject: ((reason: Error) => void) | undefined;

  public readonly hookEngine = {
    firePromptSubmit: async (_text: string, _streamHandler?: StreamHandler) => {},
    fireAgentStop: async (_streamHandler?: StreamHandler) => {},
    fireAgentStart: async (_agentId: string) => {},
    fireToolApprovalResponse: async (_toolCallId: string, _approved: boolean) => {},
  };
  public readonly approvalGate: ToolApprovalGate;
  public readonly commandPatternMatcher: CommandPatternMatcher;
  protected readonly engineLifecycle: EngineRunLifecycleTracker;
  protected autopilotMode: AutopilotMode = 'autopilot';

  setAutopilotMode(mode: AutopilotMode): void {
    this.autopilotMode = mode;
  }

  protected readonly activeAgents = new Map<string, {
    agentId: string; role: string; personaBody?: string;
    declaredTools?: string[]; delegation?: boolean; accessMode?: 'read-only' | 'write';
    doneCriteria?: string[]; checks?: string[]; stopRules?: string[]; maxLoopAdjustRetries?: number;
  }>();

  constructor(opts: {
    mcpManager: IServerManager;
    workspaceRoot: string;
    onEvent: (msg: ChatExtToWebviewMessage) => void;
    llmProvider?: LlmProvider;
    checkpointerStore?: RemoteCheckpointerStore;
    secrets?: vscode.SecretStorage;
    models?: import('@earendil-works/pi-ai').MutableModels;
    engineSessionConfig?: EngineSessionClientConfig;
    onContextWindowDetected?: (windowSize: number) => void;
  }) {
    this.onEvent = opts.onEvent;
    this.workspaceRoot = opts.workspaceRoot;
    this.engineSessionConfig = buildEngineSessionConfig(opts.mcpManager, opts.engineSessionConfig);
    this.onContextWindowDetected = opts.onContextWindowDetected;
    this.llmProvider = opts.llmProvider;
    this.secrets = opts.secrets;
    this.mcpBridge = new McpBridge(opts.mcpManager);
    setWorkerFindingsKb(this.mcpBridge);
    this.streamHandler = new StreamHandler((msg) => this.onEvent(msg));
    this.commandPatternMatcher = new CommandPatternMatcher();
    this.approvalGate = new ToolApprovalGate({
      onStateChange: (snapshot) => syncApprovalThreadState(this.store.activeTab, snapshot),
    });
    this.engineLifecycle = new EngineRunLifecycleTracker({
      engineSessionConfig: this.engineSessionConfig,
      onEvent: (msg) => this.onEvent(msg),
      approvalGate: this.approvalGate,
      getMode: () => this.autopilotMode,
    });
    try { cleanupExpiredEvidenceStores(this.workspaceRoot); } catch {}
    const gateHandler = buildAdapterGateHandler(
      this.approvalGate, this.commandPatternMatcher, () => this.autopilotMode, (msg) => this.onEvent(msg),
    );

    this.engine = new PiWorkflowEngine({
      gateHandler,
      remoteStore: opts.checkpointerStore,
      provider: opts.models ? new PiProvider() : undefined,
      models: opts.models,
    });
  }

  getStreamHandler(): StreamHandler { return this.streamHandler; }
  setLlmProvider(provider: LlmProvider | undefined): void {
    this.llmProvider = provider;
    this.contextProbeState = { probeDone: false, detectedWindow: undefined };
  }
  getChatHistory(): any[] { return this.store.getHistory(); }
  setChatHistory(messages: any[], activeTabId = this.store.activeTab): void { this.store.setHistory(messages, activeTabId); }
  switchActiveTab(tabId: string): void { this.store.switchTab(tabId); }
  async listAvailableTools(): Promise<Array<{ name: string; description?: string; inputSchema?: unknown }>> {
    try { return await this.mcpBridge.listTools(); }
    catch (err) { debugError('[PiWorkflowAdapter] listAvailableTools failed', err as Error); return []; }
  }
  getModelContextWindow(): number | undefined { return this.engine.getProvider().getModelContextWindow?.(); }
  async detectContextWindowEarly(): Promise<void> {
    await detectContextWindowEarlyHelper(this.llmProvider, this.contextProbeState);
    const detected = this.getDetectedContextWindow();
    if (typeof detected === 'number' && detected > 0) {
      try { this.onContextWindowDetected?.(detected); } catch { /* non-fatal */ }
    }
  }
  getDetectedContextWindow(): number | undefined { return getDetectedContextWindowHelper(this.llmProvider, this.contextProbeState); }
  getWorkspaceRoot(): string { return this.workspaceRoot; }
  getActiveTabId(): string { return this.store.activeTab; }
  getEnginePin(threadId?: string): Promise<EngineSessionPin | undefined> {
    return getSessionHostEnginePin(this.workspaceRoot, threadId || this.store.activeTab || 'CHAT');
  }
  resumeEngineRunForThread(threadId: string, runId?: string): Promise<EngineResumePayload | undefined> {
    return this.engineLifecycle.resumeEngineRunForThread(threadId, runId);
  }
  resume(threadId: string): void { void this.resumeEngineRunForThread(threadId); }
  async handleApproval(_decision: string, _feedback?: string): Promise<void> {}
  async listPersistedPipelines(): Promise<any[]> { return this.store.all().filter((s) => s.pipelineStatus === 'paused'); }
  getCurrentNodeStates(): any[] { return []; }
  async selectAgent(agentId: string | null): Promise<SelectAgentResult> { return executeSelectAgent(this, agentId); }

  cancel(tabId?: string): void {
    const target = tabId ?? this.store.activeTab;
    const isActive = target === this.store.activeTab;
    if (isActive) this.store.setActiveTabPipelineStatus('CANCELLED');
    if (target) this.engineLifecycle.finishTabRun(target, 'CANCELLED', 'cancelled by user');
    if (isActive) {
      const reject = this.turnCancelReject;
      this.turnCancelReject = undefined;
      if (reject) reject(new Error('PI_TURN_CANCELLED'));
    }
  }

  async clearChat(tabId?: string): Promise<void> {
    const t = tabId ?? this.store.activeTab;
    this.store.setHistory([], t);
    if (t) await purgeSessionEvidence(t, this.workspaceRoot, this.mcpBridge);
  }

  dispose(): void {
    this.engineLifecycle.finishAllRuns('COMPLETED', 'adapter disposed');
    this.approvalGate.dispose();
    try { this.streamHandler.dispose(); } catch (err) { debugError(`[PiWorkflowAdapter] streamHandler dispose: ${(err as Error).message}`); }
    purgeAdapterEvidence(this.store.activeTab, this.activeAgents.keys(), this.workspaceRoot, this.mcpBridge);
    this.store.clear();
  }
}