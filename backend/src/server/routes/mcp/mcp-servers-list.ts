/**
 * List handler for the SA4E-215 MCP server routes.
 * Extracted from server/routes/mcp/servers.ts (BR-18) — no behavior change.
 *
 * SA4E-445 NEW-02(a): the project filter no longer comes from the query
 * string alone — without an explicit filter the list is confined to the
 * platform default project, so a caller never receives EVERY project's
 * servers. See ./mcp-project-scope.ts for the full rationale.
 * SA4E-445 NEW-02(b): a server-scoped role only sees the servers inside its
 * `allowedServers` scope (the scope key of this group is the DB server_id).
 */

import type { Context } from 'hono';
import pino from 'pino';
import { getDbAdapter } from '../../../admin/admin-db.js';
import { requireMcpPermission } from './mcp-servers-auth.js';
import { rowToServer } from './mcp-servers-row.js';
import { filterAllowedServers } from './mcp-server-scope.js';
import { resolveScopedProjectId } from './mcp-project-scope.js';

const logger = pino({ name: 'sa4e-215-mcp-servers' });

/** Build the list query (project / disabled filters). */
function buildListQuery(projectId?: string, disabled?: string): { sql: string; params: unknown[] } {
  let sql = 'SELECT * FROM mcp_servers WHERE 1=1';
  const params: unknown[] = [];
  if (projectId) { sql += ' AND project_id = ?'; params.push(projectId); }
  if (disabled !== undefined) {
    sql += ' AND disabled = ?';
    params.push(disabled === 'true' || disabled === '1' ? 1 : 0);
  }
  sql += ' ORDER BY created_at DESC';
  return { sql, params };
}

/** Query the servers of the requested project and filter them by the role scope. */
async function queryScopedServers(
  c: Context,
  roleData: Record<string, unknown>,
): Promise<Record<string, unknown>[]> {
  const adapter = getDbAdapter();
  // NEW-02(a) / NEW-10: without an explicit filter the list is confined to
  // the platform default project (the admin CRUD uses the same rule).
  const projectId = await resolveScopedProjectId(c, adapter);
  const { sql, params } = buildListQuery(projectId, c.req.query('disabled'));
  const rows = await adapter.allAsync<Record<string, unknown>>(sql, params);
  // NEW-02(b): filter the result set to the role's allowedServers scope.
  return filterAllowedServers(rows, roleData, (row) => String(row.server_id ?? ''));
}

/** GET /api/sa4e-215/mcp/servers?projectId=&disabled= */
export async function listServersHandler(c: Context): Promise<Response> {
  // SA4E-445 RES-03: a live session is not authorization — reading MCP
  // server configs requires the MCP_ACCESS permission.
  const gate = await requireMcpPermission(c, 'MCP_ACCESS');
  if (gate instanceof Response) return gate;
  try {
    const rows = await queryScopedServers(c, gate.roleData);
    return c.json({ success: true, data: rows.map(rowToServer) });
  } catch (err: any) {
    logger.error({ err }, 'list mcp servers error');
    return c.json({ success: false, error: { code: 'ERR_009', message: 'Failed to list MCP servers' } }, 500);
  }
}
