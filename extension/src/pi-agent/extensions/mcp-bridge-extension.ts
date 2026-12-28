/**
 * Pi Extension for registering custom tools via MCP Wrapper bridge
 * SA4E-316: Register custom tools via Pi Extensions (bridge MCP wrapper tools)
 * SEC-324-03: allowlist + deny dynamic chaining by default + approval + audit.
 */

import type { IServerManager } from "../../types/server-types";
import { McpBridge } from "../../mcp/mcp-bridge";
import type { AgentTool } from '@earendil-works/pi-agent-core';
import type { EngineSessionPin } from '../engine-session-client';
import {
  DYNAMIC_TOOL_NAME,
  EXECUTE_DYNAMIC_TOOL_DESCRIPTION,
  FIND_TOOL_NAME,
  TOOLS,
  isCoreEngineTool,
  isDiscoveryTool,
  stripAutoPinnedSchemaFields,
} from './tool-definitions';
import { buildFindToolsDescription } from './local-discovery-tools';
import { createExecuteHandler, bridgeRequiresApproval, defaultAuditLog } from './bridge-execute-handler';

export { createExecuteHandler, bridgeRequiresApproval } from './bridge-execute-handler';

interface PiExtensionAPI {
  registerTool: (definition: {
    name: string;
    label: string;
    description: string;
    parameters: unknown;
    execute: (id: string, params: Record<string, unknown>) => Promise<{ content: Array<{ type: 'text'; text: string }>; details?: Record<string, unknown> }>;
  }) => void;
}

interface PiExtensionContext {
  pi: PiExtensionAPI;
}

/** SEC-324-03: opt-in gate for `execute_dynamic_tool` chaining + SA4E-420 engine pin. */
export interface BridgeOptions {
  /** REQUIRED: server manager for the McpBridge transport (fail-closed, no URL fallback). */
  serverManager: IServerManager;
  /** When true, the dynamic-chaining tool is registered and callable. */
  allowDynamicChaining?: boolean;
  /** Approval hook for tools needing consent; deny when it resolves false. */
  approvalHook?: (toolName: string, params: Record<string, unknown>) => boolean | Promise<boolean>;
  /** Audit sink for every bridge invocation decision. */
  auditLog?: (entry: BridgeAuditEntry) => void;
  /** SA4E-420/426: optional getter for pinned { sessionId, indexSnapshotId } auto-injection. */
  getEnginePin?: () => EngineSessionPin | undefined;
  /**
   * SA4E-445: the active model's context window (tokens). Auto-injected as
   * `context_length` into `read_code_block` so the backend scales its read
   * window (resolveMaxReadLines) to the real model instead of a fixed 120.
   */
  contextLength?: number;
  /** Live backend + custom/integrated MCP tool names available to the logged-in user. */
  remoteToolNames?: readonly string[];
}

export interface BridgeAuditEntry {
  toolName: string;
  argKeys: string[];
  decision: "auto-approved" | "approved" | "denied";
}

/** SA4E-367: pure tool builder options (bridge already constructed by caller). */
export type BridgeToolOptions = Pick<
  BridgeOptions,
  'allowDynamicChaining' | 'approvalHook' | 'auditLog' | 'getEnginePin' | 'contextLength' | 'remoteToolNames'
>;

/**
 * Pi Extension entry point
 * Registers custom tools that proxy to MCP wrapper server
 */
export default function mcpBridgeExtension({ pi }: PiExtensionContext, options: BridgeOptions) {
  // SEC-332-09: fail-closed — no hardcoded-URL fallback (legacy factory deleted).
  if (!options?.serverManager) {
    throw new Error("[Security] McpBridge requires IServerManager (no hardcoded fallback)");
  }
  const bridge = new McpBridge(options.serverManager);
  const registeredTools = new Set<string>();

  for (const tool of TOOLS) {
    // Business Rule BR-1: Tool name must be unique within session
    if (registeredTools.has(tool.name)) {
      console.warn(`[Pi Extension] Tool name already exists: ${tool.name}`);
      continue;
    }
    // SEC-324-03: skip dynamic chaining unless explicitly opted in.
    if (tool.name === DYNAMIC_TOOL_NAME && options?.allowDynamicChaining !== true) {
      console.info(`[Pi Extension] Skipped dynamic tool (opt-in required): ${tool.name}`);
      continue;
    }

    try {
      const description = tool.name === FIND_TOOL_NAME ? buildFindToolsDescription(tool.description) : tool.description;
      pi.registerTool({
        name: tool.name,
        label: tool.label,
        description,
        parameters: tool.parameters,
        execute: createExecuteHandler(bridge, tool.name, tool.parameters, options),
      });

      registeredTools.add(tool.name);
      console.info(`[Pi Extension] Registered tool: ${tool.name}`);
    } catch (err) {
      console.error(`[Pi Extension] Failed to register tool ${tool.name}:`, err);
    }
  }
}

/**
 * SA4E-364/367: pure builder mapping the static TOOLS catalog to AgentTool[].
 * Sync, no network, O(TOOLS) (NFR N-6); discovery pair emitted only on opt-in.
 */
export function buildMcpBridgeAgentTools(
  bridge: McpBridge,
  options?: BridgeToolOptions
): AgentTool[] {
  const audit = options?.auditLog ?? defaultAuditLog;
  const out: AgentTool[] = [];
  const seen = new Set<string>(); // BR-1: tool names unique within a session
  // RBAC: when caller fetched the user-scoped catalog from backend (`remoteToolNames !== undefined`),
  // use ONLY that list for find_tools' summary so disallowed tools are never leaked.
  const backendSummaryNames = options?.remoteToolNames !== undefined
    ? options.remoteToolNames
    : TOOLS.map((t) => t.name);
  for (const tool of TOOLS) {
    if (seen.has(tool.name)) {
      console.warn(`[Pi Extension] Tool name already exists: ${tool.name}`);
      continue;
    }
    if (isDiscoveryTool(tool.name) && options?.allowDynamicChaining !== true) continue;
    const description = tool.name === FIND_TOOL_NAME
      ? buildFindToolsDescription(tool.description, backendSummaryNames)
      : tool.description;
    out.push({
      name: tool.name,
      label: tool.label,
      description,
      parameters: tool.parameters,
      execute: createExecuteHandler(
        bridge,
        tool.name,
        tool.parameters,
        { ...options, audit } as unknown as BridgeOptions,
      ),
    } as unknown as AgentTool);
    seen.add(tool.name);
  }
  return out;
}

export { stripAutoPinnedSchemaFields } from './tool-definitions';

/**
 * SA4E-391: fetch live server `tools/list` and map each tool to an AgentTool.
 * Fail-safe: returns [] when server is down so callers fall back to static tools.
 */
export async function buildMcpBridgeAgentToolsLive(
  bridge: McpBridge,
  options?: BridgeToolOptions,
): Promise<AgentTool[]> {
  let defs: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown> }> = [];
  try {
    defs = await bridge.listTools();
  } catch (err) {
    console.warn(`[Pi Extension] live tools/list failed — falling back to static catalog: ${(err as Error).message}`);
    return [];
  }

  const audit = options?.auditLog ?? defaultAuditLog;
  const out: AgentTool[] = [];
  const seen = new Set<string>(); // BR-1: tool names unique within a session
  // RBAC: prefer the user-scoped backend catalog exclusively when available so
  // find_tools never advertises tools outside the logged-in user's toolAccess.
  const backendSummaryNames = options?.remoteToolNames !== undefined
    ? options.remoteToolNames
    : defs.map((d) => d?.name).filter((n): n is string => typeof n === 'string' && n.length > 0);
  for (const def of defs) {
    if (!def || typeof def.name !== "string" || !def.name) continue;
    if (seen.has(def.name)) continue;
    const rawParameters = (def.inputSchema && typeof def.inputSchema === "object")
      ? def.inputSchema
      : { type: "object", properties: {} };
    const parameters = options?.getEnginePin && isCoreEngineTool(def.name)
      ? stripAutoPinnedSchemaFields(rawParameters)
      : rawParameters;
    const description = def.name === FIND_TOOL_NAME
      ? buildFindToolsDescription(def.description, backendSummaryNames)
      : def.name === DYNAMIC_TOOL_NAME
        ? EXECUTE_DYNAMIC_TOOL_DESCRIPTION
        : (def.description || def.name);
    out.push({
      name: def.name,
      label: def.name,
      description,
      parameters,
      execute: createExecuteHandler(
        bridge,
        def.name,
        rawParameters,
        { ...options, audit } as unknown as BridgeOptions,
      ),
    } as unknown as AgentTool);
    seen.add(def.name);
  }
  return out;
}

export { TOOLS };
