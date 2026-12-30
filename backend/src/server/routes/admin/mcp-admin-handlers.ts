/**
 * mcp-admin-handlers — the admin MCP server route handlers.
 * SA4E-445 NEW-01 / NEW-13 preserved unchanged.
 * SA4E-483: hydrates persisted tool policies for external & `code-intel` internal servers,
 * and routes legacy toggle writes through `ctx.toolPolicyStore`.
 */

import { getDbAdapter, recordAudit } from '../../../admin/admin-db.js';
import type { AdminContext } from './context.js';
import { addMcpLog } from './mcp-log.js';
import { getClientManager } from './mcp-crud-shared.js';
import { formatAdminToolEntry, rowToAdminServer, safeParseJson } from './mcp-admin-view.js';
import type { McpServerRow } from './mcp-admin-view.js';
import { filterAllowedServers, rejectDisallowedServer } from '../mcp/mcp-server-scope.js';

function rejectServerOutsideScope(c: any, roleData: any, serverId: string): Response | null {
  return rejectDisallowedServer(c, roleData, serverId);
}

/** The internal (in-process) MCP server entry with persisted policy metadata. */
async function buildInternalServerEntry(ctx: AdminContext): Promise<any | null> {
  const allHandlers = ctx.registry?.getToolHandlers?.();
  if (!allHandlers) return null;
  const allDefs = ctx.registry?.getAllToolDefinitions?.() || [];
  const defMap = new Map<string, string>(allDefs.map((d: any) => [d.name, String(d.description || '')]));
  const internalTools = Array.from(allHandlers.keys()) as string[];
  let policyMap: Map<string, import('../../tool-policy/tool-policy-types.js').EffectiveToolPolicy> | undefined;
  try {
    policyMap = await ctx.toolPolicyStore.listPoliciesForServer('code-intel');
  } catch (err) {
    ctx.logger.warn({ err, context: 'mcp-list-internal-policies' }, 'Failed to load code-intel tool policies');
  }
  const toggles = ctx.toolToggles['code-intel'] || {};
  return {
    id: 'code-intel', name: 'code-intel', url: 'internal', type: 'internal',
    transportType: 'internal', command: '', args: [], env: {}, disabled: false,
    status: 'running',
    tools: internalTools.map((t) => formatAdminToolEntry(t, defMap.get(t) || '', toggles, policyMap)),
  };
}

/** Load every persisted MCP server row with tool policies hydrated. */
async function loadAdminMcpServers(ctx: AdminContext): Promise<any[]> {
  const clientManager = getClientManager(ctx);
  const servers: any[] = [];
  try {
    const rows = await getDbAdapter().allAsync<McpServerRow>('SELECT * FROM mcp_servers');
    for (const row of rows) {
      const name = String(row.name ?? '');
      let policyMap: Map<string, import('../../tool-policy/tool-policy-types.js').EffectiveToolPolicy> | undefined;
      try {
        policyMap = await ctx.toolPolicyStore.listPoliciesForServer(name);
      } catch (err) {
        ctx.logger.warn({ err, serverId: name }, 'Failed to load tool policies for server');
      }
      servers.push(rowToAdminServer(row, ctx.toolToggles[name] || {}, clientManager, policyMap));
    }
  } catch (err) {
    ctx.logger.warn({ err, context: 'mcp-list-db' }, 'Failed to list MCP servers from DB');
  }
  const internal = await buildInternalServerEntry(ctx);
  if (internal) servers.push(internal);
  return servers;
}

function filterByAllowedServers(servers: any[], roleData: any): any[] {
  return filterAllowedServers(servers, roleData, (server) => String(server.id ?? ''));
}

function buildSpawnConfig(row: any): Record<string, unknown> {
  const transportType = row.transport_type === 'streamable-http' ? 'httpStream' : row.transport_type;
  return {
    name: row.name,
    url: row.url,
    command: row.command,
    args: safeParseJson(row.args) || [],
    env: safeParseJson(row.env) || {},
    type: transportType,
    transportType,
    disabled: !!row.disabled,
    autoApprove: safeParseJson(row.auto_approve) || [],
  };
}

async function restartMcpServer(ctx: AdminContext, c: any, serverId: string): Promise<Response> {
  const clientManager = getClientManager(ctx);
  if (!clientManager) return c.json({ success: true, message: 'Restart signal sent' });
  try {
    const row = await getDbAdapter().getAsync<any>(
      'SELECT * FROM mcp_servers WHERE name = ? OR server_id = ?', [serverId, serverId],
    );
    const serverName = row ? String(row.name) : serverId;
    await clientManager.disconnectServer(serverName);
    if (!row || row.disabled) return c.json({ success: true, message: 'Restart signal sent' });
    await clientManager.connectServer(serverName, buildSpawnConfig(row));
    const toolCount = clientManager.getServerToolCount(serverName);
    addMcpLog(ctx, serverName, 'INFO', `Reconnected. ${toolCount} tools loaded.`);
    return c.json({ success: true, status: 'connected', tools: toolCount });
  } catch (err: any) {
    addMcpLog(ctx, serverId, 'ERROR', `Restart failed: ${err.message}`);
    return c.json({ success: false, error: err.message, status: 'disconnected' });
  }
}

/** GET /api/admin/mcp/servers */
export async function listAdminMcpServersHandler(ctx: AdminContext, c: any): Promise<Response> {
  const user = await ctx.requireAuth(c);
  if (user instanceof Response) return user;
  const permCheck = await ctx.requirePermission(c, user.userId, 'MCP_ACCESS');
  if (permCheck instanceof Response) return permCheck;
  const servers = await loadAdminMcpServers(ctx);
  return c.json({ servers: filterByAllowedServers(servers, permCheck.roleData) });
}

/** POST /api/admin/mcp/servers/:id/restart */
export async function restartAdminMcpServerHandler(ctx: AdminContext, c: any): Promise<Response> {
  const user = await ctx.requireAuth(c);
  if (user instanceof Response) return user;
  const permCheck = await ctx.requirePermission(c, user.userId, 'MCP_MANAGE');
  if (permCheck instanceof Response) return permCheck;
  if ((permCheck.roleData as { allowRestart?: boolean })?.allowRestart === false) {
    return c.json({ error: 'Forbidden: not allowed to restart servers' }, 403);
  }
  const serverId = c.req.param('id');
  const denial = rejectServerOutsideScope(c, permCheck.roleData, serverId);
  if (denial) return denial;
  addMcpLog(ctx, serverId, 'INFO', `Server restart requested by ${user.username}`);
  await recordAudit(user.userId, user.username, 'RESTART_SERVER', 'mcp', serverId);
  return restartMcpServer(ctx, c, serverId);
}

/** POST /api/admin/mcp/servers/:id/tools/:toolName/toggle — legacy compat backed by toolPolicyStore. */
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
  const isEnabled = enabled !== false;
  const visibility = isEnabled ? 'visible' : 'hidden';

  const before = await ctx.toolPolicyStore.getEffectivePolicy(serverId, toolName);
  const after = await ctx.toolPolicyStore.upsertPolicy(serverId, toolName, { visibility }, user.userId);
  if (!ctx.toolToggles[serverId]) ctx.toolToggles[serverId] = {};
  ctx.toolToggles[serverId][toolName] = isEnabled;

  addMcpLog(ctx, serverId, 'INFO', `Tool "${toolName}" ${isEnabled ? 'enabled' : 'disabled'} by ${user.username}`);
  const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || '';
  try {
    await recordAudit(
      user.userId, user.username, 'TOGGLE_TOOL', 'mcp', `${serverId}/${toolName}`,
      JSON.stringify({ enabled: isEnabled, before, after }), ip,
    );
  } catch (auditErr) {
    ctx.logger.error(
      { severity: 'CRITICAL', err: auditErr, serverId, toolName, userId: user.userId },
      'CRITICAL: Failed to record audit log for legacy tool toggle',
    );
  }
  return c.json({ success: true, serverId, toolName, enabled: isEnabled, policy: after });
}

/** GET /api/admin/mcp/servers/:id/logs */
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
