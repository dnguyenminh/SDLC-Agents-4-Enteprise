/**
 * SA4E-445 — the session host of ONE turn (credentials + host options).
 *
 * The host is the real AgentSession (workspace-local .jsonl transcript so
 * billion-context pairs its .acp.json sidecar). The key-requiring providers
 * fail closed (the legacy path reports PI_CREDENTIALS_MISSING); the keyless
 * local endpoints proceed (the session host seeds the keyless gateway auth).
 */
import type { PipelineState } from '../types/pi-workflow-state.js';
import type { SessionHost, SessionHostOptions } from '../session-host/types.js';
import { providerRequiresApiKey, buildCredentialResolver, readProviderTurnConfig } from '../pi-provider-config-bridge.js';
import { peerApprovalGateOrUndefined } from '../peer/runtime.js';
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

/** The host options of ONE turn (persona + steering + engine pin). */
export function turnHostOptions(ctx: SessionTurnCtx, cfg: TurnProviderConfig, state: PipelineState, role: string, tabId: string): SessionHostOptions & { tabId: string } {
  const activeAgent = ctx.activeAgents?.get(tabId);
  return {
    workspaceRoot: ctx.workspaceRoot,
    tabId,
    providerId: cfg.providerId,
    apiKey: cfg.apiKey,
    baseUrl: cfg.baseUrl,
    configuredModelId: cfg.configuredModelId,
    role,
    ...(activeAgent?.personaBody ? { personaBody: activeAgent.personaBody } : {}),
    ...(activeAgent?.agentId ? { activeAgentId: activeAgent.agentId } : {}),
    phase: state.currentPhase,
    // SA4E-445 WP3c: ONLY an EXPLICIT ticket phase is phase-scoped.
    phaseScoped: state.phaseScoped === true,
    nCtxDetected: ctx.getDetectedContextWindow(),
    mcpBridge: ctx.mcpBridge,
    peerApprovalGate: peerApprovalGateOrUndefined(),
    engineSessionConfig: ctx.engineSessionConfig,
    ...(ctx.engineLifecycle ? ctx.engineLifecycle.buildHostCallbacks(tabId) : {}),
  };
}

/** Create the session host of ONE turn. */
export async function createTurnHost(ctx: SessionTurnCtx, cfg: TurnProviderConfig, state: PipelineState, role: string, tabId: string): Promise<SessionHost> {
  const { ensureSessionHost } = await import('../pi-agent-session-host.js');
  return ensureSessionHost(turnHostOptions(ctx, cfg, state, role, tabId));
}
