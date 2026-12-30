/**
 * PUT /api/admin/mcp/servers/:id — update an MCP server config.
 * Extracted from ./mcp-crud.ts (BR-18) — no behavior change.
 */

import { getDbAdapter, recordAudit } from '../../../admin/admin-db.js';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { ServerConfig } from '../../../modules/orchestration/McpConfigService.js';
import { McpServerConfigRepository } from '../../../modules/orchestration/McpServerConfigRepository.js';
import { decodeStoredMcpConfig } from '../../../modules/orchestration/McpServerConfigValidator.js';
import { preserveRedactedMcpSecrets } from '../../../modules/orchestration/McpSecretPreserve.js';
import { addMcpLog } from './mcp.js';
import type { AdminContext } from './context.js';
import {
  getClientManager,
  mcpConfigViolationAsync,
  rejectDisallowedServer,
  requireMcpManage,
} from './mcp-crud-shared.js';

/** The merged config (current row + patch) validated before the UPDATE. */
function mergeStoredConfig(body: any, existing: any): ServerConfig {
  const current = decodeStoredMcpConfig(existing);
  return {
    url: body.url !== undefined ? (body.url || undefined) : current.url,
    command: body.command !== undefined ? (body.command || undefined) : current.command,
    args: body.args !== undefined ? body.args : current.args,
    env: body.env !== undefined ? body.env : current.env,
  };
}

/** Column updates for the patched config (only the provided fields). */
function buildUpdateFields(body: any): { fields: string[]; params: any[] } {
  const fields: string[] = [];
  const params: any[] = [];
  const set = (col: string, val: any) => { fields.push(`${col} = ?`); params.push(val); };
  if (body.url !== undefined) set('url', body.url);
  if (body.type !== undefined) set('transport_type', body.type);
  if (body.command !== undefined) set('command', body.command);
  if (body.args !== undefined) set('args', JSON.stringify(body.args));
  if (body.env !== undefined) set('env', JSON.stringify(body.env));
  if (body.disabled !== undefined) set('disabled', body.disabled ? 1 : 0);
  if (body.autoApprove !== undefined) set('auto_approve', JSON.stringify(body.autoApprove));
  return { fields, params };
}

/** True when the patch changes the transport / command / url / args / env. */
function isConfigChanged(body: any): boolean {
  return body.type !== undefined || body.command !== undefined || body.url !== undefined || body.args !== undefined || body.env !== undefined;
}

/** Load the target row, restore masked secrets, and validate the merged config (SA4E-445 RES-02). */
async function loadUpdateTarget(
  c: any,
  adapter: DatabaseAdapter,
  serverId: string,
  body: any,
): Promise<{ existing: any; body: any } | Response> {
  const existing = await adapter.getAsync<any>('SELECT * FROM mcp_servers WHERE name = ? OR server_id = ?', [serverId, serverId]);
  if (!existing) return c.json({ error: `Server "${serverId}" not found` }, 404);
  const restoredBody = preserveRedactedMcpSecrets(body, decodeStoredMcpConfig(existing));
  // SA4E-445 RES-02: validate the MERGED config (current row + patch) BEFORE
  // the UPDATE and before the immediate reconnect. NEW-08: the ASYNC layer
  // also resolves the hostname of a URL server.
  const violation = await mcpConfigViolationAsync(mergeStoredConfig(restoredBody, existing));
  if (violation) return c.json({ error: violation }, 400);
  return { existing, body: restoredBody };
}

/** Write the patched columns to the mcp_servers row. */
async function writeUpdate(
  adapter: DatabaseAdapter,
  fields: string[],
  params: any[],
  serverId: string,
): Promise<void> {
  if (!fields.length) return;
  fields.push('updated_at = ?');
  params.push(new Date().toISOString());
  params.push(serverId);
  await adapter.runAsync(`UPDATE mcp_servers SET ${fields.join(', ')} WHERE server_id = ?`, params);
}

/** Disconnect the server because the transport config changed. */
async function reconnectAfterConfigChange(
  ctx: AdminContext,
  clientManager: any,
  serverName: any,
  cfg: any,
): Promise<void> {
  try { await clientManager.disconnectServer(serverName); addMcpLog(ctx, serverName, 'INFO', 'Disconnected for config change'); } catch { /* ignore */ }
  if (cfg && !cfg.disabled) {
    try {
      await clientManager.connectServer(serverName, cfg);
      addMcpLog(ctx, serverName, 'INFO', 'Real-time reconnect after config change');
    } catch (err: any) {
      addMcpLog(ctx, serverName, 'ERROR', `Reconnect failed: ${err.message}`);
    }
  }
}

/** Apply the enabled / disabled transition to the live server. */
async function applyDisabledTransition(
  ctx: AdminContext,
  clientManager: any,
  serverName: any,
  cfg: any,
  disabled: any,
): Promise<void> {
  if (disabled) {
    try { await clientManager.disconnectServer(serverName); addMcpLog(ctx, serverName, 'INFO', 'Disconnected due to disable'); } catch { /* ignore */ }
  } else if (cfg) {
    try {
      await clientManager.connectServer(serverName, cfg);
      addMcpLog(ctx, serverName, 'INFO', 'Real-time connect after enable');
    } catch (err: any) {
      addMcpLog(ctx, serverName, 'ERROR', `Connect after enable failed: ${err.message}`);
    }
  }
}

/** Reconnect / disconnect the live server after the row was updated. */
async function applyLiveServerUpdate(
  ctx: AdminContext,
  serverName: any,
  configChanged: boolean,
  disabled: any,
): Promise<void> {
  const clientManager = getClientManager(ctx);
  if (!clientManager) return;
  const cfg = await McpServerConfigRepository.getServerByName(serverName);
  if (configChanged) {
    await reconnectAfterConfigChange(ctx, clientManager, serverName, cfg);
  } else if (disabled !== undefined) {
    await applyDisabledTransition(ctx, clientManager, serverName, cfg, disabled);
  }
}

/** Write the patch, audit it and re-align the live server connection. */
async function applyMcpServerUpdate(
  ctx: AdminContext, c: any, adapter: DatabaseAdapter, existing: any,
  body: any, user: any,
): Promise<Response> {
  const serverName = existing.name;
  const { fields, params } = buildUpdateFields(body);
  await writeUpdate(adapter, fields, params, existing.server_id);
  addMcpLog(ctx, serverName, 'INFO', `Config updated by ${user.username}`);
  await recordAudit(user.userId, user.username, 'UPDATE_SERVER', 'mcp', serverName);
  await applyLiveServerUpdate(ctx, serverName, isConfigChanged(body), body.disabled);
  return c.json({ success: true, name: serverName });
}

/** PUT /api/admin/mcp/servers/:id — update an MCP server config. */
export async function handleUpdateMcpServer(ctx: AdminContext, c: any): Promise<Response> {
  const gate = await requireMcpManage(ctx, c);
  if (gate instanceof Response) return gate;
  if ((gate.roleData as { allowEdit?: boolean })?.allowEdit === false) {
    return c.json({ error: 'Forbidden: not allowed to edit server config' }, 403);
  }
  const serverId = c.req.param('id');
  const disallowed = rejectDisallowedServer(c, gate.roleData, serverId);
  if (disallowed) return disallowed;
  const body = await c.req.json();
  const adapter = getDbAdapter();
  const target = await loadUpdateTarget(c, adapter, serverId, body);
  if (target instanceof Response) return target;
  return applyMcpServerUpdate(ctx, c, adapter, target.existing, target.body, gate.user);
}
