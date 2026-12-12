/**
 * sa4e-permission-guard.ts — RBAC guard for the MCP server configuration APIs.
 * SA4E-445 RES-03 (authentication without authorization).
 *
 * `requireSa4eSession` proves that the caller holds a live DB session. That is
 * NOT authorization: the seeded group `grp-viewer` has no MCP permission at
 * all and `grp-dev` only has MCP_ACCESS, yet both could create / update /
 * delete MCP server configs — which is a process-execution primitive.
 *
 * The guard resolves the session user with the shared SA4E-215 helper
 * (`requireSa4eUser`) and looks the permission up with
 * `getUserPermissions(userId)`. It fails closed: a missing permission list, a
 * missing matching permission or a lookup error all yield HTTP 403.
 */

import type { Context, MiddlewareHandler } from 'hono';
import { getUserPermissions } from '../../admin/db/groups.js';
import { requireSa4eUser } from '../routes/sa4e-215/guard.js';
import { MCP_ROLE_DATA_KEY } from '../routes/mcp/mcp-server-scope.js';
import { sa4eUnauthorized } from './sa4e-session-guard.js';

/** MCP permissions understood by this guard. */
export type McpPermission = 'MCP_ACCESS' | 'MCP_MANAGE';

/** A granted MCP permission together with the role_data of the matching entry. */
export interface McpPermissionGrant {
  permission: McpPermission;
  roleData: Record<string, unknown>;
}

/** HTTP methods that mutate an MCP server config. */
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** 403 body used when the caller lacks the required permission. */
function forbidden(c: Context, permission: McpPermission): Response {
  return c.json(
    { success: false, error: { code: 'ERR_002', message: `Forbidden: missing permission ${permission}` } },
    403,
  );
}

/**
 * Resolve the permission grant of a user.
 *
 * NEW-02(b): the grant carries the `role_data` of the matching permission, so
 * the route handlers can enforce the per-role `allowedServers` scope that the
 * admin CRUD already enforced.
 *
 * @param userId the authenticated user id
 * @param permission the required MCP permission
 * @returns the grant, or null when the user does not hold the permission
 */
export async function resolveMcpPermissionGrant(
  userId: string,
  permission: McpPermission,
): Promise<McpPermissionGrant | null> {
  const permissions = await getUserPermissions(userId);
  if (!permissions || permissions.length === 0) return null;
  const matched = permissions.find((entry) => entry.permissionId === permission);
  if (!matched) return null;
  return { permission, roleData: (matched.roleData ?? {}) as Record<string, unknown> };
}

/**
 * Check a permission for an already authenticated user.
 * @param c the Hono context
 * @param userId the authenticated user id
 * @param permission the required MCP permission
 * @returns a 403 Response when the permission is missing, otherwise null
 */
export async function checkMcpPermissionForUser(
  c: Context,
  userId: string,
  permission: McpPermission,
): Promise<Response | null> {
  try {
    const grant = await resolveMcpPermissionGrant(userId, permission);
    if (!grant) return forbidden(c, permission);
    // NEW-02(b): carry the role_data into the request context so the route
    // handlers can apply the allowedServers scope (fail closed on lookup error).
    c.set(MCP_ROLE_DATA_KEY, grant.roleData);
    return null;
  } catch {
    // A failed permission lookup must fail closed, never open.
    return forbidden(c, permission);
  }
}

/**
 * Resolve the session user and check the required MCP permission.
 * @returns a 401/403 Response when access is refused, otherwise null
 */
export async function checkMcpPermission(c: Context, permission: McpPermission): Promise<Response | null> {
  let userId: string;
  try {
    const user = await requireSa4eUser(c);
    if (user instanceof Response) return user;
    userId = user.userId;
  } catch {
    return sa4eUnauthorized(c);
  }
  return checkMcpPermissionForUser(c, userId, permission);
}

/** Middleware factory: require one fixed MCP permission. */
export function requireMcpPermission(permission: McpPermission): MiddlewareHandler {
  return async (c, next) => {
    const denial = await checkMcpPermission(c, permission);
    if (denial) return denial;
    return next();
  };
}

/**
 * Middleware: read methods need MCP_ACCESS, mutating methods need MCP_MANAGE.
 */
export const requireMcpPermissionForMethod: MiddlewareHandler = async (c, next) => {
  const method = c.req.method.toUpperCase();
  const permission: McpPermission = MUTATING_METHODS.has(method) ? 'MCP_MANAGE' : 'MCP_ACCESS';
  const denial = await checkMcpPermission(c, permission);
  if (denial) return denial;
  return next();
};
