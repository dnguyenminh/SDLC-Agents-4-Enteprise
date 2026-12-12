/**
 * Update handler for the SA4E-215 MCP server routes.
 * Extracted from server/routes/mcp/servers.ts (BR-18) — no behavior change.
 *
 * SA4E-445 NEW-02(a): the by-id queries carry a `project_id` predicate, so a
 * row of another project is not matched and not modified (404 — the same
 * status the admin CRUD uses).
 * SA4E-445 NEW-10: the predicate is ALWAYS present — without a declared scope
 * the query falls back to the platform default project (see
 * ./mcp-project-scope.ts), so an unscoped by-id request can no longer cross
 * the project boundary.
 * SA4E-445 NEW-02(b): a server-scoped role may not update a server outside
 * its `allowedServers` scope (the scope key of this group is the DB server_id).
 * SA4E-445 NEW-08: the merged config is validated with the ASYNC layer, so a
 * hostname that resolves to a blocked address is never persisted.
 */

import type { Context } from 'hono';
import pino from 'pino';
import { getDbAdapter, recordAudit } from '../../../admin/admin-db.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { configViolationResponseAsync, mergeServerConfig } from './mcp-servers-config.js';
import { requireMcpPermission } from './mcp-servers-auth.js';
import { rowToServer } from './mcp-servers-row.js';
import { rejectDisallowedServer } from './mcp-server-scope.js';
import { projectScopeClause, resolveScopedProjectId } from './mcp-project-scope.js';
import type { Sa4eUser } from './mcp-servers-types.js';

const logger = pino({ name: 'sa4e-215-mcp-servers' });

/** Column updates for the patched config (only the provided fields). */
function buildServerUpdateFields(body: any): { fields: string[]; params: unknown[] } {
  const fields: string[] = [];
  const params: unknown[] = [];
  const set = (col: string, val: unknown) => { fields.push(`${col} = ?`); params.push(val); };
  if (body.name !== undefined) set('name', body.name);
  if (body.transportType !== undefined) set('transport_type', body.transportType);
  if (body.url !== undefined) set('url', body.url);
  if (body.command !== undefined) set('command', body.command);
  if (body.args !== undefined) set('args', JSON.stringify(body.args));
  if (body.env !== undefined) set('env', JSON.stringify(body.env));
  if (body.disabled !== undefined) set('disabled', body.disabled ? 1 : 0);
  if (body.autoApprove !== undefined) set('auto_approve', JSON.stringify(body.autoApprove));
  if (body.tools !== undefined) set('tools', JSON.stringify(body.tools));
  return { fields, params };
}

/** Load the target row and validate the merged config (SA4E-445 RES-02). */
async function loadUpdateTarget(
  c: Context,
  adapter: DatabaseAdapter,
  id: string | undefined,
  body: any,
  scope: { clause: string; params: unknown[] },
): Promise<{ existing: Record<string, unknown> } | Response> {
  const existing = await adapter.getAsync<Record<string, unknown>>(
    `SELECT * FROM mcp_servers WHERE server_id = ?${scope.clause}`, [id, ...scope.params],
  );
  if (!existing) {
    return c.json({ success: false, error: { code: 'ERR_006', message: 'MCP server not found' } }, 404);
  }
  // SA4E-445 RES-02: validate the MERGED config (current row + patch) before
  // the UPDATE so a patch cannot smuggle a non-allowlisted command.
  const violation = await configViolationResponseAsync(c, mergeServerConfig(body, existing));
  if (violation) return violation;
  return { existing };
}

/** Write the patched columns and record the update audit entry. */
async function writeServerUpdate(
  adapter: DatabaseAdapter,
  fields: string[],
  params: unknown[],
  id: string | undefined,
  auth: Sa4eUser,
  scope: { clause: string; params: unknown[] },
): Promise<void> {
  fields.push('updated_at = ?');
  params.push(new Date().toISOString());
  params.push(id, ...scope.params);
  await adapter.runAsync(
    `UPDATE mcp_servers SET ${fields.join(', ')} WHERE server_id = ?${scope.clause}`, params,
  );
  await recordAudit(auth.userId, auth.username, 'MCP_SERVER_UPDATE', 'mcp_server', id);
}

/** Handle PUT /api/sa4e-215/mcp/servers/:id. Returns a Hono Response. */
export async function updateServerHandler(c: Context, auth: Sa4eUser): Promise<Response> {
  try {
    const id = c.req.param('id');
    const body = await c.req.json();
    const adapter = getDbAdapter();
    const scope = projectScopeClause(await resolveScopedProjectId(c, adapter));
    const target = await loadUpdateTarget(c, adapter, id, body, scope);
    if (target instanceof Response) return target;
    const { fields, params } = buildServerUpdateFields(body);
    await writeServerUpdate(adapter, fields, params, id, auth, scope);
    const r = await adapter.getAsync<Record<string, unknown>>(
      `SELECT * FROM mcp_servers WHERE server_id = ?${scope.clause}`, [id, ...scope.params],
    );
    return c.json({ success: true, data: rowToServer(r!) });
  } catch (err: any) {
    logger.error({ err }, 'update mcp server error');
    return c.json({ success: false, error: { code: 'ERR_009', message: 'Failed to update MCP server' } }, 500);
  }
}

/** PUT /api/sa4e-215/mcp/servers/:id — auth gate + update handler. */
export async function updateServerRoute(c: Context): Promise<Response> {
  const gate = await requireMcpPermission(c, 'MCP_MANAGE');
  if (gate instanceof Response) return gate;
  const id = c.req.param('id') as string;
  const denial = rejectDisallowedServer(c, gate.roleData, id);
  if (denial) return denial;
  return updateServerHandler(c, gate.auth);
}
