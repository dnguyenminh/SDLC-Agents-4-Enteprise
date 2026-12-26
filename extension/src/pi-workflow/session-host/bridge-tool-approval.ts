/**
 * SA4E-445 — the in-chat approval hook for mutating / non-allowlisted
 * chained MCP tool targets (execute_dynamic_tool).
 *
 * Reuses the sandbox approval broker: the SAME inline card (Allow once /
 * this chat session / this workspace / all workspaces / Deny) rendered in
 * the chat of the tab that runs the turn. Fail-closed: no chat panel
 * listening ⇒ the broker answers "deny" ⇒ the handler refuses the call; a
 * denied card ⇒ refusal. A 'session' answer is remembered per host (no
 * second card for the same tool in this chat session); workspace/global
 * answers persist through the broker's store.
 */
import { requestSandboxApproval } from './sandbox-approval-broker.js';
import type { DangerousArgInfo } from './sandbox-dangerous-confirm.js';
import { debugError } from '../../debug-logger.js';

/** Allowance-key namespace — never collides with a sandbox `executable + flag` key. */
const TOOL_KEY_PREFIX = 'tool:';
/** Max chars of ONE argument value shown on the card (never a huge blob). */
const MAX_VALUE_PREVIEW = 120;

/** The options of one hook (the session host wires tabId + workspaceRoot). */
export interface BridgeToolApprovalOptions {
  /** The tab whose turn is blocked (the card is rendered there). */
  tabId?: string;
  /** The workspace shown on the card (context for the user). */
  workspaceRoot?: string;
}

/** One argument made safe to display: values length-capped. */
function previewValue(value: unknown): string {
  const s = typeof value === 'string' ? value : JSON.stringify(value) ?? String(value);
  return s.length > MAX_VALUE_PREVIEW ? `${s.slice(0, MAX_VALUE_PREVIEW)}…(${s.length} chars)` : s;
}

/** The card payload of one tool approval request (keys + capped values). */
function toolApprovalInfo(
  toolName: string, params: Record<string, unknown>, opts: BridgeToolApprovalOptions,
): DangerousArgInfo {
  return {
    executable: toolName,
    args: Object.entries(params).map(([k, v]) => `${k}=${previewValue(v)}`),
    rule: 'TOOL_APPROVAL_REQUIRED',
    detail: `tool '${toolName}' needs explicit user approval`,
    cwd: opts.workspaceRoot ?? '',
    title: `Agent wants to run tool '${toolName}'`,
  };
}

/**
 * Build the BridgeOptions.approvalHook of ONE session host. The hook receives
 * the CONCRETE inner tool name + its args; it resolves true when the user
 * allowed the call (any allow scope) and false on Deny / no chat panel.
 */
export function createBridgeToolApprovalHook(opts: BridgeToolApprovalOptions = {}) {
  const sessionAllowed = new Set<string>();
  return async (toolName: string, params: Record<string, unknown>): Promise<boolean> => {
    const key = TOOL_KEY_PREFIX + toolName;
    if (sessionAllowed.has(key)) return true;
    try {
      const scope = await requestSandboxApproval(
        toolApprovalInfo(toolName, params, opts), key, opts.tabId, undefined, toolName,
      );
      if (scope === 'session') sessionAllowed.add(key);
      return scope !== 'deny';
    } catch (err) {
      // Fail-closed: a throwing card never allows the call.
      debugError(`[bridge-approval] approval card failed for '${toolName}' — deny`, err as Error);
      return false;
    }
  };
}
