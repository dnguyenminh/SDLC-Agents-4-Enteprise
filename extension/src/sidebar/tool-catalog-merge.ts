/**
 * Pure merge helper for Tools & Approvals Manager (SA4E-483).
 * Merges static local TOOLS + live backend MCP catalog + Memento allow/deny grants
 * (`workspace` & `global`). Surfaces parameter summaries for dispatcher tools
 * (`execute_dynamic_tool` & `find_tools`) and preserves raw `key` for exact revocation.
 */
import type { RemoteToolEntry, RemoteToolPolicy } from './tool-catalog-fetcher';

export type ApprovalScope = 'workspace' | 'global';
export type GrantDecision = 'allow' | 'deny';
export type ToolKind = 'MCP Tool' | 'Sandbox' | 'Built-in';

const DISPATCHER_TOOLS = new Set(['execute_dynamic_tool', 'find_tools']);

export interface LocalToolInfo {
  name: string;
  kind?: ToolKind;
  description?: string;
  parameters?: unknown;
}

export interface MergedToolCatalogRow {
  /** Raw key stored in Memento (or canonical tool name for unsaved rows). */
  key: string;
  /** Display name with leading `tool:` stripped. */
  displayName: string;
  kind: ToolKind;
  /** Present only when row represents a persisted Memento rule. */
  scope?: ApprovalScope;
  /** Present only when row represents a persisted allow/deny rule. */
  decision?: GrantDecision;
  saved: boolean;
  serverId?: string;
  description?: string;
  /** Compact schema hint (e.g. `tool_name*: string, arguments: object`). */
  parametersSummary?: string;
  /** True for router/dispatcher tools whose arguments select nested tools. */
  isDispatcher: boolean;
  source: string;
  policy?: RemoteToolPolicy;
  /** SEC-483-03: true when server mandates `requireApproval: 'always'` over a saved allow grant. */
  serverOverrideAlways: boolean;
  approvalStatus:
    | 'Always Allow (workspace)'
    | 'Always Allow (global)'
    | 'Denied (workspace)'
    | 'Denied (global)'
    | 'Prompted (server override)'
    | 'Ask (default)';
}

function stripToolPrefix(key: string): string {
  return key.startsWith('tool:') ? key.slice(5) : key;
}

function summarizeParameters(schema: unknown): string | undefined {
  if (!schema || typeof schema !== 'object') return undefined;
  const obj = schema as { properties?: Record<string, { type?: string }>; required?: string[] };
  if (!obj.properties || typeof obj.properties !== 'object') return undefined;
  const req = new Set(Array.isArray(obj.required) ? obj.required : []);
  const parts = Object.entries(obj.properties).map(([name, meta]) => {
    const t = meta && typeof meta.type === 'string' ? meta.type : 'any';
    return `${name}${req.has(name) ? '*' : ''}: ${t}`;
  });
  return parts.length > 0 ? parts.join(', ') : undefined;
}

function resolveApprovalStatus(
  saved: boolean,
  scope: ApprovalScope | undefined,
  decision: GrantDecision | undefined,
  policy?: RemoteToolPolicy,
): MergedToolCatalogRow['approvalStatus'] {
  if (!saved || !scope) return 'Ask (default)';
  if (decision === 'deny') return scope === 'workspace' ? 'Denied (workspace)' : 'Denied (global)';
  if (policy?.requireApproval === 'always') return 'Prompted (server override)';
  return scope === 'workspace' ? 'Always Allow (workspace)' : 'Always Allow (global)';
}

/**
 * SEC-483-03: Returns true when a local `"Always Allow"` Memento grant MUST be ignored
 * because backend policy mandates `requireApproval === 'always'`.
 */
export function isLocalGrantOverriddenByPolicy(policy?: RemoteToolPolicy): boolean {
  return policy?.requireApproval === 'always';
}

export function mergeToolCatalog(
  localTools: readonly LocalToolInfo[],
  remoteTools: readonly RemoteToolEntry[],
  workspaceKeys: readonly string[],
  globalKeys: readonly string[],
  workspaceDeniedKeys: readonly string[] = [],
  globalDeniedKeys: readonly string[] = [],
): MergedToolCatalogRow[] {
  const localMap = new Map<string, LocalToolInfo>();
  for (const t of localTools) localMap.set(t.name, t);

  const remoteMap = new Map<string, RemoteToolEntry>();
  for (const r of remoteTools) remoteMap.set(r.name, r);

  const rows: MergedToolCatalogRow[] = [];
  const coveredToolNames = new Set<string>();

  const pushGrant = (rawKey: string, scope: ApprovalScope, decision: GrantDecision) => {
    const isTool = rawKey.startsWith('tool:');
    const displayName = stripToolPrefix(rawKey);
    const remote = isTool ? remoteMap.get(displayName) : undefined;
    const local = isTool ? localMap.get(displayName) : undefined;
    if (isTool) coveredToolNames.add(displayName);
    const policy = remote?._policy;
    const serverOverrideAlways = decision === 'allow' && Boolean(policy && isLocalGrantOverriddenByPolicy(policy));
    const srcStore = scope === 'workspace' ? 'workspaceState' : 'globalState';
    const rowKind: ToolKind = !isTool ? 'Sandbox' : (local?.kind ?? 'MCP Tool');
    rows.push({
      key: rawKey,
      displayName,
      kind: rowKind,
      scope,
      decision,
      saved: true,
      serverId: remote?.serverId,
      description: remote?.description ?? local?.description,
      parametersSummary: summarizeParameters(remote?.parameters ?? local?.parameters),
      isDispatcher: DISPATCHER_TOOLS.has(displayName),
      source: decision === 'deny' ? `${srcStore} (deny)` : srcStore,
      policy,
      serverOverrideAlways,
      approvalStatus: resolveApprovalStatus(true, scope, decision, policy),
    });
  };

  for (const k of workspaceKeys) pushGrant(k, 'workspace', 'allow');
  for (const k of globalKeys) pushGrant(k, 'global', 'allow');
  for (const k of workspaceDeniedKeys) pushGrant(k, 'workspace', 'deny');
  for (const k of globalDeniedKeys) pushGrant(k, 'global', 'deny');

  const catalogNames = new Set<string>([...localMap.keys(), ...remoteMap.keys()]);
  for (const name of catalogNames) {
    if (coveredToolNames.has(name)) continue;
    const local = localMap.get(name);
    const remote = remoteMap.get(name);
    const sourceParts: string[] = [];
    if (local) sourceParts.push(local.kind === 'Built-in' ? 'built-in local' : 'local TOOLS');
    if (remote) sourceParts.push(`live MCP (${remote.serverId || 'code-intel'})`);
    rows.push({
      key: name,
      displayName: name,
      kind: local?.kind ?? 'MCP Tool',
      saved: false,
      serverId: remote?.serverId,
      description: remote?.description ?? local?.description,
      parametersSummary: summarizeParameters(remote?.parameters ?? local?.parameters),
      isDispatcher: DISPATCHER_TOOLS.has(name),
      source: sourceParts.join(' + '),
      policy: remote?._policy,
      serverOverrideAlways: false,
      approvalStatus: 'Ask (default)',
    });
  }

  return rows.sort((a, b) => {
    if (a.saved !== b.saved) return a.saved ? -1 : 1;
    if (a.saved && b.saved && a.scope !== b.scope) return a.scope === 'workspace' ? -1 : 1;
    if (a.isDispatcher !== b.isDispatcher) return a.isDispatcher ? -1 : 1;
    return a.displayName.localeCompare(b.displayName) || a.key.localeCompare(b.key);
  });
}
