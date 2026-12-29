/**
 * Public option/result types and the session governance decisions
 * (SA4E-355) for the PiAgentSessionHost.
 */
import type { PeerToolApprovalHandler } from '../peer/types.js';
import type { EngineResumePayload, EngineSessionClientConfig, EngineSessionPin } from '../../pi-agent/engine-session-client.js';
import type { SessionTurnOptions, SessionTurnResult } from './types-turn.js';
import type { EngineSseEvent } from '../../pi-agent/engine-sse-client.js';
import type { PatchApprovalGate, StagedPatchExecutionResult, StagedPatchInput } from '../../pi-agent/engine-patch-bridge.js';

export type { EngineSessionClientConfig, EngineSessionPin, EngineSseEvent };

export interface SessionHostOptions {
  workspaceRoot: string;
  providerId: string;
  apiKey?: string;
  baseUrl?: string;
  /** Raw configured model ('' / 'auto' allowed — resolved inside). */
  configuredModelId?: string;
  /**
   * SA4E-355 UC-02 (BR-07): pipeline role for scoped skills/steering.
   * Absent/unknown role fails open — nothing is filtered away.
   */
  role?: string;
  /** SA4E-355 UC-02: pipeline phase for steering scoping (unmapped phase → shared-* only). */
  phase?: string;
  /**
   * SA4E-445 Vòng 6 (Trụ cột 3): the host is an EXPLICIT phase-scoped SDLC
   * ticket host (`invoke(ticketKey, phase, …)`) — it keeps the FULL prompt and
   * the FULL project context. The plain-chat host leaves it UNSET (its
   * `phase` is only the chat DEFAULT 'requirements', not an explicit phase).
   */
  phaseScoped?: boolean;
  /** SA4E-355 UC-01/BR-12: provider-detected context window (meta.n_ctx) when available. */
  nCtxDetected?: number;
  /** DI: prebuilt managers (tests use inMemory variants). */
  sessionManager?: unknown;
  settingsManager?: unknown;
  resourceLoader?: unknown;
  /**
   * SA4E-360 (§4.6): optional loopback MCP bridge for the skeleton supply +
   * read_method. Absent ⇒ DEGRADED_NO_SKELETON + INDEX_UNAVAILABLE steering
   * (fail-safe, never crash).
   */
  mcpBridge?: unknown;
  /** SA4E-370 S2: agent persona body injected as system prompt content. */
  personaBody?: string;
  /** SA4E-370 S2/S4: id of the agent driving this session (for history tagging + badge). */
  activeAgentId?: string;
  /** SA4E-391 peer collaboration: structured capability tags from the agent
   *  file (e.g. ['design','architecture']). Published in peer_list so peers
   *  can filter on who can help with what. */
  capabilities?: string[];
  /** SA4E-391 peer collaboration: free-form "what I do / ask me for …" blurb
   *  from the agent file. Published in peer_list for peer selection. */
  advertise?: string;
  /** SA4E-488: declarative tool allowlist from the agent file frontmatter (`tools: [...]`). */
  declaredTools?: string[];
  /** SA4E-488: declarative delegation flag from the agent file frontmatter (`delegation: true|false`). */
  delegation?: boolean;
  /** SA4E-488: declarative loop contract fields from the agent file frontmatter. */
  doneCriteria?: string[];
  checks?: string[];
  stopRules?: string[];
  /** SA4E-488: max Adjust follow-ups when declared checks have not passed yet (default 2). */
  maxLoopAdjustRetries?: number;
  /**
   * SA4E-369: owning chat tab id (registry key workspaceRoot+tabId). Optional
   * here because the session-host registry requires it at its own boundary.
   */
  tabId?: string;
  /**
   * SA4E-445 item 3: explicit marker that this tab is a peer-spawned worker
   * (created by peer_spawn_tab / peer_spawn_parallel). Replaces the fragile
   * `tabId.length > 20` heuristic — the user's coordinator tab also has a
   * UUID tabId, so the heuristic produced false positives and stripped
   * peer_spawn_* from the coordinator on 16K. Workers get NO peer_* tools;
   * the coordinator keeps them on every tier.
   */
  isPeerWorker?: boolean;
  /**
   * SA4E-445 AA3: the PARENT tab of a peer worker (the owner of the verified
   * findings). The `submit_finding` tool falls back to it when the agent-run
   * registry has no row for this tab yet.
   */
  parentTabId?: string;
  /**
   * SA4E-445: true for verifier workers (round-2 finding verification). Their
   * host skips the skeleton entirely — they verify cited file:line, not
   * navigate the repo — leaving the whole window for the findings + tools.
   */
  isVerifier?: boolean;
  /**
   * SA4E-445 P2 (§11.9): true for READ-ONLY review workers — the tool loadout
   * strips write/edit/shell so a review tier cannot mutate the repo.
   */
  readOnly?: boolean;
  /**
   * SA4E-454 Part 1: access mode — 'read-only' strips write/edit tools,
   * 'write' (default) allows all tools. Derived from strategy decision.
   */
  accessMode?: 'read-only' | 'write';
  /**
   * SA4E-445: recursion depth of this tab (0 = user/coordinator tab, 1 = worker,
   * 2 = sub-worker, …). The loadout keeps peer_* tools while depth < MAX_PEER_DEPTH
   * so sub-agents can delegate further (recursive team), then stops.
   */
  depth?: number;
  /**
   * SA4E-369 SEC-01/C1 L3 (D6 Option A): fail-closed approval handler for
   * peer-triggered turns. Absent ⇒ peer-turn tool calls are blocked.
   */
  peerApprovalGate?: PeerToolApprovalHandler;
  /** Tab manager for peer_spawn_tab and peer_close_tab context isolation. */
  tabManager?: import('../peer/types.js').PeerTabManager;
  /** SA4E-411 Wave 2 (Gap #2): optional backend engine client config for session/run pinning (fail-open). */
  engineSessionConfig?: EngineSessionClientConfig;
  /** SA4E-421 (Wave 4): inject compact <scratchpad> format hint even when no engine pin is active. */
  enableScratchpadHint?: boolean;
  /** SA4E-421 (Wave 4): opt-in strict mode — fail/abort when a tool call lacks a valid <scratchpad>. */
  strictScratchpad?: boolean;
  /** SA4E-411 Wave 5 (Gap #5): subscribe to durable SSE stream when engineSessionConfig + runId exist (default true). */
  enableEngineSse?: boolean;
  /** SA4E-411 Wave 5 (Gap #5): callback for durable /api/engine/runs/:runId/events frames. */
  onEngineEvent?: (event: EngineSseEvent) => void;
  /** SA4E-411 Wave 5 (Gap #5): callback invoked when SSE_GAP triggers automatic resumeEngineRun(). */
  onEngineResync?: (payload: EngineResumePayload) => void;
  /** SA4E-417 (Wave 6A): approval gate for staged patch writes (defaults fail-closed). */
  patchApprovalGate?: PatchApprovalGate;
  /** SA4E-454 1D-1: sink for the SDK auto-retry events → `chat:workingStatus`. */
  onWorkingStatus?: (working: boolean, label: string) => void;
  /** SA4E-488: structured telemetry emitted by the declarative loop check extension. */
  onLoopTelemetry?: (event: import('./declarative-loop-extension.js').LoopTelemetryEvent) => void;
  /** SA4E-454 m3 Bug #5: sink for the REAL `message_end` usage → live context gauge. */
  onContextUsage?: (usedTokens: number, maxTokens?: number) => void;
  /** SA4E-445 FIX #8: the current user chat input (for compaction anchoring). */
  chatInput?: string;}

/** SA4E-391 multimodal: one image attached to a user turn (pi-ai ImageContent). */
/** The per-turn contracts (options + result) live in types-turn.ts. */
export {
  type SessionTurnOptions,
  type SessionTurnResult,
  type TurnImage,
} from './types-turn.js';

/**
 * SA4E-445 PHẦN 9 (CC4) — the minimal LLM surface of a session host.
 *
 * It is used ONLY for the COMPACTION DIGEST (RUN-LOG #43/#44): the digest is
 * the summary of the thinking that the context eviction is about to destroy.
 * The surface is structurally identical to `mcp/llm-provider` and to the
 * `BriefLlm` of the peer module, so the provider can be passed as-is.
 */
export interface SessionHostLlm {
  chat(
    messages: Array<{ role: string; content: string }>,
    options?: { maxTokens?: number; signal?: AbortSignal; disableThinking?: boolean }
  ): Promise<string>;
}

export interface SessionHost {
  promptTurn(
    text: string,
    onToken?: (t: string) => void,
    onToolEvent?: (e: import('../pi-event-mapper.js').ToolLiveEvent) => void,
    onThinking?: (t: string) => void,
    opts?: SessionTurnOptions
  ): Promise<SessionTurnResult>;
  getSessionFile(): string | undefined;
  /** SA4E-411 Wave 2 (Gap #2): returns the pinned backend engine session/run when available. */
  getEnginePin?(): EngineSessionPin | undefined;
  /** SA4E-411 Wave 5 (Gap #5): stage -> approve -> apply/discard patch against /api/engine. */
  executeStagedPatch?(patchInput: StagedPatchInput, approvalGate: PatchApprovalGate): Promise<StagedPatchExecutionResult>;
  /** Abort the in-flight turn (the SDK settles aborted runs with "aborted"). */
  abort(): Promise<void>;
  dispose(): void;
  /** SA4E-445 coordinator gate: shrink/restore the ACTIVE tool set of the tab
   * while it awaits its spawned children (best-effort, SDK-side). */
  setCoordinatorGate?(closed: boolean): void;
  /** SA4E-454: lock/restore write & edit on the main session when accessMode === 'read-only'. */
  setReadOnlyAccess?(readOnly: boolean): void;
  /** SA4E-454 1D-2: session-scoped model switch (`setModel(..., {persist:false})`, never global). */
  setModelId?(modelId: string): Promise<boolean>;
  /**
   * SA4E-454 dot 8.5 Muc 4 — the RESOLVED window of THIS host (`budget.nCtx`).
   * The stream loop's FIRST source for the thinking-cap tier (the probe and
   * the legacy engine window read undefined on the session-first path ⇒
   * `(tier unknown)` + a 4.000c cut on a 32K coordinator, `dfbfb54d`).
   */
  getContextWindow?(): number;
  /** SA4E-454 m3 Bug #6: `/compact` — Pi SDK `AgentSession.compact()` on this tab's live session. */
  compact?(customInstructions?: string): Promise<{ summary?: string; tokensBefore?: number; tokensAfter?: number }>;
  /**
   * SA4E-445 PHẦN 9 (CC4) — the fail-open LLM of this host.
   *
   * It is used ONLY for the compaction digest (the summary of the thinking
   * that the eviction destroys). `undefined` → the digest falls back to the
   * deterministic heuristic (the compaction NEVER fails because of it).
   */
  compactLlm?: SessionHostLlm;
}

/**
 * SA4E-355 Task 6 (UC-06, OI-1): session behavior tier resolved from the
 * REAL nCtx (window-based primary — deterministic on the actual constraint,
 * not the model name). Applies the binary classifyTier rule
 * (nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD → small) onto the 3-tier behavior
 * scale from FSD §3.6.4: small ≤ 16,384; medium < 128,000; large ≥ 128,000.
 *
 * (The implementation lives in types-tier.ts — one concern per file.)
 */
export {
  LARGE_CONTEXT_WINDOW_THRESHOLD,
  resolveSessionTier,
  resolveShouldCompress,
  type SessionTier,
} from './types-tier.js';