/**
 * SA4E-445 CONTRACT B — the denial results of the MCP-bridge execute handler.
 *
 * Extracted from bridge-execute-handler.ts (200-line gate). EVERY denial is a
 * TOP-LEVEL `isError: true` result carrying the 3-part message (what / why /
 * next step — see `denial-message.ts`). A silent denial (no isError) is
 * invisible to the SDK loop guards: the live 2026-12-23 failure loop never
 * tripped because its results carried no error flag.
 *
 * The `what` part keeps the LEGACY prefixes (`Validation failed:`, `Error
 * invoking <tool>:`, `Dynamic tool chaining …`) so existing log scanners and
 * the model's learned corrections keep working.
 */
import { formatDenial } from '../../pi-workflow/session-host/denial-message.js';
import { DYNAMIC_TOOL_NAME, TOOL_ALLOWLIST } from './tool-definitions';

/** Deny message for blocked dynamic-chaining calls (SEC-324-03 discovery pair). */
export function chainingDenied(toolName: string) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: formatDenial({
      what: `Dynamic tool chaining is disabled: '${toolName}'`,
      why: 'SEC-324-03 policy — the discovery pair (find_tools + execute_dynamic_tool) requires explicit opt-in',
      nextStep: 'call the target tool directly by its exact registered name instead of chaining.',
    }) }],
    details: { error: 'chaining_denied', toolName },
  };
}

/**
 * Deny when the inner target of an allowed dynamic-chaining call is not
 * allowlisted. SA4E-445 (live session 01a2a817): the model guessed
 * `code_intel_code_search` twice — naming the allowed targets lets it
 * self-correct on the next call.
 */
export function chainedTargetDenied(inner: unknown) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: formatDenial({
      what: `Dynamic tool chaining denied: '${String(inner)}' is not allowlisted`,
      why: `only concrete allowlisted tools may be chained — Allowed targets (exact names): ${[...TOOL_ALLOWLIST].join(', ')}`,
      nextStep: 'retry with an EXACT name from the list — do not invent prefixed variants (e.g. no `<server>_` prefixes).',
    }) }],
    details: { error: 'chaining_denied', toolName: DYNAMIC_TOOL_NAME, target: String(inner) },
  };
}

/** Reject when the caller supplies an index_snapshot_id that drifts from the session pin. */
export function snapshotMismatch(toolName: string, expected: string, actual: string) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: formatDenial({
      what: `SNAPSHOT_MISMATCH for '${toolName}': expected '${expected}', got '${actual}'`,
      why: 'the session-pin policy requires the pinned index snapshot — a drifted snapshot yields inconsistent results',
      nextStep: 'omit index_snapshot_id so the host auto-injects the pinned one, then retry.',
    }) }],
    details: { error: 'SNAPSHOT_MISMATCH', toolName, expected, actual },
  };
}

/** Reject when parameter validation fails (was a SILENT denial — no isError). */
export function validationDenied(toolName: string, error: string) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: formatDenial({
      what: `Validation failed: ${error}`,
      why: `the call to '${toolName}' did not match the tool schema`,
      nextStep: 'fix the parameters to match the schema (required fields, types, length caps) and retry once.',
    }) }],
    details: { error: 'validation', toolName },
  };
}

/** Reject when the approval hook denies the call (was a SILENT denial — no isError). */
export function approvalDenied(toolName: string) {
  return {
    isError: true,
    content: [{ type: 'text' as const, text: formatDenial({
      what: `Tool call denied by approval: '${toolName}'`,
      why: 'the approval policy requires explicit user consent and it was not granted',
      nextStep: 'do not retry the same call — choose a different approach that needs no approval, or ask the user.',
    }) }],
    details: { error: 'approval_denied', toolName },
  };
}

const TRANSPORT_ERROR_RE = /fetch failed|ECONNREFUSED|ECONNRESET|ETIMEDOUT|socket hang up|network error/i;
const TOOL_NOT_FOUND_RE = /HTTP 404\b|Tool .+ not found/i;
const WRAPPER_NOT_FOUND_RE = /Tool execute_dynamic_tool not found|unknown tool[: ]+execute_dynamic_tool/i;
const MODULE_NOT_READY_RE = /HTTP 503\b|MODULE_NOT_READY|unavailable: module/i;
const RBAC_DENIED_RE = /\bFORBIDDEN\b|RBAC_[A-Z0-9_]+|POLICY_HIDDEN|POLICY_ERROR|Access denied/i;

/** The result of a thrown bridge/MCP error (was a SILENT denial — no isError). */
export function bridgeErrorResult(toolName: string, errorMessage: string) {
  const isTransport = TRANSPORT_ERROR_RE.test(errorMessage);
  const isRbacDenied = !isTransport && RBAC_DENIED_RE.test(errorMessage);
  const isModuleNotReady = !isTransport && !isRbacDenied && MODULE_NOT_READY_RE.test(errorMessage);
  const isMissingTool = !isTransport && !isRbacDenied && !isModuleNotReady && (
    toolName === 'execute_dynamic_tool'
      ? WRAPPER_NOT_FOUND_RE.test(errorMessage)
      : TOOL_NOT_FOUND_RE.test(errorMessage)
  );
  const why = isTransport
    ? 'the HTTP connection to the code-intel MCP server dropped or the server is unreachable'
    : isRbacDenied
      ? `access denied by backend RBAC/policy for '${toolName}'`
      : isModuleNotReady
        ? `the backend module owning '${toolName}' is not ready (initializing, stopped, or errored)`
        : isMissingTool
          ? `the MCP server does not have a registered handler for '${toolName}' (possible startup/reload race or version mismatch)`
          : 'the MCP bridge call failed (error from the tool or transport)';
  const nextStep = isTransport
    ? 'do NOT retry in a loop or tweak tool parameters — report that the MCP server connection is down and check server health.'
    : isRbacDenied
      ? 'do NOT retry this tool — the current user lacks MCP_ACCESS or tool permission. Ask an admin to grant access in Admin Portal → RBAC, or use an allowed local tool.'
      : isModuleNotReady
        ? 'do NOT tweak tool parameters or spam retries — wait for the backend module to finish initializing or check backend logs for module errors.'
        : isMissingTool
          ? 'do NOT tweak tool parameters or retry in a loop — check that the backend server has registered this tool and restart/reload if needed.'
          : 'check the tool name/parameters and retry once; if the error persists, report it instead of looping.';
  const code = isTransport
    ? 'mcp_transport_error'
    : isRbacDenied
      ? 'mcp_rbac_denied'
      : isModuleNotReady
        ? 'mcp_module_not_ready'
        : isMissingTool
          ? 'mcp_tool_not_found'
          : 'mcp_error';
  return {
    isError: true,
    content: [{ type: 'text' as const, text: formatDenial({
      what: `Error invoking '${toolName}': ${errorMessage}`,
      why,
      nextStep,
    }) }],
    details: { error: code, toolName, cause: errorMessage },
  };
}
