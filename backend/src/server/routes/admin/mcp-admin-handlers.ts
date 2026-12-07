/**
 * mcp-admin-handlers — the admin MCP server route handlers.
 * Extracted from ./mcp.ts (SA4E-445 line-count gate) — behaviour unchanged:
 * the same status codes, the same bodies and the same audit entries.
 *
 * SA4E-445 NEW-01: the LIST read model masks the persisted `env` values.
 * SA4E-445 NEW-13: EVERY helper that reads `roleData.allowedServers` now
 * honours the literal `'*'` wildcard (unrestricted) through the ONE shared
 * scope helper (../mcp/mcp-server-scope.ts). The restart route already
 * honoured it; the LIST / toggle / logs routes treated `'*'` as a server
 * NAME, so a role scoped to the wildcard was refused everywhere.
 */

import { getDbAdapter, recordAudit } from '../../../admin/admin-db.js';
import type { AdminContext } from './context.js';
import { addMcpLog } from './mcp-log.js';
import { getClientManager } from './mcp-crud-shared.js';
import { rowToAdminServer, safeParseJson } from './mcp-admin-view.js';
import type { McpServerRow } from './mcp-admin-view.js';
import { filterAllowedServers, rejectDisallowedServer } from '../mcp/mcp-server-scope.js';

/**
 * 403 when the target server is outside the role's allowedServers scope.
 * NEW-13: the shared helper honours the literal `'*'` wildcard (unrestricted).
 *
 * NO route of this group must refuse the wildcard: `'*'` is the platform's
 * own convention (the admin CRUD and the SA4E-215 group both honour it), so
 * honouring it here does not widen the control beyond what the operator
 * declared — it only makes the LIST / toggle / logs routes agree with the
 * restart route and with the other two surfaces.
 */
function rejectServerOutsideScope(c: any, roleData: any, serverId: string): Response | null {
  return rejectDisallowedServer(c, roleData, serverId);
}

/** The internal (in-process) MCP server entry of the admin list. */
function buildInternalServerEntry(ctx: AdminContext): any | null {
  const allHandlers = ctx.registry?.getToolHandlers?.();
  if (!allHandlers) return null;
  const allDefs = ctx.registry?.getAllToolDefinitions?.() || [];
  const defMap = new Map(allDefs.map((d: any) => [d.name, d.description || '']));
  const internalTools = Array.from(allHandlers.keys());
  return {
    id: 'code-intel', name: 'code-intel', url: 'internal', type: 'internal',
    transportType: 'internal', command: '', args: [], env: {}, disabled: false,
    status: 'running',
    tools: internalTools.map((t: unknown) => ({
      name: t as string, description: defMap.get(t as string) || '', enabled: true,
    })),
  };
}

/** Load every persisted MCP server row as an admin read model. */
async function loadAdminMcpServers(ctx: AdminContext): Promise<any[]> {
  const clientManager = getClientManager(ctx);
  let servers: any[] = [];
  try {
    const rows = await getDbAdapter().allAsync<McpServerRow>('SELECT * FROM mcp_servers');
    servers = rows.map((row) => {
      const name = String(row.name ?? '');
      return rowToAdminServer(row, ctx.toolToggles[name] || {}, clientManager);
    });
  } catch (err) {
    ctx.logger.warn({ err, context: 'mcp-list-db' }, 'Failed to list MCP servers from DB');
  }
  const internal = buildInternalServerEntry(ctx);
  if (internal) servers.push(internal);
  return servers;
}

/** Filter the listed servers to the role's allowedServers scope (NEW-13). */
function filterByAllowedServers(servers: any[], roleData: any): any[] {
  return filterAllowedServers(servers, roleData, (server) => String(server.id ?? ''));
}

/** The spawn config of a persisted row (the REAL env values are required here). */
function buildSpawnConfig(row: any): Record<string, unknown> {
  const transportType = row.transport_type === 'streamable-http' ? 'httpStream' : row.transport_type;
  return {
    name: row.name,
    url: row.url,
    command: row.command,
    args: safeParseJson(row.args) || [],
    // SPAWN path (NEW-01): the REAL env values are required here — they are
    // handed to the child process. Only the READ models are masked.
    env: safeParseJson(row.env) || {},
    type: transportType,
    transportType,
    disabled: !!row.disabled,
    autoApprove: safeParseJson(row.auto_approve) || [],
  };
}

/** Disconnect + connect the target server again (the SPAWN path). */
async function restartMcpServer(ctx: AdminContext, c: any, serverId: string): Promise<Response> {
  const clientManager = getClientManager(ctx);
  if (!clientManager) return c.json({ success: true, message: 'Restart signal sent' });
  try {
    await clientManager.disconnectServer(serverId);
    const row = await getDbAdapter().getAsync<any>(
      'SELECT * FROM mcp_servers WHERE name = ? OR server_id = ?', [serverId, serverId],
    );
    if (!row || row.disabled) return c.json({ success: true, message: 'Restart signal sent' });
    await clientManager.connectServer(serverId, buildSpawnConfig(row));
    const toolCount = clientManager.getServerToolCount(serverId);
    addMcpLog(ctx, serverId, 'INFO', `Reconnected. ${toolCount} tools loaded.`);
    return c.json({ success: true, status: 'connected', tools: toolCount });
  } catch (err: any) {
    addMcpLog(ctx, serverId, 'ERROR', `Restart failed: ${err.message}`);
    return c.json({ success: false, error: err.message, status: 'disconnected' });
  }
}

/** GET /api/admin/mcp/servers — the admin list of the MCP servers. */
export async function listAdminMcpServersHandler(ctx: AdminContext, c: any): Promise<Response> {
  const user = await ctx.requireAuth(c);
  if (user instanceof Response) return user;
  const permCheck = await ctx.requirePermission(c, user.userId, 'MCP_ACCESS');
  if (permCheck instanceof Response) return permCheck;
  const servers = await loadAdminMcpServers(ctx);
  return c.json({ servers: filterByAllowedServers(servers, permCheck.roleData) });
}

/** POST /api/admin/mcp/servers/:id/restart — reconnect a child server. */
export async function restartAdminMcpServerHandler(ctx: AdminContext, c: any): Promise<Response> {
  const user = await ctx.requireAuth(c);
  if (user instanceof Response) return user;
  const permCheck = await ctx.requirePermission(c, user.userId, 'MCP_MANAGE');
  if (permCheck instanceof Response) return permCheck;
  if ((permCheck.roleData as { allowRestart?: boolean })?.allowRestart === false) {
    return c.json({ error: 'Forbidden: not allowed to restart servers' }, 403);
  }
  const serverId = c.req.param('id');
  // NEW-13: the wildcard semantics of this route are UNCHANGED (it already
  // honoured the literal '*') — the shared helper implements exactly that.
  const denial = rejectServerOutsideScope(c, permCheck.roleData, serverId);
  if (denial) return denial;
  addMcpLog(ctx, serverId, 'INFO', `Server restart requested by ${user.username}`);
  await recordAudit(user.userId, user.username, 'RESTART_SERVER', 'mcp', serverId);
  return restartMcpServer(ctx, c, serverId);
}

/** POST /api/admin/mcp/servers/:id/tools/:toolName/toggle — enable / disable a tool. */
export async function toggleAdminMcpToolHandler(ctx: AdminContext, c: any): Promise<Response> {
  const user = await ctx.requireAuth(c);
  if (user instanceof Response) return user;
  const permCheck = await ctx.requirePermission(c, user.userId, 'MCP_MANAGE');
  if (permCheck instanceof Response) return permCheck;
  const serverId = c.req.param('id');
  const denial = rejectServerOutsideScope(c, permCheck.roleData, serverId);
  if (denial) return denial;
  const toolName = c.req.param('toolName');
  const { enabled } = await c.req.json();
  if (!ctx.toolToggles[serverId]) ctx.toolToggles[serverId] = {};
  ctx.toolToggles[serverId][toolName] = enabled !== false;
  addMcpLog(ctx, serverId, 'INFO', `Tool "${toolName}" ${enabled !== false ? 'enabled' : 'disabled'} by ${user.username}`);
  await recordAudit(user.userId, user.username, 'TOGGLE_TOOL', 'mcp', `${serverId}/${toolName}`, JSON.stringify({ enabled }));
  return c.json({ success: true, serverId, toolName, enabled: enabled !== false });
}

/** GET /api/admin/mcp/servers/:id/logs — the admin log of one child server. */
export async function adminMcpServerLogsHandler(ctx: AdminContext, c: any): Promise<Response> {
  const user = await ctx.requireAuth(c);
  if (user instanceof Response) return user;
  const permCheck = await ctx.requirePermission(c, user.userId, 'MCP_ACCESS');
  if (permCheck instanceof Response) return permCheck;
  const serverId = c.req.param('id');
  const denial = rejectServerOutsideScope(c, permCheck.roleData, serverId);
  if (denial) return denial;
  return c.json({ serverId, logs: ctx.mcpServerLogs[serverId] || [] });
}
