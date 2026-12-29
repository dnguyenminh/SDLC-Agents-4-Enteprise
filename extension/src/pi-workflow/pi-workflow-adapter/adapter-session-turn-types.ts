/**
 * SA4E-445 — the shared TYPES of the session-first turn path.
 *
 * The turn body lives in ./adapter-session-turn-stream.ts; its helpers live
 * in the sibling modules. The contracts below are shared by all of them so
 * the context stays explicit (no hidden globals, no mixin).
 */
import type { ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';
import type { PipelineState } from '../types/pi-workflow-state.js';
import type { ToolLiveEvent } from '../pi-event-mapper.js';
import type { SessionTurnResult, TurnImage } from '../session-host/types.js';
import type { EngineSessionClientConfig } from '../session-host/types.js';
import type { StreamHandler } from '../../mcp/stream-handler';
import type { McpBridge } from '../../mcp/mcp-bridge.js';
import type { EngineRunLifecycleTracker, TurnStepHandle } from './engine-lifecycle.js';
import type { ContextProbeState } from '../pi-adapter-context-probe.js';
import type { DrainedSteersBatch, StreamLoopOutcome } from './session-turn-types.js';
import type { LlmProvider } from '../../mcp/llm-provider';
import type * as vscode from 'vscode';

/** The store surface the session turn needs (the history mirror + the save). */
export interface SessionTurnStore {
  getHistory(tabId?: string): any[] | undefined;
  setHistory(history: any[], tabId?: string): void;
  save(ticketKey: string, state: PipelineState): void;
}

/** The explicit context of ONE session turn. */
export interface SessionTurnCtx {
  workspaceRoot: string;
  secrets?: vscode.SecretStorage;
  mcpBridge: McpBridge;
  engineSessionConfig?: EngineSessionClientConfig;
  engineLifecycle?: EngineRunLifecycleTracker;
  streamHandler: StreamHandler;
  store: SessionTurnStore;
  activeAgents?: Map<string, {
    agentId?: string; personaBody?: string;
    declaredTools?: string[]; delegation?: boolean; accessMode?: 'read-only' | 'write';
    doneCriteria?: string[]; checks?: string[]; stopRules?: string[]; maxLoopAdjustRetries?: number;
  }>;
  pendingTurnImages?: TurnImage[];
  contextProbeState: ContextProbeState;
  onContextWindowDetected?: (windowSize: number) => void;
  onEvent: (msg: ChatExtToWebviewMessage) => void;
  getDetectedContextWindow: () => number | undefined;
  /**
   * SA4E-454 dot 8.4: the RESOLVED MODEL's context window (the registry
   * value) — the fallback of the probe when detection failed, so the
   * thinking-cap recovery notice never says "tier unknown" (dogfood
   * 2026-12-16 L8: the LMStudio probe lagged while the host knew 32K).
   */
  getModelContextWindow?: () => number | undefined;
  detectContextWindowEarly: () => Promise<void>;
  /** `signal` = the abort signal of THIS turn (never the registry's current one). */
  maybeAutoDelegate: (tabId: string, chatInput: string, streamId: string, signal?: AbortSignal) => Promise<string | undefined>;
  llmProvider?: LlmProvider;
  postToolLiveEvent: (e: ToolLiveEvent) => void;
  retryTurn: (retry?: SessionTurnRetry) => Promise<boolean>;
  /** SA4E-482: optional safe-boundary steer drain callback for this tab. */
  drainPendingSteers?: () => DrainedSteersBatch | undefined;
}

/** The per-retry overrides of ONE session turn (SA4E-454 1D-2). */
export interface SessionTurnRetry {
  overrideModelId?: string;
  fallbackIndex?: number;
  /**
   * SA4E-454 dot 8.4.1 Muc 5: the `[AUTO-DELEGATION]` summary of the turn
   * being retried (context-overflow self-heal) — the retry must NOT lose it
   * (the tab is already in `autoDelegatedTabs`, so a re-delegation returns
   * undefined and the 7.759-char worker summary collapsed to the 45-char
   * original request, dogfood 2026-12-16 11:40 `01a27d26`).
   */
  autoDelegation?: string;
}

/** The arguments of ONE session turn. */
export interface SessionTurnArgs {
  state: PipelineState;
  chatInput: string;
  ticketKey: string;
  role: string;
  timeoutMs: number;
  turnStreamId: string;
  originTabId: string;
  isRetry: boolean;
  /** SA4E-454 1D-2: abort signal for user Stop during 429 cooldown. */
  abortSignal?: AbortSignal;
  /** SA4E-454 1D-2: session-scoped model override (never a global settings write). */
  overrideModelId?: string;
  /** SA4E-454 1D-2: next absolute index into the configured fallback model list. */
  fallbackIndex?: number;
  /** SA4E-454 dot 8.4.1 Muc 5: the preserved `[AUTO-DELEGATION]` summary (overflow retry). */
  preservedAutoDelegation?: string;
}

/** The mutable state of ONE session turn (engine step + the delegation summary, dot 8.4.1 Muc 5). */
export interface TurnState {
  engineStep?: TurnStepHandle;
  /** SA4E-454 dot 8.4.1 Muc 5: the `[AUTO-DELEGATION]` summary of this turn (survives an overflow retry). */
  autoDelegation?: string;
}

/** The DONE outcome of ONE turn (the report of the turn). */
export type DoneOutcome = Extract<StreamLoopOutcome<SessionTurnResult>, { kind: 'done' }>;

/** The prompt plan of ONE turn (the delegation summary + the loop budget). */
export interface TurnPlan {
  effectivePrompt: string;
  maxContinues: number;
  autoDelegation?: string;
}
