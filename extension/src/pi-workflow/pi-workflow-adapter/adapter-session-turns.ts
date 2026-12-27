/**
 * PiWorkflowAdapter — session-first turn routing (SA4E-334 Option A).
 * SA4E-445 Vòng 2 (Lane F): heavy turn bodies live in sibling modules; this
 * class keeps the public API + thin wrappers (200 lines / 20 SLOC standard).
 */
import type { PipelineState } from '../types/pi-workflow-state.js';
import type { ChatExtToWebviewMessage, TurnCompletionReason } from '../../chat-panel/message-protocol';
import type { DrainedSteersBatch } from './session-turn-types.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { TurnImage } from '../session-host/types.js';
import { AdapterCore } from './adapter-core.js';
import { forwardToolLiveEvent } from './tool-live-events.js';
import { acquireUserTurnToken, type UserTurnToken } from '../peer/turn-busy.js';
import { maybeAutoDelegate } from './adapter-auto-delegate.js';
import { tryAgentSwitchPrefix } from './adapter-agent-prefix.js';
import { runTurn, type TurnArgs, type TurnRunnerCtx } from './adapter-turn-runner.js';
import { runSessionTurn, type SessionTurnArgs, type SessionTurnCtx } from './adapter-session-turn-stream.js';
import type { SessionTurnRetry } from './adapter-session-turn-types.js';
import { buildRetryArgs } from './adapter-session-turn-retry.js';
import { TurnAbortRegistry } from './adapter-turn-abort.js';

export abstract class AdapterSessionTurns extends AdapterCore {
  /** SA4E-445 — tabs that already auto-delegated this user turn (once per turn). */
  protected readonly autoDelegatedTabs = new Set<string>();

  /** SA4E-454 1D-2 + cancel-tab isolation: per-turn abort scope tagged by tab. */
  protected readonly turnAbort = new TurnAbortRegistry();
  private steerQueueHooks?: {
    drainPendingSteers?: (tabId: string) => DrainedSteersBatch | undefined;
    onTurnSettled?: (tabId: string, reason: TurnCompletionReason) => void;
  };
  /** SA4E-482: attach MessageHandler's steer/queue hooks to this adapter. */
  setSteerQueueHooks(hooks: {
    drainPendingSteers?: (tabId: string) => DrainedSteersBatch | undefined;
    onTurnSettled?: (tabId: string, reason: TurnCompletionReason) => void;
  }): void {
    this.steerQueueHooks = hooks;
  }

  /** Implemented by the legacy-path level (./adapter-legacy-turns.ts). */
  protected abstract runTurnOnce(state: PipelineState, chatInput: string, ticketKey: string, originTabId: string, abortSignal?: AbortSignal): Promise<void>;

  /** LangGraphEngine-compatible: invoke(ticketKey, phase, chatInput, intent?, autonomyLevel?, tabId?) */
  async invoke(ticketKey: string, phase: string, chatInput: string, _intent?: unknown, _autonomyLevel?: unknown, tabId?: string): Promise<void> {
    // SA4E-391 Bug 1: pin the turn's origin tab at SUBMIT time (store.activeTab is shared/mutable).
    const originTabId = tabId || this.store.activeTab || 'CHAT';
    const token = acquireUserTurnToken(originTabId); // Group C: tab is busy from ENQUEUE
    try {
      await this.invokeWithToken(token, ticketKey, phase, chatInput, tabId, originTabId);
    } finally {
      token.releaseIfUnbound();
    }
  }

  /** Body of `invoke`, run under the user-turn busy token. */
  private async invokeWithToken(token: UserTurnToken, ticketKey: string, phase: string, chatInput: string, tabId: string | undefined, originTabId: string): Promise<void> {
    // SA4E-391 cross-tab routing: pin the store's active tab to the SUBMITTING tab.
    if (tabId) this.store.switchTab(tabId);
    const state = this.store.stateFor(ticketKey);
    this.store.setActiveTicketKey(ticketKey);
    state.currentPhase = phase || state.currentPhase;
    if (phase) state.phaseScoped = true; // SA4E-445 Vòng 6: explicit phase ⇒ phase-scoped host
    state.chatHistory = this.store.getHistory() || state.chatHistory;
    await this.runTurn(state, chatInput, ticketKey, undefined, undefined, originTabId, token);
  }

  // SA4E-391 multimodal: `delegationOnly` = images for peer_send forwarding only.
  async invokeChat(chatInput: string, images?: TurnImage[], delegationOnly?: boolean, tabId?: string): Promise<void> {
    const originTabId = tabId || this.store.activeTab || 'CHAT'; // SA4E-391 Bug 1: capture the SUBMITTING tab
    const token = acquireUserTurnToken(originTabId); // Group C: busy from ENQUEUE
    try {
      await this.invokeChatWithToken(token, chatInput, images, delegationOnly, tabId, originTabId);
    } finally {
      token.releaseIfUnbound();
    }
  }

  /** Body of `invokeChat`, run under the user-turn busy token. */
  private async invokeChatWithToken(token: UserTurnToken, chatInput: string, images: TurnImage[] | undefined, delegationOnly: boolean | undefined, tabId: string | undefined, originTabId: string): Promise<void> {
    if (tabId) this.store.switchTab(tabId);
    // SA4E-445 #4: `/<role>-agent` prefix switches the active agent (e.g. `/sm-agent`).
    const stripped = await this.tryAgentSwitchPrefix(chatInput);
    if (stripped !== undefined) chatInput = stripped;
    const tab = originTabId;
    const state = this.store.get(tab) || this.store.chatStateFor(tab);
    this.store.setActiveTicketKey(state.ticketKey);
    await this.runTurn(state, chatInput, state.ticketKey, images, delegationOnly, originTabId, token);
  }

  /** SA4E-445 #4 — switch the active agent on a `/<role>-agent` prefix (best-effort). */
  private async tryAgentSwitchPrefix(input: string): Promise<string | undefined> {
    return tryAgentSwitchPrefix(input, (agentId) => this.selectAgent(agentId));
  }

  /** SA4E-454 — auto-delegate a large task to headless workers (fails open). */
  private async maybeAutoDelegate(tabId: string, chatInput: string, streamId: string, signal?: AbortSignal): Promise<string | undefined> {
    // PiStateStore.histories is keyed by tabId, NOT ticketKey.
    const history = this.store.getHistory(tabId);
    return maybeAutoDelegate({
      mcpBridge: this.mcpBridge, llmProvider: this.llmProvider, workspaceRoot: this.workspaceRoot,
      getDetectedContextWindow: () => this.getDetectedContextWindow(),
      autoDelegatedTabs: this.autoDelegatedTabs,
      emitPlan: (t) => { const s = this.streamHandler.forTab(tabId); s.emitToken('pi', `${t}\n\n`, streamId); s.flush(); },
      onEvent: (msg) => this.onEvent(msg),
      abortSignal: signal, // the turn's OWN signal (a queued turn may have replaced the registry's)
      history,
    }, tabId, chatInput);
  }

  /** The explicit context of the turn runner (the class state stays owned here). */
  private turnRunnerCtx(): TurnRunnerCtx {
    const self: AdapterSessionTurns = this;
    return {
      get turnInFlight() { return self.turnInFlight; },
      set turnInFlight(v: Promise<void> | undefined) { self.turnInFlight = v; },
      get pendingTurnImages() { return self.pendingTurnImages; },
      set pendingTurnImages(v: TurnImage[] | undefined) { self.pendingTurnImages = v; },
      get turnCancelReject() { return self.turnCancelReject; },
      set turnCancelReject(v: ((reason: Error) => void) | undefined) { self.turnCancelReject = v; },
      get abortController() { return self.turnAbort.value; }, // SA4E-454 1D-2: 429 cooldown abort
      set abortController(v: AbortController | undefined) { self.turnAbort.value = v; },
      autoDelegatedTabs: this.autoDelegatedTabs,
      streamHandler: this.streamHandler,
      onEvent: (msg) => this.onEvent(msg),
      runTurnOnce: (state, chatInput, ticketKey, originTabId, sig) => this.runTurnOnce(state, chatInput, ticketKey, originTabId, sig),
      onTurnSettled: (tabId, reason) => this.steerQueueHooks?.onTurnSettled?.(tabId, reason),
    };
  }

  /** Serialize the turn (FIFO queue + the cancel race). */
  private async runTurn(
    state: PipelineState,
    chatInput: string,
    ticketKey: string,
    images?: TurnImage[],
    delegationOnly?: boolean,
    originTabId: string = this.store.activeTab || 'CHAT',
    token?: UserTurnToken
  ): Promise<void> {
    // SA4E-454: FRESH per-turn AbortController, tagged with its origin tab.
    const turnAbort = this.turnAbort.begin(originTabId);
    const args: TurnArgs = { state, chatInput, ticketKey, images, delegationOnly, originTabId, token, abortSignal: turnAbort.signal };
    try {
      return await runTurn(this.turnRunnerCtx(), args);
    } finally {
      this.turnAbort.clearIf(turnAbort);
    }
  }

  /** Forward live tool activity to the sidebar tool-block UI (./tool-live-events.ts). */
  protected postToolLiveEvent(e: ToolLiveEvent, turnTabId?: string): void {
    const originTabId = turnTabId ?? this.streamHandler.getOriginTabId();
    // SA4E-391 Bug 2: flush the buffered tokens BEFORE the tool call (order).
    this.streamHandler.flush();
    forwardToolLiveEvent((msg) => {
      this.onEvent(originTabId ? ({ ...msg, originTabId } as ChatExtToWebviewMessage) : msg);
    }, e);
  }

  /** The explicit context of ONE session turn (the class state stays owned here). */
  private sessionTurnCtx(args: SessionTurnArgs): SessionTurnCtx {
    const self: AdapterSessionTurns = this;
    return {
      workspaceRoot: this.workspaceRoot, secrets: this.secrets, mcpBridge: this.mcpBridge,
      engineSessionConfig: this.engineSessionConfig,
      engineLifecycle: this.engineLifecycle,
      streamHandler: this.streamHandler.forTab(args.originTabId), // per-turn view: no shared origin
      store: this.store,
      activeAgents: this.activeAgents,
      get pendingTurnImages() { return self.pendingTurnImages; },
      get contextProbeState() { return self.contextProbeState; },
      onContextWindowDetected: this.onContextWindowDetected,
      onEvent: (msg) => this.onEvent(msg),
      getDetectedContextWindow: () => this.getDetectedContextWindow(),
      getModelContextWindow: () => this.engine?.getProvider()?.getModelContextWindow?.(), // engine-guarded (dot 8.4)
      detectContextWindowEarly: () => this.detectContextWindowEarly(),
      maybeAutoDelegate: (tabId, chatInput, streamId, signal) => this.maybeAutoDelegate(tabId, chatInput, streamId, signal),
      llmProvider: this.llmProvider,
      postToolLiveEvent: (e) => this.postToolLiveEvent(e, args.originTabId),
      retryTurn: (retry?: SessionTurnRetry) => this.retryTurnWith(args, retry),
      drainPendingSteers: () => this.steerQueueHooks?.drainPendingSteers?.(args.originTabId),
    };
  }

  /**
   * SA4E-334 Option A: route the turn through a real AgentSession. Returns
   * true when handled; false ⇒ the caller uses the legacy engine fallback.
   */
  protected async trySessionTurn(
    state: PipelineState, chatInput: string, ticketKey: string, role: string,
    timeoutMs = 0, turnStreamId: string, originTabId: string, isRetry = false, retry?: SessionTurnRetry,
    abortSignal: AbortSignal | undefined = this.turnAbort.signal,
  ): Promise<boolean> {
    // SA4E-454 1D-2: the REAL abort signal of the running turn (never a fresh one per retry).
    const args = buildRetryArgs({ state, chatInput, ticketKey, role, timeoutMs, turnStreamId, originTabId }, isRetry, retry, abortSignal);
    return runSessionTurn(this.sessionTurnCtx(args), args);
  }

  /** SA4E-454 1D-2: a 429 retry/fallback re-runs the same turn with overrides. */
  private retryTurnWith(args: SessionTurnArgs, retry?: SessionTurnRetry): Promise<boolean> {
    return this.trySessionTurn(args.state, args.chatInput, args.ticketKey, args.role, args.timeoutMs, args.turnStreamId, args.originTabId, true, retry, args.abortSignal);
  }

  /** SA4E-482 (OI-04): abort active scope only (`current_only`) or all scopes (`all`). */
  cancel(tabId?: string, scope: "current_only" | "all" = "all"): void {
    if (scope === "current_only" && tabId) this.turnAbort.cancelCurrentOnly(tabId);
    else this.turnAbort.cancelAll(tabId);
    super.cancel(tabId);
  }
}
