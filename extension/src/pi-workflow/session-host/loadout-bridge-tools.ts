/**
 * SA4E-454 — the tool RESOLVERS of the session loadout.
 *
 * Split out of `loadout.ts` so that file stays inside the repo standard
 * (≤200 lines/file). The behaviour is UNCHANGED — only the file boundary moved.
 */
import * as crypto from 'node:crypto';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import { McpBridge } from '../../mcp/mcp-bridge';
import { buildMcpBridgeAgentTools, buildMcpBridgeAgentToolsLive } from '../../pi-agent/extensions/mcp-bridge-extension';
import { createBridgeToolApprovalHook } from './bridge-tool-approval.js';
import { debugLog } from '../../debug-logger';
import { getBackendUrl } from '../../config/backend-url';
import { getPiExtensionAgentTools } from '../pi-extension-runtime.js';
import type { EngineSessionPin, SessionHostOptions } from './types.js';

/** The raw shell tools (hidden when the engine pin is active). */
const RAW_SHELL_TOOLS = new Set(['bash', 'powershell']);
const USER_TOOLS_CACHE_TTL_MS = 30_000;
const USER_TOOLS_TIMEOUT_MS = 2_500;
let userToolsCache: { key: string; names: string[]; at: number } | null = null;

/**
 * Fetches backend + custom/integrated MCP tool names available to the logged-in user.
 * - Returns `string[]` (possibly empty) whenever the backend answered (200/401/403) so
 *   RBAC denials fail closed and never fall back to the unfiltered local catalog.
 * - Returns `undefined` only when unconfigured or unreachable.
 */
async function fetchUserAvailableToolNames(opts: SessionHostOptions): Promise<string[] | undefined> {
  try {
    const baseUrl = (opts.engineSessionConfig?.baseUrl || getBackendUrl()).replace(/\/+$/, '');
    const tokenFromCfg = opts.engineSessionConfig?.getAuthToken ? await opts.engineSessionConfig.getAuthToken() : '';
    const globalProvider = (globalThis as { __authTokenProvider?: () => string }).__authTokenProvider;
    const token = tokenFromCfg || (typeof globalProvider === 'function' ? globalProvider() : '') || '';
    if (!baseUrl || !token) return undefined;
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const cacheKey = `${baseUrl}|${tokenHash}`;
    if (userToolsCache && userToolsCache.key === cacheKey && Date.now() - userToolsCache.at < USER_TOOLS_CACHE_TTL_MS) {
      return userToolsCache.names;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), USER_TOOLS_TIMEOUT_MS);
    try {
      const res = await fetch(`${baseUrl}/mcp/tools/list`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: ctrl.signal,
      });
      if (res.status === 401 || res.status === 403) {
        userToolsCache = { key: cacheKey, names: [], at: Date.now() };
        return [];
      }
      if (!res.ok) {
        debugLog(`[PiSessionHost] user available tools returned HTTP ${res.status} — failing closed for find_tools summary`);
        return [];
      }
      const body = (await res.json()) as { tools?: Array<{ name?: unknown }> };
      const names = Array.isArray(body.tools)
        ? body.tools.map((t) => (typeof t?.name === 'string' ? t.name : '')).filter(Boolean)
        : [];
      userToolsCache = { key: cacheKey, names, at: Date.now() };
      return names;
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    debugLog(`[PiSessionHost] user available tools fetch skipped: ${(err as Error).message}`);
    return undefined;
  }
}

/** The names of the extension tools (empty when they are skipped). */
export async function resolveExtensionToolNames(
  workspaceRoot: string,
  hasEngineRun: boolean,
  skipExtensionTools: boolean,
): Promise<string[]> {
  if (skipExtensionTools) return [];
  try {
    const ext = await getPiExtensionAgentTools(workspaceRoot);
    if (ext.loaded.length > 0 || ext.skipped.length > 0) {
      debugLog(`[PiSessionHost] extensions: loaded=${ext.loaded.length} skipped=${ext.skipped.length}`);
    }
    return ext.tools.map((t) => t.name).filter((n) => !hasEngineRun || !RAW_SHELL_TOOLS.has(n));
  } catch (err) {
    debugLog(`[PiSessionHost] extension names skipped: ${(err as Error).message}`);
    return [];
  }
}

/** The MCP bridge tools of the session (live first, static fallback). */
export async function resolveBridgeTools(
  opts: SessionHostOptions,
  getEnginePin?: () => EngineSessionPin | undefined,
  contextLength?: number,
): Promise<AgentTool[]> {
  if (!(opts.mcpBridge instanceof McpBridge)) {
    debugLog('[PiSessionHost] mcp bridge absent — bridge tools omitted (degraded)');
    return [];
  }
  const bridge = opts.mcpBridge;
  // SA4E-445: contextLength lets read_code_block scale its window to the model.
  // SA4E-445: mutating / non-allowlisted chained targets ask the user in chat
  // (the in-chat Allow/Deny card); fail-closed when no chat panel is listening.
  const remoteToolNames = await fetchUserAvailableToolNames(opts);
  const bridgeOpts = {
    allowDynamicChaining: true, getEnginePin, contextLength, remoteToolNames,
    approvalHook: createBridgeToolApprovalHook({ tabId: opts.tabId, workspaceRoot: opts.workspaceRoot }),
  };
  let tools = await buildMcpBridgeAgentToolsLive(bridge, bridgeOpts);
  for (let attempt = 0; attempt < 3 && tools.length === 0 && bridge.isAvailable(); attempt++) {
    await new Promise((r) => setTimeout(r, 400));
    tools = await buildMcpBridgeAgentToolsLive(bridge, bridgeOpts);
  }
  if (tools.length > 0) {
    // Merge any missing core bridge definitions (e.g. execute_dynamic_tool, find_tools, mem_search)
    // when the live wrapper returns only a partial subset (such as wrapper-local design-gate tools).
    const liveNames = new Set(tools.map((t) => t.name));
    const missing = buildMcpBridgeAgentTools(bridge, bridgeOpts).filter((t) => !liveNames.has(t.name));
    debugLog(`[PiSessionHost] mcp live tools: ${tools.length} from tools/list (+${missing.length} core fallback)`);
    return missing.length > 0 ? [...tools, ...missing] : tools;
  }
  const fallback = buildMcpBridgeAgentTools(bridge, bridgeOpts);
  debugLog(`[PiSessionHost] mcp live tools unavailable — static fallback: ${fallback.length}`);
  return fallback;
}
