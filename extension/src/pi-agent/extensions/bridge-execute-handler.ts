/**
 * bridge-execute-handler — approval policy, audit, validation and the shared
 * execute handler for MCP-bridge tool calls. Extracted from
 * mcp-bridge-extension.ts (BR-18); SEC-324-03 policies unchanged.
 */
import { requiresApproval } from "../../chat/engine/ToolApprovalClassifier";
import { McpBridge } from "../../mcp/mcp-bridge";
import {
  DYNAMIC_TOOL_NAME,
  TOOL_ALLOWLIST,
  isCoreEngineTool,
  isDiscoveryTool,
  validateParams,
} from './tool-definitions';
import type { BridgeOptions, BridgeAuditEntry } from './mcp-bridge-extension';
import type { EngineSessionPin } from '../engine-session-client';

/** Default audit sink: structured console line (never logs param values). */
export function defaultAuditLog(entry: BridgeAuditEntry): void {
  console.info(`[Pi Extension] bridge call ${JSON.stringify(entry)}`);
}

/** SEC-324-03: bridge-side approval policy for a tool name. */
export function bridgeRequiresApproval(toolName: string): boolean {
  if (toolName === DYNAMIC_TOOL_NAME || toolName === "mem_ingest") return true;
  return requiresApproval(toolName);
}

/** Deny message for blocked dynamic-chaining calls. */
function chainingDenied(toolName: string) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `Dynamic tool chaining is disabled: ${toolName} requires explicit opt-in` }],
    details: { error: 'chaining_denied', toolName },
  };
}

/** Check the inner tool target of an allowed dynamic-chaining call. */
function validateChainedTarget(params: Record<string, unknown>) {
  // Contract unification: the dynamic tool's registered schema (live MCP tools/list →
  // server schema; static registry fallback) and the agent/harness emit the inner tool
  // name under `toolName`, while legacy registry paths used `tool_name`. Read both so
  // the chain validation resolves the real target (root-cause fix for
  // "Dynamic tool chaining denied: 'undefined' is not allowlisted").
  const inner = (params.toolName as string | undefined) || (params.tool_name as string | undefined);
  if (typeof inner !== "string" || !TOOL_ALLOWLIST.has(inner)) {
    return {
      isError: true,
      // SA4E-445 (live session 01a2a817): the model guessed `code_intel_code_search`
      // twice; naming the allowed targets lets it self-correct on the next call.
      content: [{ type: 'text' as const, text: `Dynamic tool chaining denied: '${String(inner)}' is not allowlisted. `
        + `Allowed targets (exact names): ${[...TOOL_ALLOWLIST].join(', ')}. Do not retry other names.` }],
      details: { error: 'chaining_denied', toolName: DYNAMIC_TOOL_NAME, target: String(inner) },
    };
  }
  return null;
}

/** Run the approval hook when the tool needs consent; null = approved. */
async function checkApproval(
  toolName: string,
  params: Record<string, unknown>,
  options?: BridgeOptions,
): Promise<{ approved: boolean; decision: BridgeAuditEntry["decision"] }> {
  if (!bridgeRequiresApproval(toolName)) return { approved: true, decision: "auto-approved" };
  if (!options?.approvalHook) return { approved: true, decision: "auto-approved" };
  const ok = await options.approvalHook(toolName, params);
  return ok ? { approved: true, decision: "approved" } : { approved: false, decision: "denied" };
}

/** Reject response when caller supplies an index_snapshot_id that drifts from the session pin. */
function snapshotMismatch(toolName: string, expected: string, actual: string) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `SNAPSHOT_MISMATCH: expected '${expected}', got '${actual}'` }],
    details: { error: 'SNAPSHOT_MISMATCH', toolName, expected, actual },
  };
}

/** Auto-fill missing { session_id, index_snapshot_id } and reject snapshot drift (SA4E-420/426). */
function pinArgsObject(
  toolName: string,
  args: Record<string, unknown>,
  pin: EngineSessionPin,
  contextLength?: number,
) {
  const actual = args.index_snapshot_id;
  if (typeof actual === 'string' && actual.trim() && actual !== pin.indexSnapshotId) {
    return { ok: false as const, error: snapshotMismatch(toolName, pin.indexSnapshotId, actual) };
  }
  const merged: Record<string, unknown> = { ...args };
  if (typeof merged.session_id !== 'string' || !merged.session_id.trim()) merged.session_id = pin.sessionId;
  if (typeof merged.index_snapshot_id !== 'string' || !merged.index_snapshot_id.trim()) {
    merged.index_snapshot_id = pin.indexSnapshotId;
  }
  // SA4E-445: inject the model's context window so read_code_block can scale
  // its read window (resolveMaxReadLines) — never trust a model-supplied value.
  if (toolName === 'read_code_block' && typeof contextLength === 'number' && contextLength > 0) {
    if (typeof merged.context_length !== 'number' || !(merged.context_length > 0)) {
      merged.context_length = contextLength;
    }
  }
  return { ok: true as const, params: merged };
}

/** Apply session pin to direct or dynamic-chained core engine tool invocations BEFORE validateParams(). */
function applyEnginePin(toolName: string, params: Record<string, unknown>, options?: BridgeOptions) {
  const pin = options?.getEnginePin?.();
  if (!pin || typeof params !== 'object' || params === null || Array.isArray(params)) {
    return { ok: true as const, params };
  }
  const contextLength = options?.contextLength;
  if (isCoreEngineTool(toolName)) return pinArgsObject(toolName, params, pin, contextLength);
  if (toolName === DYNAMIC_TOOL_NAME) {
    const inner = (params.toolName as string | undefined) || (params.tool_name as string | undefined);
    const rawArgs = params.arguments;
    if (typeof inner === 'string' && isCoreEngineTool(inner)
      && (rawArgs === undefined || (typeof rawArgs === 'object' && rawArgs !== null && !Array.isArray(rawArgs)))) {
      const res = pinArgsObject(inner, (rawArgs as Record<string, unknown>) ?? {}, pin, contextLength);
      return res.ok ? { ok: true as const, params: { ...params, arguments: res.params } } : res;
    }
  }
  return { ok: true as const, params };
}

/**
 * Create execute handler that proxies to MCP wrapper with validation and error handling
 */
export function createExecuteHandler(
  bridge: McpBridge,
  toolName: string,
  parametersSchema: unknown,
  options?: BridgeOptions,
) {
  return async (id: string, params: Record<string, unknown>) => {
    const audit = options?.auditLog ?? defaultAuditLog;
    // SEC-324-03: deny the discovery pair (find_tools + execute_dynamic_tool)
    // by default — callable only on the explicit opt-in (=== true).
    if (isDiscoveryTool(toolName) && options?.allowDynamicChaining !== true) {
      audit({ toolName, argKeys: [], decision: "denied" });
      return chainingDenied(toolName);
    }
    // SA4E-420/426: auto-inject pinned session/snapshot and reject drift BEFORE validateParams.
    const pinned = applyEnginePin(toolName, params, options);
    if (!pinned.ok) {
      audit({ toolName, argKeys: Object.keys(params ?? {}), decision: "denied" });
      return pinned.error;
    }
    const effectiveParams = pinned.params;
    // Validate parameters before execution
    const validation = validateParams(parametersSchema as any, effectiveParams);
    if (!validation.valid) {
      return {
        content: [{ type: 'text' as const, text: `Validation failed: ${validation.error}` }],
        details: { error: 'validation', toolName },
      };
    }
    // Even when opted in, the chained target must be allowlisted.
    if (toolName === DYNAMIC_TOOL_NAME) {
      const denied = validateChainedTarget(effectiveParams);
      if (denied) {
        audit({ toolName, argKeys: Object.keys(effectiveParams), decision: "denied" });
        return denied;
      }
    }
    // SEC-324-03: route through approval, then audit every invocation.
    const { approved, decision } = await checkApproval(toolName, effectiveParams, options);
    audit({ toolName, argKeys: Object.keys(effectiveParams), decision });
    if (!approved) {
      return {
        content: [{ type: 'text' as const, text: `Tool call denied by approval: ${toolName}` }],
        details: { error: 'approval_denied', toolName },
      };
    }

    try {
      const result = await bridge.callTool(toolName, effectiveParams);
      const text = typeof result === 'string' ? result : JSON.stringify(result);
      return {
        content: [{ type: 'text' as const, text }],
        details: { toolName, success: true },
      };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      // Propagate error clearly, do not swallow
      return {
        content: [{ type: 'text' as const, text: `Error invoking ${toolName}: ${errorMessage}` }],
        details: { error: 'mcp_error', toolName, cause: errorMessage },
      };
    }
  };
}
