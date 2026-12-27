/**
 * SA4E-369 — the peer SESSION seam: the turn executor, the session-creation
 * request, the provider context and the approval handler.
 * (Split out of types.ts — "separate models" rule, TDD §4.2.)
 */
import type { SessionHostLlm, SessionTurnOptions } from '../session-host/types.js';

export interface PeerToolApprovalRequest {
  toolUseId: string;
  toolName: string;
  input: Record<string, unknown>;
  /** Receiving tab id — stamped by the create-host extension. */
  tabId?: string;
}

/** Fail-closed approval handler for peer turns (D6 Option A, §7.6 L3). */
export interface PeerToolApprovalHandler {
  requestApproval(req: PeerToolApprovalRequest): Promise<{ approved: boolean; reason?: string }>;
}

/**
 * Turn executor surface the bus needs from the session host (D1 consume-as-is,
 * §6.2). The gateway narrows the real SessionHost.promptTurn signature.
 */
export interface PeerSessionTurnExecutor {
  // SA4E-391: opts carries turnOrigin AND (now) images for multimodal peers.
  // SA4E-445: toolCalls lets dispatch detect an intent-only turn (no tool used)
  // and send one continuation to an auto-spawned worker.
  // SA4E-445: onToolEvent streams live tool activity (start/end) so the
  // receiving tab's transcript shows — and exports — the worker's tool calls.
  promptTurn(
    text: string,
    opts?: SessionTurnOptions,
    onToolEvent?: (e: import('../pi-event-mapper.js').ToolLiveEvent) => void,
    /** A4: live worker reasoning deltas, forwarded to the worker tab. */
    onThinking?: (text: string) => void,
  ): Promise<{
    text: string;
    toolCalls?: ReadonlyArray<unknown>;
    stopReason?: string;
    /** SA4E-445: structured guard-trip metadata for the worker work loop. */
    tripped?: boolean;
    tripReason?: string;
    /**
     * SA4E-445 FIX: the ABSOLUTE context estimate of the session after the
     * turn (the counter the 70% headroom brake measures). The worker loop
     * carries it into the next turn; the UI shows it as the tab's usage.
     */
    usedTokens?: number;
  }>;
  /**
   * SA4E-445 D1: abort the in-flight turn of this tab (watchdog timeout /
   * user cancel). The dispatch loop re-arms it at every tool boundary so a
   * stopped worker really stops instead of continuing with the next tool.
   */
  abort?(): Promise<void>;
  /**
   * SA4E-445 PHẦN 9 (CC4) — the fail-open LLM of this tab.
   *
   * It is used ONLY for the compaction digest (the summary of the thinking
   * that the context eviction destroys). Undefined → the digest falls back to
   * the deterministic heuristic.
   */
  compactLlm?: SessionHostLlm;
  /**
   * SA4E-454 dot 8.5 Muc 3 — the REAL deep compaction of the worker session
   * (Pi SDK `AgentSession.compact()`): `TOKEN_HEADROOM_REACHED` on a HIGH
   * window compacts and CONTINUES the work loop instead of forcing synthesis.
   * Undefined → the loop keeps the synthesis fallback.
   */
  compact?(customInstructions?: string): Promise<{ summary?: string; tokensBefore?: number; tokensAfter?: number }>;
}

/**
 * Session-creation request built from ONE registry entry (SEC-08).
 * Identity fields (workspace/tab/agent/role) come from the registry; the
 * provider context (baseUrl/apiKey/mcpBridge) is INJECTED at the gateway
 * seam (session-gateway.ts) from the first host creation's SessionHostOptions
 * — the registry NEVER carries credentials (they are process-wide settings +
 * SecretStorage, not per-tab state).
 */
export interface PeerSessionRequest {
  workspaceRoot: string;
  providerId: string;
  configuredModelId: string;
  role: string;
  activeAgentId: string;
  tabId: string;
  peerApprovalGate?: PeerToolApprovalHandler;
  /**
   * SA4E-445 item 1: persona body from the registry entry (agent specialty
   * prompt) — forwarded to SessionHostOptions so peer workers run with it.
   */
  personaBody?: string;
  /**
   * SA4E-445 item 3: explicit peer-worker marker (registry spawnedByPeer).
   * Forwarded to SessionHostOptions so the loadout can decide the peer tool
   * set without guessing from tabId shape.
   */
  isPeerWorker?: boolean;
  /**
   * SA4E-445 AA3: the PARENT tab of this worker (the owner of the verified
   * findings). The `submit_finding` tool falls back to it when the agent-run
   * registry has no row for this tab yet (manual `peer_spawn_tab`).
   */
  parentTabId?: string;
  /** SA4E-445: verifier marker (registry isVerifier) — lean host, no skeleton. */
  isVerifier?: boolean;
  /** SA4E-445 P2 (§11.9): read-only review worker — loadout strips write tools. */
  readOnly?: boolean;
  /** SA4E-445: recursion depth (0 = user tab) — forwarded to the loadout. */
  depth?: number;
  /** Provider context — injected by the gateway seam, never by the registry. */
  baseUrl?: string;
  apiKey?: string;
  mcpBridge?: unknown;
  nCtxDetected?: number;
  /**
   * SA4E-454 m3 Bug #5: real `message_end` usage sink, forwarded to the
   * host options so a WORKER's live usage reaches its own tab gauge.
   */
  onContextUsage?: (usedTokens: number, maxTokens?: number) => void;
}

/**
 * SA4E-369 UAT layer-3 fix: window-global provider context captured from the
 * FIRST SessionHostOptions (wirePeerSession) — the same proven inputs the
 * user path passes. Without it, a peer turn dispatching to a tab with NO
 * cached host could not resolve a model (keyless: no gateway baseUrl →
 * PI_MODEL_UNRESOLVED; cloud: no key → "Provider is not configured") and the
 * task died as PEER_003 in the receiving tab.
 */
export interface PeerProviderContext {
  providerId?: string;
  baseUrl?: string;
  apiKey?: string;
  configuredModelId?: string;
  mcpBridge?: unknown;
  nCtxDetected?: number;
  /**
   * SA4E-454 m3 Bug #5: tab-aware live-usage sink — the gateway wraps it
   * with the REQUEST's tabId so each worker host reports to its own tab.
   */
  onContextUsage?: (tabId: string, usedTokens: number, maxTokens?: number) => void;
}

/** Transport seam (D4): the ONLY session integration the peer module needs. */
export interface PeerSessionGateway {
  ensureSessionHost(req: PeerSessionRequest): Promise<PeerSessionTurnExecutor>;
  evictSessionHost(workspaceRoot: string, tabId: string): void;
}
