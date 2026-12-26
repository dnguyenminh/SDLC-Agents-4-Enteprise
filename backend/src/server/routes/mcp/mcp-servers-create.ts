/**
 * Create handler for the SA4E-215 MCP server routes.
 * Extracted from server/routes/mcp/servers.ts (BR-18) — no behavior change.
 */

import type { Context } from 'hono';
import * as crypto from 'crypto';
import pino from 'pino';
import { getDbAdapter, recordAudit } from '../../../admin/admin-db.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { configViolationResponseAsync } from './mcp-servers-config.js';
import { requireMcpPermission } from './mcp-servers-auth.js';
import { rowToServer } from './mcp-servers-row.js';
import { rejectScopedCreate } from './mcp-server-scope.js';
import type { CreateServerInput, Sa4eUser } from './mcp-servers-types.js';

const logger = pino({ name: 'sa4e-215-mcp-servers' });

/** Pick the create fields out of the POST body. */
function readCreateInput(body: any): CreateServerInput {
  const {
    projectId, name, transportType, url, command, args, env, disabled, autoApprove, tools,
  } = body;
  return { projectId, name, transportType, url, command, args, env, disabled, autoApprove, tools };
}

/** Reject a payload with missing required fields or an invalid config (SA4E-445 RES-02). */
async function rejectInvalidCreate(c: Context, input: CreateServerInput): Promise<Response | null> {
  if (!input.name || !input.transportType) {
    return c.json(
      { success: false, error: { code: 'ERR_001', message: 'name and transportType are required' } },
      400,
    );
  }
  // SA4E-445 RES-02: the shared validator runs BEFORE the row is written, so
  // a non-allowlisted command / unsafe env / unsafe url is never persisted.
  // NEW-08: the ASYNC layer also resolves the hostname of a URL server.
  return configViolationResponseAsync(c, { url: input.url, command: input.command, args: input.args, env: input.env });
}

/** Reject a server name that already exists (MCP servers are global). */
async function checkCreatePreconditions(
  c: Context,
  adapter: DatabaseAdapter,
  input: CreateServerInput,
): Promise<Response | null> {
  const existing = await adapter.getAsync<{ server_id: string }>(
    'SELECT server_id FROM mcp_servers WHERE name = ?', [input.name],
  );
  if (existing) {
    return c.json({ success: false, error: { code: 'ERR_001', message: 'Server name already exists' } }, 400);
  }
  return null;
}

/** Column values for the INSERT (null for absent optional fields). */
function serverInsertParams(input: CreateServerInput, serverId: string, now: string): unknown[] {
  return [
    serverId,
    input.name,
    input.transportType,
    input.url || null,
    input.command || null,
    input.args ? JSON.stringify(input.args) : null,
    input.env ? JSON.stringify(input.env) : null,
    input.disabled ? 1 : 0,
    input.autoApprove ? JSON.stringify(input.autoApprove) : null,
    input.tools ? JSON.stringify(input.tools) : null,
    now,
    now,
  ];
}

/** Insert the new MCP server row and return the generated server id. */
async function insertServerRow(adapter: DatabaseAdapter, input: CreateServerInput): Promise<string> {
  const serverId = 'mcp-' + crypto.randomUUID().slice(0, 8);
  const now = new Date().toISOString();
  await adapter.runAsync(
    `INSERT INTO mcp_servers
      (server_id, name, transport_type, url, command, args, env, disabled, auto_approve, tools, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    serverInsertParams(input, serverId, now),
  );
  return serverId;
}

/** Record the MCP_SERVER_CREATE audit entry. */
async function auditServerCreate(auth: Sa4eUser, serverId: string, input: CreateServerInput): Promise<void> {
  await recordAudit(
    auth.userId,
    auth.username,
    'MCP_SERVER_CREATE',
    'mcp_server',
    serverId,
    JSON.stringify({ name: input.name, transportType: input.transportType }),
  );
}

/** Handle POST /api/sa4e-215/mcp/servers. Returns a Hono Response. */
export async function createServerHandler(c: Context, auth: Sa4eUser): Promise<Response> {
  try {
    const body = await c.req.json();
    const input = readCreateInput(body);
    const rejected = await rejectInvalidCreate(c, input);
    if (rejected) return rejected;
    const adapter = getDbAdapter();
    const guard = await checkCreatePreconditions(c, adapter, input);
    if (guard) return guard;
    const serverId = await insertServerRow(adapter, input);
    await auditServerCreate(auth, serverId, input);
    const r = await adapter.getAsync<Record<string, unknown>>(
      'SELECT * FROM mcp_servers WHERE server_id = ?', [serverId],
    );
    return c.json({ success: true, data: rowToServer(r!) });
  } catch (err: any) {
    logger.error({ err }, 'create mcp server error');
    return c.json({ success: false, error: { code: 'ERR_009', message: 'Failed to create MCP server' } }, 500);
  }
}

/** POST /api/sa4e-215/mcp/servers — auth gate + create handler. */
export async function createServerRoute(c: Context): Promise<Response> {
  // SA4E-445 RES-03: mutating an MCP server config requires MCP_MANAGE.
  const gate = await requireMcpPermission(c, 'MCP_MANAGE');
  if (gate instanceof Response) return gate;
  // NEW-02(b): a server-scoped role may not create a server — the new server
  // would be outside the role's own scope.
  const scoped = rejectScopedCreate(c, gate.roleData);
  if (scoped) return scoped;
  return createServerHandler(c, gate.auth);
}
