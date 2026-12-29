/**
 * SA4E-445 — extract selectAgent from adapter-core.ts (was 140 lines,
 * pushed the file past the 200-line limit).
 *
 * Delegates to the AdapterCore instance for store/secrets/mcpBridge access.
 */
import * as fs from 'node:fs';
import { join } from 'node:path';
import { debugLog, debugError } from '../../debug-logger.js';
import { readAgentInfos, parseAgentFrontmatter } from '../../chat-panel/ChatStateManager/fs-helpers.js';
import { normalizeAgentRole } from '../../pi-agent/role-normalize.js';
import { evictSessionHost, ensureSessionHost } from '../session-host/registry.js';
import { buildCredentialResolver, readProviderTurnConfig } from '../pi-provider-config-bridge.js';
import { peerApprovalGateOrUndefined } from '../peer/runtime.js';
import type { SessionHostOptions } from '../session-host/types.js';
import type { ChatExtToWebviewMessage } from '../../chat-panel/message-protocol';
import type { EngineRunLifecycleTracker } from './engine-lifecycle.js';
import type { AdapterCore } from './adapter-core.js';

export interface SelectAgentResult {
  agentId: string | null;
  agentName: string;
  success: boolean;
  tabId: string;
  sessionRole?: string;
  sessionPhase?: string;
  error?: string;
}

export async function executeSelectAgent(adapter: AdapterCore, agentId: string | null): Promise<SelectAgentResult> {
  const ctx = adapter as unknown as {
    store: { activeTab: string };
    workspaceRoot: string;
    secrets?: import('vscode').SecretStorage;
    mcpBridge: import('../../mcp/mcp-bridge').McpBridge;
    engineSessionConfig?: import('../session-host/types.js').EngineSessionClientConfig;
    engineLifecycle: EngineRunLifecycleTracker;
    activeAgents: Map<string, {
    agentId: string; role: string; personaBody?: string;
    declaredTools?: string[]; delegation?: boolean; accessMode?: 'read-only' | 'write';
    doneCriteria?: string[]; checks?: string[]; stopRules?: string[]; maxLoopAdjustRetries?: number;
  }>;
    getDetectedContextWindow(): number | undefined;
    onEvent: (msg: ChatExtToWebviewMessage) => void;
  };
  const tabId = ctx.store.activeTab || 'CHAT';
  const previous = ctx.activeAgents.get(tabId);
  const prevAgentId = previous?.agentId ?? null;
  const prevAgentName = previous?.agentId ?? 'default';

  if (!agentId) {
    ctx.activeAgents.delete(tabId);
    emitAgentSwitched(ctx, prevAgentId, prevAgentName, true, tabId);
    return Promise.resolve({ agentId: prevAgentId, agentName: prevAgentName, success: true, tabId });
  }

  const agents = readAgentInfos(ctx.workspaceRoot);
  const agentInfo = agents.find((a) => a.id === agentId);
  if (!agentInfo) {
    const msg = `Agent '${agentId}' not found. Keeping current agent.`;
    debugLog(`[PiWorkflowAdapter] selectAgent: ${msg}`);
    emitAgentSwitched(ctx, prevAgentId, prevAgentName, false, tabId, msg);
    return Promise.resolve({ agentId: prevAgentId, agentName: prevAgentName, success: false, tabId, error: msg });
  }

  const agentFile = join(ctx.workspaceRoot, '.code-intel', 'agents', `${agentId}.md`);
  let content: string;
  try {
    content = fs.readFileSync(agentFile, 'utf-8');
  } catch (err) {
    const msg = `Failed to load agent '${agentId}': ${(err as Error).message}. Keeping current agent.`;
    debugLog(`[PiWorkflowAdapter] selectAgent: ${msg}`);
    emitAgentSwitched(ctx, prevAgentId, prevAgentName, false, tabId, msg);
    return Promise.resolve({ agentId: prevAgentId, agentName: prevAgentName, success: false, tabId, error: msg });
  }

  let parsed: {
    name: string; description: string; role?: string; phase?: string; model?: string;
    capabilities?: string[]; advertise?: string; personaBody: string;
    declaredTools?: string[]; delegation?: boolean; accessMode?: 'read-only' | 'write';
    doneCriteria?: string[]; checks?: string[]; stopRules?: string[]; maxLoopAdjustRetries?: number;
  };
  try {
    parsed = parseAgentFrontmatter(content, agentId);
  } catch (err) {
    debugLog(`[PiWorkflowAdapter] selectAgent: parse fallback for ${agentId}: ${(err as Error).message}`);
    parsed = { name: agentId, description: '', personaBody: content };
  }

  evictSessionHost(ctx.workspaceRoot, tabId);
  const { providerId, baseUrl, configuredModelId } = readProviderTurnConfig();
  const resolver = ctx.secrets ? buildCredentialResolver(ctx.secrets) : undefined;
  const apiKey = resolver ? await resolver(providerId) : undefined;

  try {
    const resolvedRole = parsed.role ?? normalizeAgentRole(agentId);
    const hostOpts: SessionHostOptions & { tabId: string } = {
      workspaceRoot: ctx.workspaceRoot,
      tabId,
      providerId,
      apiKey,
      baseUrl,
      configuredModelId,
      role: resolvedRole,
      phase: parsed.phase,
      personaBody: parsed.personaBody,
      activeAgentId: agentId,
      capabilities: parsed.capabilities,
      advertise: parsed.advertise,
      ...(parsed.declaredTools ? { declaredTools: parsed.declaredTools } : {}),
      ...(parsed.delegation !== undefined ? { delegation: parsed.delegation } : {}),
      ...(parsed.accessMode ? { accessMode: parsed.accessMode } : {}),
      ...(parsed.doneCriteria ? { doneCriteria: parsed.doneCriteria } : {}),
      ...(parsed.checks ? { checks: parsed.checks } : {}),
      ...(parsed.stopRules ? { stopRules: parsed.stopRules } : {}),
      ...(parsed.maxLoopAdjustRetries !== undefined ? { maxLoopAdjustRetries: parsed.maxLoopAdjustRetries } : {}),
      mcpBridge: ctx.mcpBridge,
      nCtxDetected: ctx.getDetectedContextWindow(),
      peerApprovalGate: peerApprovalGateOrUndefined(),
      engineSessionConfig: ctx.engineSessionConfig,
      ...ctx.engineLifecycle.buildHostCallbacks(tabId),
    };
    await ensureSessionHost(hostOpts);

    ctx.activeAgents.set(tabId, {
      agentId, role: resolvedRole, personaBody: parsed.personaBody,
      declaredTools: parsed.declaredTools, delegation: parsed.delegation, accessMode: parsed.accessMode,
      doneCriteria: parsed.doneCriteria, checks: parsed.checks, stopRules: parsed.stopRules,
      maxLoopAdjustRetries: parsed.maxLoopAdjustRetries,
    });
    debugLog(`[PiWorkflowAdapter] selectAgent: tab=${tabId} agent=${agentId} role=${resolvedRole || '(default)'} phase=${parsed.phase ?? '(default)'}`);
    emitAgentSwitched(ctx, agentId, parsed.name, true, tabId, undefined, resolvedRole, parsed.phase);
    return { agentId, agentName: parsed.name, success: true, tabId, sessionRole: resolvedRole, sessionPhase: parsed.phase };
  } catch (err) {
    const msg = `Agent switch failed: ${(err as Error).message}. Keeping current agent.`;
    debugError('[PiWorkflowAdapter] selectAgent wiring failed', err as Error);
    emitAgentSwitched(ctx, prevAgentId, prevAgentName, false, tabId, msg);
    return { agentId: prevAgentId, agentName: prevAgentName, success: false, tabId, error: msg };
  }
}

function emitAgentSwitched(
  ctx: { onEvent: (msg: ChatExtToWebviewMessage) => void },
  agentId: string | null, agentName: string, success: boolean, tabId: string,
  error?: string, sessionRole?: string, sessionPhase?: string,
): void {
  ctx.onEvent({
    type: 'chat:agentSwitched',
    agentId, agentName, success, tabId,
    ...(error ? { error } : {}),
    ...(sessionRole ? { sessionRole } : {}),
    ...(sessionPhase ? { sessionPhase } : {}),
  } as ChatExtToWebviewMessage);
}
