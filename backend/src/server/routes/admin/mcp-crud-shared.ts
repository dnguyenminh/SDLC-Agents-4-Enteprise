/**
 * Shared helpers for the admin MCP server CRUD routes.
 * Extracted from ./mcp-crud.ts (BR-18) — no behavior change.
 */

import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { ServerConfig } from '../../../modules/orchestration/McpConfigService.js';
import {
  formatMcpConfigViolations,
  validateMcpServerConfig,
} from '../../../modules/orchestration/McpServerConfigValidator.js';
import { validateMcpServerConfigAsync } from '../../../modules/orchestration/McpServerConfigValidator-async.js';
import type { AdminContext } from './context.js';

/**
 * The per-role `allowedServers` scope helper now lives in the shared module
 * `server/routes/mcp/mcp-server-scope.ts` so that the admin CRUD, the SA4E-215
 * handlers and the file-based `/api/mcp-servers/*` group share ONE
 * implementation. It is re-exported here so the existing import path and the
 * existing behaviour stay unchanged.
 */
export { rejectDisallowedServer } from '../mcp/mcp-server-scope.js';

/**
 * Validate an MCP server config with the shared validator (SA4E-445 RES-02).
 * @returns an error message when the config is invalid, otherwise null
 */
export function mcpConfigViolation(config: ServerConfig): string | null {
  const violations = validateMcpServerConfig(config);
  if (violations.length === 0) return null;
  return `Invalid MCP server configuration: ${formatMcpConfigViolations(violations)}`;
}

/**
 * Validate an MCP server config with the ASYNC layer (SA4E-445 NEW-08): the
 * synchronous rules plus the DNS-resolution check.
 * @returns an error message when the config is invalid, otherwise null
 */
export async function mcpConfigViolationAsync(config: ServerConfig): Promise<string | null> {
  const violations = await validateMcpServerConfigAsync(config);
  if (violations.length === 0) return null;
  return `Invalid MCP server configuration: ${formatMcpConfigViolations(violations)}`;
}

/** Authenticate the caller and require the MCP_MANAGE permission. */
export async function requireMcpManage(
  ctx: AdminContext,
  c: any,
): Promise<{ user: any; roleData: any } | Response> {
  const user = await ctx.requireAuth(c);
  if (user instanceof Response) return user;
  const permCheck = await ctx.requirePermission(c, user.userId, 'MCP_MANAGE');
  if (permCheck instanceof Response) return permCheck;
  return { user, roleData: permCheck.roleData };
}

/** The orchestration client manager (absent when the module is not registered). */
export function getClientManager(ctx: AdminContext): any {
  const orchestration = ctx.registry?.getModule?.('orchestration');
  return orchestration?.getClientManager?.();
}

/** Canonical owner id for global, project-independent MCP servers. */
export const GLOBAL_MCP_PROJECT_ID = 'global';

/** MCP servers are global (never owned by a random row from `project_registry`). */
export async function resolveProjectId(_adapter: DatabaseAdapter): Promise<string> {
  return GLOBAL_MCP_PROJECT_ID;
}
