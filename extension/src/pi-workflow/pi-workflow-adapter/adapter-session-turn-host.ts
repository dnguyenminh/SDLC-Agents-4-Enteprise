/**
 * SA4E-445 — the session host of ONE turn (credentials + host options).
 *
 * The host is the real AgentSession (workspace-local .jsonl transcript so
 * billion-context pairs its .acp.json sidecar). The key-requiring providers
 * fail closed (the legacy path reports PI_CREDENTIALS_MISSING); the keyless
 * local endpoints proceed (the session host seeds the keyless gateway auth).
 */
import type { PipelineState } from '../types/pi-workflow-state.js';
import type { ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';
import type { SessionHost, SessionHostOptions } from '../session-host/types.js';
import { providerRequiresApiKey, buildCredentialResolver, readProviderTurnConfig } from '../pi-provider-config-bridge.js';
import { peerApprovalGateOrUndefined } from '../peer/runtime.js';
import { getAgentPersonaDigestSync } from '../peer/agent-persona-digest.js';
import { CONTEXT_TIER_128K } from '../session-host/window-scaling-policy.js';
import type { SessionTurnCtx } from './adapter-session-turn-types.js';

/** The provider configuration of ONE turn (shared config read + credentials). */
export interface TurnProviderConfig {
  providerId: string;
  baseUrl?: string;
  configuredModelId?: string;
  apiKey?: string;
  /** PI-MODEL-FALLBACK: ordered fallback model ids from settings. */
  fallbackModelIds?: string[];
}

/** ONE shared config read for both turn paths + the credential resolver. */
export async function readTurnProviderConfig(ctx: SessionTurnCtx): Promise<TurnProviderConfig> {
  const { providerId, baseUrl, configuredModelId, fallbackModelIds } = readProviderTurnConfig();
  const resolver = ctx.secrets ? buildCredentialResolver(ctx.secrets) : undefined;
  const apiKey = resolver ? await resolver(providerId) : undefined;
  return { providerId, baseUrl, configuredModelId, apiKey, fallbackModelIds };
}

/** Does this provider need an API key for the session path? */
export function providerKeyMissing(cfg: TurnProviderConfig): boolean {
  return providerRequiresApiKey(cfg.providerId) && !cfg.apiKey;
}

/**
 * SA4E-454 1D-1: the Pi SDK auto-retry events (observed in the session pump)
 * surface as chat:workingStatus for THIS tab — the spinner stays up during
 * a retry cooldown and only clears on final failure.
 */
function workingStatusSink(ctx: SessionTurnCtx, tabId: string): (working: boolean, label: string) => void {
  return (working, label) => {
    ctx.onEvent({ type: 'chat:workingStatus', working, label, tabId } as ChatExtToWebviewMessage);
  };
}

/** SA4E-488: stream structured declarative loop telemetry to the Sidebar Chat `PLAN` / `ENOUGH?` panel. */
function loopTelemetrySink(ctx: SessionTurnCtx, tabId: string): (event: import('../session-host/declarative-loop-extension.js').LoopTelemetryEvent) => void {
  return (event) => {
    const activeAgent = ctx.activeAgents?.get(tabId);
    ctx.onEvent({
      type: 'chat:loopState',
      tabId,
      retry: event.retry,
      maxRetries: event.maxRetries,
      elapsedMs: event.elapsedMs,
      sources: event.sources,
      episodicEvents: event.episodicEvents,
      done: event.done,
      missing: [...event.missing],
      checks: [...(activeAgent?.checks ?? [])],
      doneCriteria: [...(activeAgent?.doneCriteria ?? [])],
    } as ChatExtToWebviewMessage);
  };
}

/**
 * SA4E-454 m3 Bug #5: the REAL `message_end` usage of THIS tab surfaces as a
 * `tab:contextUpdate` after EVERY assistant step (realtime gauge — the
 * webview applies the payload to `payload.tabId`, so worker tabs get their
 * own numbers too).
 */
function contextUsageSink(ctx: SessionTurnCtx, tabId: string): (usedTokens: number, maxTokens?: number) => void {
  return (usedTokens, maxTokens) => {
    const detected = typeof ctx.getDetectedContextWindow === 'function' ? ctx.getDetectedContextWindow() : undefined;
    const max = typeof maxTokens === 'number' && maxTokens > 0
      ? maxTokens
      : (typeof detected === 'number' && detected > 0 ? detected : CONTEXT_TIER_128K);
    const pct = max > 0 ? Math.min(100, Math.round((usedTokens / max) * 100)) : 0;
    const threshold = pct >= 95 ? 'full' : pct >= 80 ? 'critical' : pct >= 60 ? 'warning' : 'safe';
    ctx.onEvent({
      type: 'tab:contextUpdate',
      payload: { tabId, tokenCount: usedTokens, maxTokens: max, percentage: pct, threshold },
    } as ChatExtToWebviewMessage);
  };
}

/** The host options of ONE turn (persona + steering + engine pin). */
export function turnHostOptions(ctx: SessionTurnCtx, cfg: TurnProviderConfig, state: PipelineState, role: string, tabId: string, chatInput?: string): SessionHostOptions & { tabId: string } {
  return {
    ...baseHostOptions(ctx, cfg, state, role, tabId, chatInput),
    onWorkingStatus: workingStatusSink(ctx, tabId),
    onLoopTelemetry: loopTelemetrySink(ctx, tabId),
    // SA4E-454 m3 Bug #5: live SDK usage → tab:contextUpdate (realtime).
    onContextUsage: contextUsageSink(ctx, tabId),
  };
}

/** The static host options of ONE turn (provider + persona + engine pin). */
function baseHostOptions(ctx: SessionTurnCtx, cfg: TurnProviderConfig, state: PipelineState, role: string, tabId: string, chatInput?: string): SessionHostOptions & { tabId: string } {
  const activeAgent = ctx.activeAgents?.get(tabId);
  const effectiveRole = activeAgent?.agentId || role || 'sm-agent';
  const digestPersona = ctx.workspaceRoot ? getAgentPersonaDigestSync(ctx.workspaceRoot, effectiveRole)?.digest : undefined;
  const personaBody = digestPersona ?? activeAgent?.personaBody;
  return {
    workspaceRoot: ctx.workspaceRoot,
    tabId,
    providerId: cfg.providerId,
    apiKey: cfg.apiKey,
    baseUrl: cfg.baseUrl,
    configuredModelId: cfg.configuredModelId,
    role,
    ...(personaBody ? { personaBody } : {}),
    ...(activeAgent?.agentId ? { activeAgentId: activeAgent.agentId } : {}),
    ...(activeAgent?.declaredTools ? { declaredTools: activeAgent.declaredTools } : {}),
    ...(activeAgent?.delegation !== undefined ? { delegation: activeAgent.delegation } : {}),
    ...(activeAgent?.accessMode ? { accessMode: activeAgent.accessMode } : {}),
    ...(activeAgent?.doneCriteria ? { doneCriteria: activeAgent.doneCriteria } : {}),
    ...(activeAgent?.checks ? { checks: activeAgent.checks } : {}),
    ...(activeAgent?.stopRules ? { stopRules: activeAgent.stopRules } : {}),
    ...(activeAgent?.maxLoopAdjustRetries !== undefined ? { maxLoopAdjustRetries: activeAgent.maxLoopAdjustRetries } : {}),
    phase: state.currentPhase,
    phaseScoped: state.phaseScoped === true, // SA4E-445 WP3c: only an EXPLICIT phase is phase-scoped
    nCtxDetected: ctx.getDetectedContextWindow(),
    mcpBridge: ctx.mcpBridge,
    peerApprovalGate: peerApprovalGateOrUndefined(),
    engineSessionConfig: ctx.engineSessionConfig,
    ...(ctx.engineLifecycle ? ctx.engineLifecycle.buildHostCallbacks(tabId) : {}),
    // SA4E-445 FIX #8: pass the current user chat input for compaction anchoring
    chatInput,
  };
}

/** Create the session host of ONE turn. */
export async function createTurnHost(ctx: SessionTurnCtx, cfg: TurnProviderConfig, state: PipelineState, role: string, tabId: string, chatInput?: string): Promise<SessionHost> {
  const { ensureSessionHost } = await import('../pi-agent-session-host.js');
  return ensureSessionHost(turnHostOptions(ctx, cfg, state, role, tabId, chatInput));
}
