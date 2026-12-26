/**
 * PiWorkflowAdapter core — state, wiring (SEC-289-03 gateHandler), and the
 * simple store/probe accessors. Turn orchestration lives in
 * ./adapter-session-turns.ts and ./adapter-legacy-turns.ts.
 */
import { PiWorkflowEngine } from '../pi-workflow';
import { PiStateStore } from '../pi-workflow-state-store.js';
import { PiProvider } from '../pi-provider.js';
import type { PipelineState } from '../types/pi-workflow-state.js';
import type { IServerManager } from '../../types/server-types';
import type { ChatExtToWebviewMessage, AutopilotMode } from '../../chat-panel/message-protocol';
import { McpBridge } from '../../mcp/mcp-bridge';
import { setWorkerFindingsKb } from '../peer/worker-findings-kb-port.js';
import { StreamHandler } from '../../mcp/stream-handler';
import { ToolApprovalGate } from '../../chat/engine/ToolApprovalGate';
import { CommandPatternMatcher } from '../../chat/engine/CommandPatternMatcher';
import type { LlmProvider } from '../../mcp/llm-provider';
import { createToolApprovalGateHandler } from '../pi-workflow-gate.js';
import { detectContextWindowEarlyHelper, getDetectedContextWindowHelper, type ContextProbeState } from '../pi-adapter-context-probe.js';
import { buildCredentialResolver, readProviderTurnConfig } from '../pi-provider-config-bridge.js';
import type { RemoteCheckpointerStore } from '../checkpointer-adapter.js';
import { debugLog, debugError } from '../../debug-logger';
import * as vscode from 'vscode';
import { readAgentInfos, parseAgentFrontmatter } from '../../chat-panel/ChatStateManager/fs-helpers.js';
import { normalizeAgentRole } from '../../pi-agent/role-normalize.js';
import { ensureSessionHost, evictSessionHost, getSessionHostEnginePin } from '../session-host/registry.js';
import {
  recordApprovalRequested, recordApprovalResolved,
  seedThreadState, threadStateOf,
} from '../session-host/thread-state-ledger.js';
import { buildEngineSessionConfig } from '../session-host/engine-pin.js';
import type { EngineSessionClientConfig, EngineSessionPin, SessionHostOptions } from '../session-host/types.js';
import type { EngineResumePayload } from '../../pi-agent/engine-session-client.js';
import { EngineRunLifecycleTracker } from './engine-lifecycle.js';
import { peerApprovalGateOrUndefined } from '../peer/runtime.js';
import { join } from 'node:path';
import { purgeSessionEvidence, cleanupExpiredEvidenceStores } from '../session-host/session-evidence-store.js';

interface AdapterOptions {
  mcpManager: IServerManager;
  workspaceRoot: string;
  onEvent: (msg: ChatExtToWebviewMessage) => void;
  llmProvider?: LlmProvider;
  checkpointerStore?: RemoteCheckpointerStore;
  secrets?: vscode.SecretStorage;
  /** DI: shared Models registry (tests inject the faux provider here). */
  models?: import('@earendil-works/pi-ai').MutableModels;
  /** SA4E-411 Wave 2: optional engine session/run pinning config (fail-open). */
  engineSessionConfig?: EngineSessionClientConfig;
  /** DEFECT-CHAT16K-07: notified as soon as detectContextWindowEarly() resolves a window. */
  onContextWindowDetected?: (windowSize: number) => void;
}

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
  /** SA4E-333: workspace root — was dropped at this boundary, now stored. */
  protected readonly workspaceRoot: string;
  protected readonly engineSessionConfig?: EngineSessionClientConfig;
  protected readonly onContextWindowDetected?: (windowSize: number) => void;
  protected llmProvider?: LlmProvider;
  protected secrets?: vscode.SecretStorage;
  protected contextProbeState: ContextProbeState = { probeDone: false };
  /** CONCURRENCY-FIX: serializes turns and reports busy instead of overlapping agent runs. */
  protected turnInFlight: Promise<void> | undefined;
  /**
   * SA4E-391 multimodal: images attached to the CURRENT turn. Turns are
   * single-flight (turnInFlight), so a transient per-turn field is safe —
   * runTurn sets it before dispatch, trySessionTurn reads it for promptTurn,
   * and it is cleared when the turn settles. Avoids threading `images` through
   * the abstract runTurnOnce signature and the legacy path.
   */
  protected pendingTurnImages?: import('../session-host/types.js').TurnImage[];
  /**
   * Cancel signal for the in-flight turn. cancel() rejects this so an awaited
   * turn stuck BEFORE/INSIDE promptTurn (dead endpoint, half-open socket,
   * pre-prompt probe) releases immediately — otherwise abortSessionHost alone
   * cannot free the single-flight chain and every later message stays queued
   * behind the zombie turn ("Finishing previous message" forever).
   */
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
  /** Fix J: live Autopilot/Supervised mode — read by the gate handler per request. */
  protected autopilotMode: AutopilotMode = 'autopilot';

  /** Fix J: MessageHandler forwards chat:setMode here so the gate honors it. */
  setAutopilotMode(mode: AutopilotMode): void {
    this.autopilotMode = mode;
  }

  /** SA4E-370 S2/S4: tracks which agent is active per tab (tabId -> { agentId, role, personaBody }). */
  protected readonly activeAgents = new Map<string, { agentId: string; role: string; personaBody?: string }>();

  constructor(opts: AdapterOptions) {
    this.onEvent = opts.onEvent;
    this.workspaceRoot = opts.workspaceRoot;
    this.engineSessionConfig = buildEngineSessionConfig(opts.mcpManager, opts.engineSessionConfig);
    this.onContextWindowDetected = opts.onContextWindowDetected;
    this.llmProvider = opts.llmProvider;
    this.secrets = opts.secrets;
    this.mcpBridge = new McpBridge(opts.mcpManager);
    // SA4E-445 v2.6: worker findings ingest/recall/purge use this bridge's KB.
    setWorkerFindingsKb(this.mcpBridge);
    this.streamHandler = new StreamHandler((msg) => this.onEvent(msg));
    this.commandPatternMatcher = new CommandPatternMatcher();
    // SA4E-411 P0-1: the gate's state changes ARE the thread's execution state —
    // every request/resolve is folded into the ThreadState ledger so the
    // checkpoint can restore "waiting for approval X" after a reload.
    this.approvalGate = new ToolApprovalGate({
      onStateChange: (snapshot) => this.syncApprovalThreadState(snapshot),
    });
    this.engineLifecycle = new EngineRunLifecycleTracker({
      engineSessionConfig: this.engineSessionConfig,
      onEvent: (msg) => this.onEvent(msg),
      approvalGate: this.approvalGate,
      getMode: () => this.autopilotMode,
    });
    try { cleanupExpiredEvidenceStores(this.workspaceRoot); } catch {}

    // SEC-289-03 + Fix J (§5d): mode-aware gate handler. Autopilot auto-approves
    // non-destructive tools (bash/write/edit); Supervised (and destructive ops
    // in any mode) block and surface Approve/Reject on the working bar —
    // otherwise the turn looks hung (UAT: every bash call pended an approval
    // nobody was ever asked for).
    const gateHandler = createToolApprovalGateHandler(this.approvalGate, this.commandPatternMatcher, {
      getMode: () => this.autopilotMode,
      onApprovalPending: (toolName, toolUseId) => {
        this.onEvent({
          type: 'chat:workingStatus',
          working: true,
          label: `Waiting approval: ${toolName} (auto-rejects on timeout)`,
        } as ChatExtToWebviewMessage);
        this.onEvent({
          type: 'chat:toolApprovalPending',
          toolId: toolUseId,
          toolName,
        } as ChatExtToWebviewMessage);
      },
    });

    this.engine = new PiWorkflowEngine({
      gateHandler,
      remoteStore: opts.checkpointerStore,
      provider: opts.models ? new PiProvider() : undefined,
      models: opts.models,
    });
  }

  getStreamHandler(): StreamHandler {
    return this.streamHandler;
  }

  setLlmProvider(provider: LlmProvider | undefined): void {
    this.llmProvider = provider;
    this.contextProbeState = { probeDone: false, detectedWindow: undefined };
  }

  getChatHistory(): any[] {
    return this.store.getHistory();
  }

  setChatHistory(messages: any[], activeTabId = this.store.activeTab): void {
    this.store.setHistory(messages, activeTabId);
  }

  switchActiveTab(tabId: string): void {
    this.store.switchTab(tabId);
  }

  async listAvailableTools(): Promise<Array<{ name: string; description?: string; inputSchema?: unknown }>> {
    try {
      return await this.mcpBridge.listTools();
    } catch (err) {
      debugError('[PiWorkflowAdapter] listAvailableTools failed', err as Error);
      return [];
    }
  }

  /**
   * SA4E-369 context-window bug fix: expose the resolved model's REAL context
   * window (BR-01 chain link #2 — the runtime pi-ai model registry value).
   * This is the authoritative source for the badge's maxTokens denominator.
   * The probe (getDetectedContextWindow / meta.n_ctx) is unreliable and must
   * NEVER be the primary value — only a fallback for providers that don't
   * expose a context window in their registry.
   */
  getModelContextWindow(): number | undefined {
    return this.engine.getProvider().getModelContextWindow?.();
  }

  async detectContextWindowEarly(): Promise<void> {
    await detectContextWindowEarlyHelper(this.llmProvider, this.contextProbeState);
    const detected = this.getDetectedContextWindow();
    if (typeof detected === 'number' && detected > 0) {
      try { this.onContextWindowDetected?.(detected); } catch { /* non-fatal */ }
    }
  }

  getDetectedContextWindow(): number | undefined {
    return getDetectedContextWindowHelper(this.llmProvider, this.contextProbeState);
  }

  /** Expose workspace root (SA4E-333) — chat can answer "where am I". */
  getWorkspaceRoot(): string {
    return this.workspaceRoot;
  }

  /** SA4E-370 S3: active tab id for per-tab session/context isolation. */
  getActiveTabId(): string {
    return this.store.activeTab;
  }

  /** SA4E-411 Wave 2 (Gap #2): delegate to cached SessionHost for pinned engine session/run. */
  getEnginePin(threadId?: string): Promise<EngineSessionPin | undefined> {
    return getSessionHostEnginePin(this.workspaceRoot, threadId || this.store.activeTab || 'CHAT');
  }

  /** SA4E-423/425 (Wave 6A): resume durable engine run for a thread and emit ResumeSummary to UI. */
  resumeEngineRunForThread(threadId: string, runId?: string): Promise<EngineResumePayload | undefined> {
    return this.engineLifecycle.resumeEngineRunForThread(threadId, runId);
  }

  async handleApproval(_decision: string, _feedback?: string): Promise<void> {}

  /**
   * SA4E-411 (12-Factor P0-1): fold the gate's pending-approval snapshot into
   * the thread-state ledger. The snapshot is authoritative and id-based, so the
   * fold is a diff: ids present now but absent before = requested; the reverse
   * = resolved (approved, rejected or timed out — the gate does not say which,
   * and from the state's point of view it no longer matters).
   */
  private syncApprovalThreadState(snapshot: Array<{ toolCallId: string; requestedAt: number }>): void {
    try {
      const threadId = this.store.activeTab;
      if (!threadId) return;
      const prev = threadStateOf(threadId)?.pendingApprovals ?? [];
      const prevIds = new Set(prev.map((p) => p.toolUseId));
      const nextIds = new Set(snapshot.map((s) => s.toolCallId));
      for (const s of snapshot) {
        if (!prevIds.has(s.toolCallId)) {
          recordApprovalRequested(threadId, {
            toolUseId: s.toolCallId, toolName: '', question: '', requestedAt: s.requestedAt,
          });
        }
      }
      for (const p of prev) {
        if (!nextIds.has(p.toolUseId)) recordApprovalResolved(threadId, p.toolUseId);
      }
    } catch (err) {
      // Bookkeeping must never break the approval flow (SEC-289-02 invariant).
      debugError('[PiWorkflowAdapter] thread-state approval sync failed', err as Error);
    }
  }

  /** SA4E-411 (12-Factor F12/P2-C): real paused-pipeline list from the state store. */
  async listPersistedPipelines(): Promise<any[]> {
    return this.store.all().filter((s) => s.pipelineStatus === 'paused');
  }
  getCurrentNodeStates(): any[] { return []; }

  async resume(threadId: string): Promise<void> {
    const loaded = await this.engine.loadPersistedState(threadId);
    if (!loaded) return;
    this.store.save(loaded.ticketKey, loaded as PipelineState);
    // SA4E-411 P0-1: rehydrate the in-flight execution state — seed the ledger
    // from the checkpoint and re-arm the gate's deferred promises so a pending
    // approval survives a reload instead of being silently dropped.
    const ts = (loaded as PipelineState).threadState;
    if (ts) {
      seedThreadState(threadId, ts);
      if (Array.isArray(ts.pendingApprovals) && ts.pendingApprovals.length > 0) {
        this.approvalGate.restorePending(
          ts.pendingApprovals.map((p) => ({ toolCallId: p.toolUseId, requestedAt: p.requestedAt })),
        );
      }
    }
  }

  /**
   * SA4E-370 S2: Real selectAgent wiring. Loads the agent file, parses v2
   * AgentInfo, injects the persona through all governance layers
   * (budget gate → auto-chunk → TurnBudgetGuard → context pipeline), sets
   * SessionHostOptions.role/phase from the agent definition, and activates
   * role-scoped loadout/skills/steering.
   *
   * F02: agentId must exist in the current agent list — otherwise rejected.
   * BR-07: fail-open on role scoping errors — base loadout, no crash.
   * BR-01/BR-02: persona injection goes through ALL governance layers; no bypass.
   */
  async selectAgent(agentId: string | null): Promise<{
    agentId: string | null;
    agentName: string;
    success: boolean;
    tabId: string;
    sessionRole?: string;
    sessionPhase?: string;
    error?: string;
  }> {
    const tabId = this.store.activeTab || 'CHAT';
    const previous = this.activeAgents.get(tabId);
    const previousAgentId = previous?.agentId ?? null;
    const previousAgentName = previous?.agentId ?? 'default';

    if (!agentId) {
      this.activeAgents.delete(tabId);
      this.onEvent({
        type: 'chat:agentSwitched',
        agentId: previousAgentId,
        agentName: previousAgentName,
        success: true,
        tabId,
      } as ChatExtToWebviewMessage);
      return { agentId: previousAgentId, agentName: previousAgentName, success: true, tabId };
    }

    // F02: validate agentId exists in current agent list
    const agents = readAgentInfos(this.workspaceRoot);
    const agentInfo = agents.find((a) => a.id === agentId);
    if (!agentInfo) {
      const msg = `Agent '${agentId}' not found. Keeping current agent.`;
      debugLog(`[PiWorkflowAdapter] selectAgent: ${msg}`);
      this.onEvent({
        type: 'chat:agentSwitched',
        agentId: previousAgentId,
        agentName: previousAgentName,
        success: false,
        tabId,
        error: msg,
      } as ChatExtToWebviewMessage);
      return { agentId: previousAgentId, agentName: previousAgentName, success: false, tabId, error: msg };
    }

    // Load + parse the agent file directly (single source of truth for v2 fields)
    const fs = require('fs');
    const agentFile = join(this.workspaceRoot, '.code-intel', 'agents', `${agentId}.md`);
    let content: string;
    try {
      content = fs.readFileSync(agentFile, 'utf-8');
    } catch (err) {
      const msg = `Failed to load agent '${agentId}': ${(err as Error).message}. Keeping current agent.`;
      debugLog(`[PiWorkflowAdapter] selectAgent: ${msg}`);
      this.onEvent({
        type: 'chat:agentSwitched',
        agentId: previousAgentId,
        agentName: previousAgentName,
        success: false,
        tabId,
        error: msg,
      } as ChatExtToWebviewMessage);
      return { agentId: previousAgentId, agentName: previousAgentName, success: false, tabId, error: msg };
    }

    let parsed: { name: string; description: string; role?: string; phase?: string; model?: string; capabilities?: string[]; advertise?: string; personaBody: string };
    try {
      parsed = parseAgentFrontmatter(content, agentId);
    } catch (err) {
      debugLog(`[PiWorkflowAdapter] selectAgent: parse fallback for ${agentId}: ${(err as Error).message}`);
      parsed = { name: agentId, description: '', personaBody: content };
    }

    // Evict any existing session for this tab so the new role/phase/persona take effect
    evictSessionHost(this.workspaceRoot, tabId);

    // Resolve provider config for ensureSessionHost
    // SA4E-369 UAT fix: ONE shared config read (dot keys + flat fallback) and
    // the per-provider gateway baseUrl — previously MISSING here, so a
    // host created by an agent switch could never resolve a gateway model
    // (keyless local providers would have failed PI_MODEL_UNRESOLVED here).
    const { providerId, baseUrl, configuredModelId } = readProviderTurnConfig();
    const resolver = this.secrets ? buildCredentialResolver(this.secrets) : undefined;
    const apiKey = resolver ? await resolver(providerId) : undefined;

    try {
      // SA4E-445 #4: agent files often omit `role:` (e.g. sm-agent.md has
      // `type: agent` + `phase:`). Derive the canonical role from the agent id
      // so the tab gets role='SM'/'DEV'/… instead of '' (fail-open loadout).
      const resolvedRole = parsed.role ?? normalizeAgentRole(agentId);
      const hostOpts: SessionHostOptions & { tabId: string } = {
        workspaceRoot: this.workspaceRoot,
        tabId,
        providerId,
        apiKey,
        baseUrl,
        configuredModelId,
        role: resolvedRole,      // FR-07: role from agent definition (or derived from id)
        phase: parsed.phase,    // FR-07: phase from agent definition
        personaBody: parsed.personaBody, // FR-01/FR-06: persona injected as system prompt
        activeAgentId: agentId,  // S4: track driving agent for badge + history
        // SA4E-391 peer collaboration: carry the agent's advertised capability
        // tags + blurb so peer_list can tell other agents what this tab can do.
        capabilities: parsed.capabilities,
        advertise: parsed.advertise,
        mcpBridge: this.mcpBridge,
        nCtxDetected: this.getDetectedContextWindow(),
        // SA4E-369 S-02 (a): user-path host creation carries the fail-closed
        // peer approval gate too (first-winner cache — see trySessionTurn).
        peerApprovalGate: peerApprovalGateOrUndefined(),
        engineSessionConfig: this.engineSessionConfig,
        ...this.engineLifecycle.buildHostCallbacks(tabId),
      };
      await ensureSessionHost(hostOpts);

      this.activeAgents.set(tabId, { agentId, role: resolvedRole, personaBody: parsed.personaBody });
      debugLog(`[PiWorkflowAdapter] selectAgent: tab=${tabId} agent=${agentId} role=${resolvedRole || '(default)'} phase=${parsed.phase ?? '(default)'}`);

      this.onEvent({
        type: 'chat:agentSwitched',
        agentId,
        agentName: parsed.name,
        success: true,
        tabId,
        sessionRole: resolvedRole,
        sessionPhase: parsed.phase,
      } as ChatExtToWebviewMessage);

      return { agentId, agentName: parsed.name, success: true, tabId, sessionRole: resolvedRole, sessionPhase: parsed.phase };
    } catch (err) {
      // BR-07: fail-open — keep current agent, return error, no crash
      const msg = `Agent switch failed: ${(err as Error).message}. Keeping current agent.`;
      debugError('[PiWorkflowAdapter] selectAgent wiring failed', err as Error);
      this.onEvent({
        type: 'chat:agentSwitched',
        agentId: previousAgentId,
        agentName: previousAgentName,
        success: false,
        tabId,
        error: msg,
      } as ChatExtToWebviewMessage);
      return { agentId: previousAgentId, agentName: previousAgentName, success: false, tabId, error: msg };
    }
  }

  /**
   * Cancel root-cause fix: flipping pipelineStatus only painted the UI while
   * the AgentSession kept streaming the in-flight LLM request and firing the
   * next ones (zombie turn — requests kept hitting the LLM server after the
   * user pressed Cancel). Now the active tab's host is ABORTED too: the SDK
   * settles the run (stopReason "aborted"), promptTurn resolves, and the
   * single-flight turn chain releases.
   */
  cancel(tabId?: string): void {
    // Cancel the TARGET tab (default: active). Cancelling a background tab must
    // NOT touch the active tab's pipeline status or single-flight turn chain.
    const target = tabId ?? this.store.activeTab;
    const isActive = target === this.store.activeTab;
    if (isActive) this.store.setActiveTabPipelineStatus('CANCELLED');
    if (target) {
      void this.engineLifecycle.finishTabRun(target, 'CANCELLED', 'cancelled by user');
      void import('../session-host/registry.js').then(m => m.abortSessionHost(this.workspaceRoot, target)).catch((e) => { console.debug(`[adapter-core] abortSessionHost failed (non-fatal): ${e}`); });
    }
    // Release the single-flight turn chain even when the host abort cannot
    // settle a stuck prompt (dead endpoint). runTurn races runTurnOnce against
    // this rejection, so rejecting here makes the current turn settle → its
    // .finally clears turnInFlight → the NEXT message is no longer queued.
    if (isActive) {
      const reject = this.turnCancelReject;
      this.turnCancelReject = undefined;
      if (reject) { reject(new Error('PI_TURN_CANCELLED')); }
    }
  }

  async clearChat(tabId = this.store.activeTab): Promise<void> {
    this.store.setHistory([], tabId);
    if (tabId) {
      await purgeSessionEvidence(tabId, this.workspaceRoot, this.mcpBridge);
    }
  }

  dispose(): void {
    void this.engineLifecycle.finishAllRuns('COMPLETED', 'adapter disposed');
    this.approvalGate.dispose();
    try { this.streamHandler.dispose(); } catch (err) { debugLog(`[PiWorkflowAdapter] streamHandler dispose: ${(err as Error).message}`); }
    const activeTab = this.store.activeTab;
    if (activeTab) {
      void purgeSessionEvidence(activeTab, this.workspaceRoot, this.mcpBridge);
    }
    for (const tabId of this.activeAgents.keys()) {
      if (tabId !== activeTab) {
        void purgeSessionEvidence(tabId, this.workspaceRoot, this.mcpBridge);
      }
    }
    this.store.clear();
  }
}
