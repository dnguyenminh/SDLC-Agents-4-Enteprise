/**
 * DELETE /api/admin/mcp/servers/:id — remove an MCP server config.
 * Extracted from ./mcp-crud.ts (BR-18) — no behavior change.
 */

import { getDbAdapter, recordAudit } from '../../../admin/admin-db.js';
import { addMcpLog } from './mcp.js';
import type { AdminContext } from './context.js';
import {
  getClientManager,
  rejectDisallowedServer,
  requireMcpManage,
  resolveProjectId,
} from './mcp-crud-shared.js';

/** Disconnect the server before its row is deleted. */
async function disconnectBeforeDelete(ctx: AdminContext, serverName: any): Promise<void> {
  const clientManager = getClientManager(ctx);
  if (!clientManager) return;
  try {
    await clientManager.disconnectServer(serverName);
    addMcpLog(ctx, serverName, 'INFO', `Real-time disconnect before delete`);
  } catch (e: any) {
    addMcpLog(ctx, serverName, 'WARN', `Disconnect failed: ${e.message}`);
  }
}

/** DELETE /api/admin/mcp/servers/:id — remove an MCP server config. */
export async function handleDeleteMcpServer(ctx: AdminContext, c: any): Promise<Response> {
  const gate = await requireMcpManage(ctx, c);
  if (gate instanceof Response) return gate;
  if ((gate.roleData as { allowRemove?: boolean })?.allowRemove === false) {
    return c.json({ error: 'Forbidden: not allowed to remove servers' }, 403);
  }
  const serverId = c.req.param('id');
  const disallowed = rejectDisallowedServer(c, gate.roleData, serverId);
  if (disallowed) return disallowed;
  const adapter = getDbAdapter();
  const projectId = await resolveProjectId(adapter);
  const existing = await adapter.getAsync<any>('SELECT server_id, name FROM mcp_servers WHERE (name = ? OR server_id = ?) AND project_id = ?', [serverId, serverId, projectId]);
  if (!existing) return c.json({ error: `Server "${serverId}" not found` }, 404);
  const serverName = existing.name || existing.server_id;
  await disconnectBeforeDelete(ctx, serverName);
  await adapter.runAsync('DELETE FROM mcp_servers WHERE server_id = ?', [existing.server_id]);
  addMcpLog(ctx, serverName, 'INFO', `Server removed by ${gate.user.username}`);
  await recordAudit(gate.user.userId, gate.user.username, 'REMOVE_SERVER', 'mcp', serverName);
  return c.json({ success: true, removed: serverName });
}
