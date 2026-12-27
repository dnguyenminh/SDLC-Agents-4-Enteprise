/**
 * SA4E-369 — peer/approval wiring for the session host (Phase 5 code
 * standards refactor: extracted verbatim from create-host.ts). Assembles the
 * shared turn-origin tracker (SEC-01/C1 L2), the fail-closed approval-gate
 * session extension (SEC-01/C1 L3, D6 Option A) and the fail-safe peer
 * singleton init + registry tools (D4). Pure wiring — behavior unchanged.
 */
import { debugLog } from '../../debug-logger';
import type { InlineExtension } from '@earendil-works/pi-coding-agent';
import type { PeerBus } from '../peer/bus.js';
import { createPeerApprovalExtension } from '../peer/approval.js';
import { ensurePeerRuntimeForTab, getPeerTabManager, initPeerRuntime } from '../peer/runtime.js';
import { CONTEXT_TIER_128K } from './window-scaling-policy.js';
import { getSessionHostGatewayContext, setSessionHostGatewayContext } from '../peer/session-gateway.js';
import { capabilitiesForModel, mergeCapabilities } from '../peer/model-capabilities.js';
import { buildPeerTools, type PeerToolDefinition } from '../peer/tools.js';
import { createNegotiator } from '../peer/negotiator-factory.js';
// SA4E-445 — STATIC import, not a lazy `require()`: a CJS require of a
// sibling `.ts` file resolves only in the bundled CJS output and THROWS under
// an ESM consumer. The throw was swallowed by the fail-open catch below, so
// the brief LLM silently became `undefined` (no persona compression, no LLM
// task brief) — a silent degradation, never a visible failure.
import { createProviderByType } from '../../mcp/providers';
import type { BriefLlm } from '../peer/subagent-prompt.js';
import type { PeerToolApprovalHandler, PeerProviderContext, PeerRegistryRegistration, TurnOriginTracker } from '../peer/types.js';
import type { SessionHostLlm, SessionHostOptions } from './types.js';

/** SA4E-445 — fail-open LLM for subagent task-brief generation.
 *  REUSES the chat session's LLM config (provider / model / baseUrl / apiKey) so
 *  the brief uses the SAME model as the conversation — never the global settings
 *  and never a different connection target. */
export function resolveBriefLlm(opts: SessionHostOptions): BriefLlm | undefined {
  try {
    const secrets = {
      get: async () => opts.apiKey,
      store: async () => undefined,
      delete: async () => undefined,
    } as unknown as import('vscode').SecretStorage;
    const provider = createProviderByType(
      opts.providerId as never,
      secrets,
      opts.configuredModelId,
      undefined,
      opts.baseUrl,
      opts.baseUrl
    );
    return provider as unknown as BriefLlm;
  } catch {
    return undefined;
  }
}

/** Peer wiring bundle consumed by create-host (one per session host). */
export interface PeerSessionWiring {
  /** Shared origin cell — promptTurn stamps it, approval gate reads it. */
  turnOriginTracker: TurnOriginTracker;
  /** Resource-loader extensionFactories (fail-closed peer gate, AC8-safe). */
  extensionFactories: InlineExtension[];
  /** peer_list / peer_send / peer_status — auto in every tab's pool (D4). */
  peerToolDefs: PeerToolDefinition[];
  /**
   * SA4E-445 PHẦN 9 (CC4) — the fail-open LLM of this host.
   *
   * It is used ONLY for the compaction digest (RUN-LOG #43/#44). Undefined
   * when the provider cannot be resolved → the digest uses the heuristic.
   */
  compactLlm?: SessionHostLlm;
}

/** The registry identity of this tab (the peer identity + its capabilities). */
function peerIdentityOf(opts: SessionHostOptions, providerId: string): PeerRegistryRegistration & { tabId: string } {
  return {
    tabId: opts.tabId ?? '',
    workspaceRoot: opts.workspaceRoot,
    providerId,
    configuredModelId: opts.configuredModelId ?? '',
    activeAgentId: opts.activeAgentId ?? '',
    agentName: opts.activeAgentId ?? 'Chat',
    role: opts.role ?? '',
    // SA4E-391: publish BOTH the agent-declared capability tags (from the
    // agent file, e.g. ['design','architecture']) AND the model-derived
    // ones (e.g. 'vision' from a vision model) so a delegating agent can
    // pick the right collaborator for ANY task, not just images.
    capabilities: mergeCapabilities(opts.capabilities, capabilitiesForModel(opts.configuredModelId)),
    // Free-form blurb so a peer understands HOW to ask this agent for help.
    advertise: opts.advertise,
    model: opts.configuredModelId ?? 'auto',
    status: 'idle',
  };
}

/**
 * The provider context captured from the FIRST SessionHostOptions.
 *
 * SA4E-369 UAT layer-3 fix: capture the SAME provider context this host
 * was created with — a peer turn dispatching to a tab with no cached
 * host needs the gateway baseUrl + credentials + bridge to create one
 * exactly like a user turn (first-winner capture, I-1).
 */
function providerContextOf(opts: SessionHostOptions, providerId: string): PeerProviderContext {
  return {
    providerId,
    baseUrl: opts.baseUrl,
    apiKey: opts.apiKey,
    configuredModelId: opts.configuredModelId,
    mcpBridge: opts.mcpBridge,
    nCtxDetected: opts.nCtxDetected,
    // SA4E-454 dot 8 (Bug #5 wiring): attach the live-usage sink AT CAPTURE
    // time — the first-winner guard in setProviderContext would otherwise
    // swallow it forever and every worker tab's gauge stayed at 0.
    ...(opts.onContextUsage ? { onContextUsage: liveContextSink(initPeerRuntime().bus) } : {}),
  };
}

/**
 * SA4E-454 m3 Bug #5: tab-aware live-usage sink — a worker host's real
 * `message_end` usage is emitted on the peer bus as `peer:context` under
 * the WORKER's own tab id, so the webview gauge of that tab updates live.
 */
function liveContextSink(bus: PeerBus): PeerProviderContext['onContextUsage'] {
  return (tabId, usedTokens, maxTokens) => {
    const count = Math.max(0, Math.floor(usedTokens));
    if (count <= 0 || !tabId) return;
    try {
      bus.emit('peer:context', { tabId, tokenCount: count, maxTokens: maxTokens && maxTokens > 0 ? maxTokens : CONTEXT_TIER_128K });
    } catch { /* the gauge must never break the turn */ }
  };
}

/** Registers this tab's peer identity + session-creation inputs (I-1). */
function ensurePeerIdentity(opts: SessionHostOptions, providerId: string): PeerBus {
  // SA4E-454 dot 8.4.1 Muc 3: the COORDINATOR (non-worker) host re-captures the
  // provider context on every host creation (force) — a worker host keeps the
  // first-winner rule so it can never overwrite the coordinator's credentials.
  const rt = ensurePeerRuntimeForTab(peerIdentityOf(opts, providerId), providerContextOf(opts, providerId), {
    force: opts.isPeerWorker !== true,
  });
  // SA4E-454 m3 Bug #5: wire the live-usage sink into the captured provider context.
  if (opts.onContextUsage) setSessionHostGatewayContext({ ...getSessionHostGatewayContext(), onContextUsage: liveContextSink(rt.bus) });
  return rt.bus;
}

/** The peer singletons + this tab's registry identity (idempotent, I-1). */
function buildPeerSingletons(
  opts: SessionHostOptions, providerId: string,
): { peerToolDefs: PeerToolDefinition[]; compactLlm?: SessionHostLlm } {
  const empty: { peerToolDefs: PeerToolDefinition[]; compactLlm?: SessionHostLlm } = { peerToolDefs: [] };
  try {
    const bus = ensurePeerIdentity(opts, providerId);
    // SA4E-445 PHẦN 9 (CC4): the LLM is resolved for the compaction digest
    // even when the tab has no peer tools (a WORKER tab has no peer_* tools —
    // it still needs the digest LLM).
    const llm = resolveBriefLlm(opts);
    if (!opts.tabId) return { ...empty, compactLlm: llm };
    // Group C: the negotiator is built PER SESSION (tab manager and BriefLlm only exist now).
    const tabManager = opts.tabManager ?? getPeerTabManager();
    const negotiate = createNegotiator({ bus, tabManager, llm });
    const peerToolDefs = buildPeerTools(opts.tabId, bus, tabManager, llm, negotiate);
    return { peerToolDefs, compactLlm: llm };
  } catch (err) {
    // Fail-safe: any peer failure never blocks session creation (chat first).
    debugLog(`[PiSessionHost] peer runtime init skipped: ${(err as Error).message}`);
    return empty;
  }
}

/**
 * Wires all session-host peer integration: shared origin tracker +
 * approval-gate extension + registry singletons and their tools.
 */
export function wirePeerSession(opts: SessionHostOptions, providerId: string): PeerSessionWiring {
  const turnOriginTracker: TurnOriginTracker = { current: 'user' };
  // SEC-01/C1 L3 (D6 Option A): peer-turn tool calls route through the
  // fail-closed approval gate, active ONLY when turnOrigin === 'peer'; user
  // turns never reach the gate (AC8). Wired even if peer init fails below.
  //
  // SA4E-445: AUTO-SPAWNED WORKERS (isPeerWorker) are INTERNAL agents spawned
  // by the coordinator to do the user's task — there is NO human in the loop to
  // click approve, so the fail-closed gate would block every tool call (30s
  // timeout → auto-deny → turn terminates at the first tool call, empty reply).
  // The coordinator's spawn IS the authorization, so workers skip the gate.
  const extensionFactories: InlineExtension[] = opts.isPeerWorker
    ? []
    : [createPeerApprovalExtension(turnOriginTracker, opts.peerApprovalGate, opts.tabId ?? '')];
  const { peerToolDefs, compactLlm } = buildPeerSingletons(opts, providerId);
  return { turnOriginTracker, extensionFactories, peerToolDefs, compactLlm };
}
