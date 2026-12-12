/**
 * Shared authentication + authorization gate for the SA4E-215 MCP server routes.
 * SA4E-445 RES-03: authentication is NOT authorization. A live session in a
 * group without MCP permissions (e.g. grp-viewer) must not be able to manage
 * MCP server configs — that is a process-execution primitive.
 *   read methods (GET)            -> MCP_ACCESS
 *   mutating methods (POST, ...)  -> MCP_MANAGE
 *
 * SA4E-445 NEW-02(b): the gate also returns the `role_data` of the matched
 * permission, so the handlers can enforce the per-role `allowedServers` scope.
 */

import type { Context } from 'hono';
import { requireSa4eUser } from '../sa4e-215/guard.js';
import { checkMcpPermissionForUser } from '../../middleware/sa4e-permission-guard.js';
import type { McpPermission } from '../../middleware/sa4e-permission-guard.js';
import type { Sa4eUser } from './mcp-servers-types.js';

/** The authenticated caller plus the role_data of the matched MCP permission. */
export interface McpAuthContext {
  auth: Sa4eUser;
  roleData: Record<string, unknown>;
}

/**
 * Resolve the caller and enforce the required MCP permission.
 * @returns the auth context, or the Response to return as-is
 */
export async function requireMcpPermission(
  c: Context,
  permission: McpPermission,
): Promise<McpAuthContext | Response> {
  const auth = await requireSa4eUser(c);
  if (auth instanceof Response) return auth;
  const denial = await checkMcpPermissionForUser(c, auth.userId, permission);
  if (denial) return denial;
  const roleData = (c.get('mcpRoleData') ?? {}) as Record<string, unknown>;
  return { auth, roleData };
}
