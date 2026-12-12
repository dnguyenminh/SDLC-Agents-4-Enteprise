/**
 * Delete handler for the SA4E-215 MCP server routes.
 * Extracted from server/routes/mcp/servers.ts (BR-18) — no behavior change.
 *
 * SA4E-445 NEW-02(a): the by-id queries carry a `project_id` predicate, so a
 * row of another project is not matched and not deleted (404 — the same
 * status the admin CRUD uses).
 * SA4E-445 NEW-10: the predicate is ALWAYS present — without a declared scope
 * the query falls back to the platform default project (see
 * ./mcp-project-scope.ts), so an unscoped by-id request can no longer cross
 * the project boundary.
 * SA4E-445 NEW-02(b): a server-scoped role may not delete a server outside
 * its `allowedServers` scope (the scope key of this group is the DB server_id).
 */

import type { Context } from 'hono';
import pino from 'pino';
import { getDbAdapter, recordAudit } from '../../../admin/admin-db.js';
import { requireMcpPermission } from './mcp-servers-auth.js';
import { rejectDisallowedServer } from './mcp-server-scope.js';
import { projectScopeClause, resolveScopedProjectId } from './mcp-project-scope.js';

const logger = pino({ name: 'sa4e-215-mcp-servers' });

/** Delete the target row (confined to the declared project scope). */
async function deleteScopedServer(
  id: string,
  scope: { clause: string; params: unknown[] },
): Promise<boolean> {
  const adapter = getDbAdapter();
  const existing = await adapter.getAsync<{ server_id: string }>(
    `SELECT server_id FROM mcp_servers WHERE server_id = ?${scope.clause}`, [id, ...scope.params],
  );
  if (!existing) return false;
  await adapter.runAsync(
    `DELETE FROM mcp_servers WHERE server_id = ?${scope.clause}`, [id, ...scope.params],
  );
  return true;
}

/** DELETE /api/sa4e-215/mcp/servers/:id */
export async function deleteServerHandler(c: Context): Promise<Response> {
  const gate = await requireMcpPermission(c, 'MCP_MANAGE');
  if (gate instanceof Response) return gate;
  try {
    const id = c.req.param('id') as string;
    const denial = rejectDisallowedServer(c, gate.roleData, id);
    if (denial) return denial;
    const scope = projectScopeClause(await resolveScopedProjectId(c, getDbAdapter()));
    if (!await deleteScopedServer(id, scope)) {
      return c.json({ success: false, error: { code: 'ERR_006', message: 'MCP server not found' } }, 404);
    }
    await recordAudit(gate.auth.userId, gate.auth.username, 'MCP_SERVER_DELETE', 'mcp_server', id);
    return c.json({ success: true, message: 'MCP server deleted' });
  } catch (err: any) {
    logger.error({ err }, 'delete mcp server error');
    return c.json({ success: false, error: { code: 'ERR_009', message: 'Failed to delete MCP server' } }, 500);
  }
}
