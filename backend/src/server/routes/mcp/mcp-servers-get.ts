/**
 * Get-by-id handler for the SA4E-215 MCP server routes.
 * Extracted from server/routes/mcp/servers.ts (BR-18) — no behavior change.
 *
 * SA4E-445 NEW-02(a): the by-id query carries a `project_id` predicate, so a
 * row of another project is not matched (404 — the same status the admin CRUD
 * uses).
 * SA4E-445 NEW-10: the predicate is ALWAYS present — without a declared scope
 * the query falls back to the platform default project (see
 * ./mcp-project-scope.ts), so an unscoped by-id request can no longer cross
 * the project boundary.
 * SA4E-445 NEW-02(b): a server-scoped role may not read a server outside its
 * `allowedServers` scope (the scope key of this group is the DB server_id).
 */

import type { Context } from 'hono';
import pino from 'pino';
import { getDbAdapter } from '../../../admin/admin-db.js';
import { requireMcpPermission } from './mcp-servers-auth.js';
import { rowToServer } from './mcp-servers-row.js';
import { rejectDisallowedServer } from './mcp-server-scope.js';
import { projectScopeClause, resolveScopedProjectId } from './mcp-project-scope.js';

const logger = pino({ name: 'sa4e-215-mcp-servers' });

/** Load the target row, confined to the declared project scope. */
async function loadScopedServer(
  id: string,
  scope: { clause: string; params: unknown[] },
): Promise<Record<string, unknown> | null> {
  const adapter = getDbAdapter();
  const row = await adapter.getAsync<Record<string, unknown>>(
    `SELECT * FROM mcp_servers WHERE server_id = ?${scope.clause}`, [id, ...scope.params],
  );
  return row ?? null;
}

/** GET /api/sa4e-215/mcp/servers/:id */
export async function getServerHandler(c: Context): Promise<Response> {
  const gate = await requireMcpPermission(c, 'MCP_ACCESS');
  if (gate instanceof Response) return gate;
  try {
    const id = c.req.param('id') as string;
    // NEW-02(b): the scope is checked BEFORE the lookup so an out-of-scope id
    // never discloses whether the server exists.
    const denial = rejectDisallowedServer(c, gate.roleData, id);
    if (denial) return denial;
    const scope = projectScopeClause(await resolveScopedProjectId(c, getDbAdapter()));
    const r = await loadScopedServer(id, scope);
    if (!r) {
      return c.json({ success: false, error: { code: 'ERR_006', message: 'MCP server not found' } }, 404);
    }
    return c.json({ success: true, data: rowToServer(r) });
  } catch (err: any) {
    logger.error({ err }, 'get mcp server error');
    return c.json({ success: false, error: { code: 'ERR_009', message: 'Failed to get MCP server' } }, 500);
  }
}
