/**
 * POST /api/admin/mcp/servers — create an MCP server config.
 * Extracted from ./mcp-crud.ts (BR-18) — no behavior change.
 */

import * as crypto from 'crypto';
import { getDbAdapter, recordAudit } from '../../../admin/admin-db.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import { McpServerConfigRepository } from '../../../modules/orchestration/McpServerConfigRepository.js';
import { addMcpLog } from './mcp.js';
import type { AdminContext } from './context.js';
import {
  getClientManager,
  mcpConfigViolationAsync,
  requireMcpManage,
  resolveProjectId,
} from './mcp-crud-shared.js';

/** The POST body fields used to create an MCP server row. */
interface CreateAdminServerInput {
  projectId: string;
  name: any;
  transportType: any;
  url?: any;
  command?: any;
  args?: any;
  env?: any;
  disabled?: any;
  autoApprove?: any;
  tools?: any;
}

/** Reject a payload with a missing name / target or an invalid config (SA4E-445 RES-02). */
async function rejectInvalidCreate(c: any, body: any): Promise<Response | null> {
  const { name, url, command, args, env } = body;
  if (!name) return c.json({ error: 'name is required' }, 400);
  if (!url && !command) return c.json({ error: 'url or command is required' }, 400);
  // SA4E-445 RES-02: validate BEFORE the INSERT and before the immediate
  // connectServer call, so an invalid command is never spawned or stored.
  // NEW-08: the ASYNC layer also resolves the hostname of a URL server.
  const violation = await mcpConfigViolationAsync({ url, command, args, env });
  if (violation) return c.json({ error: violation }, 400);
  return null;
}

/** Reject a server name that already exists in the project (409). */
async function rejectDuplicateServer(
  c: any,
  adapter: DatabaseAdapter,
  name: any,
  projectId: string,
): Promise<Response | null> {
  const existing = await adapter.getAsync<any>('SELECT server_id FROM mcp_servers WHERE name = ? AND project_id = ?', [name, projectId]);
  if (existing) return c.json({ error: `Server "${name}" already exists` }, 409);
  return null;
}

/** Column values for the INSERT (null for absent optional fields). */
function serverInsertParams(input: CreateAdminServerInput, serverId: string, now: string): unknown[] {
  return [
    serverId, input.projectId, input.name, input.transportType, input.url || null, input.command || null,
    input.args ? JSON.stringify(input.args) : null,
    input.env ? JSON.stringify(input.env) : null,
    input.disabled ? 1 : 0,
    input.autoApprove ? JSON.stringify(input.autoApprove) : null,
    input.tools ? JSON.stringify(input.tools) : null,
    now, now,
  ];
}

/** Insert the new MCP server row (admin CRUD). */
async function insertAdminMcpServer(
  adapter: DatabaseAdapter,
  input: CreateAdminServerInput,
  serverId: string,
  now: string,
): Promise<void> {
  await adapter.runAsync(
    `INSERT INTO mcp_servers (server_id, project_id, name, transport_type, url, command, args, env, disabled, auto_approve, tools, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    serverInsertParams(input, serverId, now),
  );
}

/** Real-time connect after create; returns the resulting status and tool count. */
async function tryConnectAfterCreate(
  ctx: AdminContext, clientManager: any, name: any, projectId: string,
): Promise<{ status: string; toolCount: number }> {
  let status = 'disconnected';
  let toolCount = 0;
  try {
    const cfg = await McpServerConfigRepository.getServerByName(name, projectId);
    if (cfg) {
      await clientManager.connectServer(cfg.name, cfg);
      status = 'connected';
      toolCount = clientManager.getServerToolCount(cfg.name);
      addMcpLog(ctx, name, 'INFO', `Real-time connect after create: ${status}`);
    }
  } catch (err: any) {
    addMcpLog(ctx, name, 'ERROR', `Connect failed after create: ${err.message}`);
    status = 'disconnected';
  }
  return { status, toolCount };
}

/** Connect the freshly created server (real-time) and report its status. */
async function connectAfterCreate(
  ctx: AdminContext,
  name: any,
  projectId: string,
  disabled: any,
): Promise<{ status: string; toolCount: number }> {
  const clientManager = getClientManager(ctx);
  if (clientManager && !disabled) {
    return tryConnectAfterCreate(ctx, clientManager, name, projectId);
  }
  return { status: disabled ? 'stopped' : 'disconnected', toolCount: 0 };
}

/** Persist, audit and (when enabled) connect a newly created MCP server. */
async function persistCreatedServer(
  ctx: AdminContext,
  adapter: DatabaseAdapter,
  input: CreateAdminServerInput,
  user: any,
): Promise<{ status: string; toolCount: number }> {
  const serverId = 'mcp-' + crypto.randomUUID().slice(0, 8);
  const now = new Date().toISOString();
  await insertAdminMcpServer(adapter, input, serverId, now);
  addMcpLog(ctx, input.name, 'INFO', `Server added by ${user.username}`);
  await recordAudit(user.userId, user.username, 'ADD_SERVER', 'mcp', input.name);
  return connectAfterCreate(ctx, input.name, input.projectId, input.disabled);
}

/** POST /api/admin/mcp/servers — create an MCP server config. */
export async function handleCreateMcpServer(ctx: AdminContext, c: any): Promise<Response> {
  const gate = await requireMcpManage(ctx, c);
  if (gate instanceof Response) return gate;
  if ((gate.roleData as { allowAdd?: boolean })?.allowAdd === false) {
    return c.json({ error: 'Forbidden: not allowed to add servers' }, 403);
  }
  const body = await c.req.json();
  const { name, url, type, command, args, env, disabled, autoApprove, tools } = body;
  const rejected = await rejectInvalidCreate(c, body);
  if (rejected) return rejected;
  const adapter = getDbAdapter();
  const projectId = await resolveProjectId(adapter);
  const duplicate = await rejectDuplicateServer(c, adapter, name, projectId);
  if (duplicate) return duplicate;
  const input = { projectId, name, transportType: type || 'stdio', url, command, args, env, disabled, autoApprove, tools };
  const { status, toolCount } = await persistCreatedServer(ctx, adapter, input, gate.user);
  return c.json({ success: true, name, status, tools: toolCount }, 201);
}
