/**
 * Centralized enforcement for MCP tool visibility & RBAC toolAccess parity (SA4E-483).
 * Fail-closed: any policy/RBAC lookup error returns denied (`403 FORBIDDEN`).
 */
import { INTERNAL_TOOL_CATEGORIES, type EffectiveToolPolicy } from './tool-policy-types.js';
import type { ToolPolicyStore } from './ToolPolicyStore.js';

export interface CallerPrincipal {
  userId: string;
  apiKey: boolean;
}

export interface ServerToolAccessRule {
  enabled?: boolean;
  tools?: Record<string, boolean>;
}

export type ToolAccessMap = Record<string, ServerToolAccessRule>;

export type PermissionLookup = (userId: string) => Promise<Array<{ permissionId: string; roleData?: unknown }>>;

export interface EnforcementResult {
  allowed: boolean;
  code?: 'POLICY_ERROR' | 'POLICY_HIDDEN' | 'RBAC_ERROR' | 'RBAC_NO_MCP_ACCESS' | 'RBAC_TOOL_DENIED';
  reason?: string;
  policy?: EffectiveToolPolicy;
}

export interface PolicyWarnLogger {
  warn: (obj: Record<string, unknown>, msg: string) => void;
}

/**
 * Canonical serverId resolution (OI-04):
 * 1) proxied owning server name if known
 * 2) internal code-intel categories -> 'code-intel'
 * 3) fallback category || 'code-intel'
 */
export function resolveServerId(
  toolName: string,
  category?: string,
  getOwningServer?: (name: string) => string | undefined,
): string {
  const owning = getOwningServer?.(toolName);
  if (owning) return owning;
  if (!category || INTERNAL_TOOL_CATEGORIES.has(category)) return 'code-intel';
  return category;
}

/**
 * Check RBAC `roleData.toolAccess` for `(serverId, toolName)` with explicit precedence (SEC-483-08):
 * - Empty/absent toolAccess -> allowed
 * - Match `toolAccess[serverId]`, else fallback `toolAccess['*']`; if neither -> denied
 * - `enabled: false` on matched server rule -> denied unconditionally
 * - `tools[toolName] === false` -> denied
 */
export function isAllowedByToolAccess(
  toolAccess: ToolAccessMap | undefined,
  serverId: string,
  toolName: string,
): boolean {
  if (!toolAccess || Object.keys(toolAccess).length === 0) return true;
  const serverRule = toolAccess[serverId] ?? toolAccess['*'];
  if (!serverRule) return false;
  if (serverRule.enabled === false) return false;
  const toolPerms = serverRule.tools;
  if (toolPerms && toolPerms[toolName] === false) return false;
  return true;
}

export async function hasPermission(
  userId: string,
  permissionId: string,
  getPermissions: PermissionLookup,
): Promise<boolean> {
  try {
    const perms = await getPermissions(userId);
    return perms.some((p) => p.permissionId === permissionId);
  } catch {
    return false;
  }
}

/**
 * Enforce both visibility policy (for ALL callers incl. API key) and
 * `MCP_ACCESS.roleData.toolAccess` (for session callers). Fail-closed on error.
 */
export async function enforceToolAccessAndPolicy(
  serverId: string,
  toolName: string,
  caller: CallerPrincipal | null,
  store: ToolPolicyStore,
  getPermissions: PermissionLookup,
  logger?: PolicyWarnLogger,
): Promise<EnforcementResult> {
  let policy: EffectiveToolPolicy;
  try {
    policy = await store.getEffectivePolicy(serverId, toolName);
  } catch (err) {
    logger?.warn({ err, serverId, toolName, userId: caller?.userId }, '[tool-policy] getEffectivePolicy failed (fail-closed)');
    return { allowed: false, code: 'POLICY_ERROR', reason: `Access denied for tool '${toolName}' (POLICY_ERROR)` };
  }

  if (policy.visibility === 'hidden') {
    logger?.warn({ serverId, toolName, userId: caller?.userId }, '[tool-policy] tool hidden by policy');
    return { allowed: false, code: 'POLICY_HIDDEN', reason: `Access denied for tool '${toolName}' (POLICY_HIDDEN)`, policy };
  }

  if (caller && !caller.apiKey && caller.userId !== 'api-key-user') {
    try {
      const perms = await getPermissions(caller.userId);
      const mcpAccess = perms.find((p) => p.permissionId === 'MCP_ACCESS');
      if (!mcpAccess) {
        logger?.warn({ serverId, toolName, userId: caller.userId }, '[tool-policy] caller lacks MCP_ACCESS');
        return { allowed: false, code: 'RBAC_NO_MCP_ACCESS', reason: `Access denied for tool '${toolName}' (RBAC_NO_MCP_ACCESS)`, policy };
      }
      const roleData = mcpAccess.roleData as { toolAccess?: ToolAccessMap } | undefined;
      if (!isAllowedByToolAccess(roleData?.toolAccess, serverId, toolName)) {
        logger?.warn({ serverId, toolName, userId: caller.userId }, '[tool-policy] denied by RBAC toolAccess');
        return { allowed: false, code: 'RBAC_TOOL_DENIED', reason: `Access denied for tool '${toolName}' (RBAC_TOOL_DENIED)`, policy };
      }
    } catch (err) {
      logger?.warn({ err, serverId, toolName, userId: caller.userId }, '[tool-policy] RBAC permission lookup failed (fail-closed)');
      return { allowed: false, code: 'RBAC_ERROR', reason: `Access denied for tool '${toolName}' (RBAC_ERROR)`, policy };
    }
  }

  return { allowed: true, policy };
}

/** Helper to check if a session caller holds MCP_ACCESS and extract toolAccess map. */
export async function getCallerToolAccess(
  caller: CallerPrincipal,
  getPermissions: PermissionLookup,
): Promise<{ hasAccess: boolean; toolAccess?: ToolAccessMap; canManage: boolean }> {
  if (caller.apiKey || caller.userId === 'api-key-user') {
    return { hasAccess: true, toolAccess: undefined, canManage: false };
  }
  const perms = await getPermissions(caller.userId);
  const mcpAccess = perms.find((p) => p.permissionId === 'MCP_ACCESS');
  const canManage = perms.some((p) => p.permissionId === 'MCP_MANAGE');
  if (!mcpAccess) return { hasAccess: false, canManage };
  const roleData = mcpAccess.roleData as { toolAccess?: ToolAccessMap } | undefined;
  return { hasAccess: true, toolAccess: roleData?.toolAccess, canManage };
}
