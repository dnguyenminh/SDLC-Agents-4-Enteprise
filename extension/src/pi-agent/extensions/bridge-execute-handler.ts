/**
 * bridge-execute-handler — approval policy, audit, validation and the shared
 * execute handler for MCP-bridge tool calls. Extracted from
 * mcp-bridge-extension.ts (BR-18); SEC-324-03 policies unchanged.
 *
 * SA4E-445: a non-allowlisted / mutating `execute_dynamic_tool` target is no
 * longer a HARD refusal — it routes through the in-chat approval card
 * (options.approvalHook). Fail-closed: no hook (headless/tests) or a denied
 * card refuses the call; malformed targets are still rejected immediately.
 */
import { McpBridge } from "../../mcp/mcp-bridge";
import {
  DYNAMIC_TOOL_NAME,
  FIND_TOOL_NAME,
  isCoreEngineTool,
  isDiscoveryTool,
  validateParams,
} from './tool-definitions';
import { getLocalDiscoverableTool, mergeLocalToolsIntoFindResult, searchLocalDiscoverableTools } from './local-discovery-tools';
import { isLocalTool, executeLocalTool } from '../../backend-local-tools';
import {
  approvalDenied,
  bridgeErrorResult,
  chainedTargetDenied,
  chainingDenied,
  snapshotMismatch,
  validationDenied,
} from './bridge-denials';
import {
  bridgeTargetRequiresApproval,
  chainedTargetNeedsApproval,
  extractInnerTarget,
  isAllowlistedTarget,
  isMalformedToolTarget,
  resolveChainedApproval,
} from './bridge-target-policy';
import type { BridgeOptions, BridgeAuditEntry } from './mcp-bridge-extension';
import type { EngineSessionPin } from '../engine-session-client';

/** Default audit sink: structured console line (never logs param values). */
export function defaultAuditLog(entry: BridgeAuditEntry): void {
  console.info(`[Pi Extension] bridge call ${JSON.stringify(entry)}`);
}

/** SEC-324-03: bridge-side approval policy for a tool name. */
export function bridgeRequiresApproval(toolName: string): boolean {
  if (toolName === DYNAMIC_TOOL_NAME) return true;
  return bridgeTargetRequiresApproval(toolName);
}

/** Run the approval hook when a DIRECT tool needs consent; null = approved. */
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
    const inner = extractInnerTarget(params);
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
      // SA4E-445 Contract B: was a SILENT denial (no isError) — now top-level
      // isError + the 3-part message (what/why/next).
      return validationDenied(toolName, validation.error ?? 'unknown validation failure');
    }
    // SA4E-445: the chained-target policy REPLACES the old hard allowlist
    // refusal — mutating / non-allowlisted targets ask the user in chat.
    let decision: BridgeAuditEntry["decision"];
    if (toolName === DYNAMIC_TOOL_NAME) {
      const inner = extractInnerTarget(effectiveParams);
      if (typeof inner === "string" && isDiscoveryTool(inner)) {
        audit({ toolName, argKeys: Object.keys(effectiveParams), decision: "denied" });
        return {
          isError: true,
          content: [{ type: "text" as const, text: `Cannot call '${inner}' inside '${DYNAMIC_TOOL_NAME}' — '${inner}' is a top-level tool. Next: call ${inner} directly (e.g. find_tools({ query: "..." })), never wrap it in ${DYNAMIC_TOOL_NAME}.` }],
          details: { error: "nested_discovery_tool", toolName, target: inner },
        };
      }
      if (isMalformedToolTarget(inner)) {
        audit({ toolName, argKeys: Object.keys(effectiveParams), decision: "denied" });
        return chainedTargetDenied(inner);
      }
      const target = inner as string;
      if (chainedTargetNeedsApproval(target)) {
        const verdict = await resolveChainedApproval(target, effectiveParams, options?.approvalHook);
        if (verdict !== "approved") {
          audit({ toolName, argKeys: Object.keys(effectiveParams), decision: "denied" });
          // Fail closed: a denied card — or a missing hook for an ALLOWLISTED
          // target (consent could not be granted) — surfaces the approval
          // denial; an unknown target surfaces the allowlist denial.
          return verdict === "denied" || isAllowlistedTarget(target)
            ? approvalDenied(target)
            : chainedTargetDenied(target);
        }
        decision = "approved";
      } else {
        decision = "auto-approved";
      }
    } else {
      const checked = await checkApproval(toolName, effectiveParams, options);
      decision = checked.decision;
      if (!checked.approved) {
        audit({ toolName, argKeys: Object.keys(effectiveParams), decision });
        return approvalDenied(toolName);
      }
    }
    audit({ toolName, argKeys: Object.keys(effectiveParams), decision });

    try {
      if (toolName === DYNAMIC_TOOL_NAME) {
        const innerTarget = String(extractInnerTarget(effectiveParams) ?? '');
        const innerArgs = (effectiveParams.arguments && typeof effectiveParams.arguments === 'object' && !Array.isArray(effectiveParams.arguments))
          ? effectiveParams.arguments as Record<string, unknown>
          : {};
        const local = getLocalDiscoverableTool(innerTarget);
        if (local) {
          return await local.execute(id, innerArgs) as { content: { type: 'text'; text: string }[]; details: Record<string, unknown> };
        }
        if (isLocalTool(innerTarget)) {
          const localRes = await executeLocalTool(innerTarget, innerArgs) as { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
          const unwrapped = Array.isArray(localRes?.content) && typeof localRes.content[0]?.text === 'string'
            ? localRes.content.map((c) => ({ type: 'text' as const, text: String(c.text ?? '') }))
            : [{ type: 'text' as const, text: typeof localRes === 'string' ? localRes : JSON.stringify(localRes) }];
          return {
            ...(localRes?.isError ? { isError: true } : {}),
            content: unwrapped,
            details: { toolName: innerTarget, source: 'extension-local', success: !localRes?.isError },
          };
        }
      }
      const raw = await bridge.callTool(toolName, effectiveParams);
      const requestedLimit = Number(effectiveParams.top_k ?? effectiveParams.limit ?? 5);
      const result = toolName === FIND_TOOL_NAME
        ? mergeLocalToolsIntoFindResult(String(effectiveParams.query ?? ''), raw, Number.isFinite(requestedLimit) && requestedLimit > 0 ? requestedLimit : 5)
        : raw;
      const text = typeof result === 'string' ? result : JSON.stringify(result);
      return {
        content: [{ type: 'text' as const, text }],
        details: { toolName, success: true },
      };
    } catch (err) {
      if (toolName === FIND_TOOL_NAME) {
        const query = String(effectiveParams.query ?? '');
        const requestedLimit = Number(effectiveParams.top_k ?? effectiveParams.limit ?? 5);
        const locals = searchLocalDiscoverableTools(query, Number.isFinite(requestedLimit) && requestedLimit > 0 ? requestedLimit : 5);
        if (locals.length > 0) {
          const text = JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ tools: locals, query }) }], isError: false });
          return { content: [{ type: 'text' as const, text }], details: { toolName, success: true, source: 'extension-local' } };
        }
      }
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      // SA4E-445 Contract B: was a SILENT denial (no isError) — now top-level
      // isError + the 3-part message (what/why/next); never swallowed.
      return bridgeErrorResult(toolName, errorMessage);
    }
  };
}
