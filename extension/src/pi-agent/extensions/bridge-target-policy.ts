/**
 * SA4E-445 — the chained-target policy of `execute_dynamic_tool`.
 *
 * The OLD behaviour was a HARD refusal for every target outside the static
 * TOOL_ALLOWLIST (the model kept guessing prefixed variants like
 * `code_intel_code_search` and could never reach a NEW MCP tool such as
 * `mem_ingest_file`). The policy now has THREE verdicts:
 *
 *   - malformed (missing / not a string / empty / not a concrete bare name)
 *     → reject immediately (chainedTargetDenied at the call site);
 *   - allowlisted AND proven read-only (or classified approval-free)
 *     → run without prompting;
 *   - everything else (non-allowlisted, mutating, or newly added MCP tools)
 *     → route through options.approvalHook (the in-chat Allow/Deny card);
 *       no hook (headless/tests) or a denied card FAILS CLOSED.
 *
 * Discovery stays open: find_tools lists ANY live tool; the approval card —
 * not a handwritten allowlist — is the gate for mutating targets.
 */
import { isDiscoveryTool, TOOL_ALLOWLIST } from './tool-definitions';
import { isReadOnlyTool } from '../../pi-workflow/session-host/tool-capability-registry.js';
import { requiresApproval } from '../../chat/engine/ToolApprovalClassifier';

/**
 * A concrete bare name: starts with a letter, then letters/digits/underscores.
 * Rejects spaces, dashes, slashes, colons, a leading digit/underscore and the
 * `__` transport-prefix form (mcp__server__tool). A single-underscore server
 * prefix (code_intel_*) is syntactically indistinguishable from a real bare
 * name (mem_ingest_file) — the approval card shows the CONCRETE name and an
 * unknown tool simply fails at the bridge, so it can never slip through.
 */
const BARE_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

/**
 * Tools that ALWAYS need explicit user approval when chained (mutating KB
 * writes). Kept ALIGNED with bridgeRequiresApproval (bridge-execute-handler).
 */
export const BRIDGE_APPROVAL_TOOLS: ReadonlySet<string> = new Set([
  'mem_ingest', 'mem_ingest_file', 'mem_ingest_files',
]);

/** The inner target of a dynamic call (`toolName` first, legacy `tool_name`). */
export function extractInnerTarget(params: Record<string, unknown>): unknown {
  return (params.toolName as string | undefined) || (params.tool_name as string | undefined);
}

/** True when the inner target is missing, malformed, or a discovery meta-tool. */
export function isMalformedToolTarget(inner: unknown): boolean {
  if (typeof inner !== 'string') return true;
  const name = inner.trim();
  return name.length === 0 || !BARE_NAME.test(name) || name.includes('__') || isDiscoveryTool(name);
}

/** The bridge-side approval policy of ONE tool name (classifier + KB writes). */
export function bridgeTargetRequiresApproval(toolName: string): boolean {
  return BRIDGE_APPROVAL_TOOLS.has(toolName) || requiresApproval(toolName);
}

/**
 * True when a well-formed chained target needs the user's consent: anything
 * outside the allowlist, or an allowlisted target that is NOT proven
 * read-only and IS classified approval-required (e.g. mem_ingest).
 */
export function chainedTargetNeedsApproval(inner: string): boolean {
  if (!TOOL_ALLOWLIST.has(inner)) return true;
  return !isReadOnlyTool(inner) && bridgeTargetRequiresApproval(inner);
}

/** True when the target IS on the static allowlist (the approval denial, not
 *  the allowlist denial, is the accurate fail-closed message for it). */
export function isAllowlistedTarget(inner: string): boolean {
  return TOOL_ALLOWLIST.has(inner);
}

/** The approval hook shape (BridgeOptions.approvalHook — inline, no cycle). */
export type ApprovalHook = (toolName: string, params: Record<string, unknown>) => boolean | Promise<boolean>;

/** The chained-target verdict; 'unavailable' = no hook → the caller fails closed. */
export async function resolveChainedApproval(
  target: string,
  params: Record<string, unknown>,
  approvalHook: ApprovalHook | undefined,
): Promise<'approved' | 'denied' | 'unavailable'> {
  if (!approvalHook) return 'unavailable';
  const raw = params.arguments;
  const args = (typeof raw === 'object' && raw !== null && !Array.isArray(raw))
    ? raw as Record<string, unknown>
    : {};
  return (await approvalHook(target, args)) ? 'approved' : 'denied';
}
