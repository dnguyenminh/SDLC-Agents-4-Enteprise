/**
 * mcp-admin-view — the admin read model of a persisted MCP server row.
 * Extracted from ./mcp.ts (SA4E-445 line-count gate) — behaviour unchanged.
 *
 * SA4E-445 NEW-01: the persisted `env` column holds the child server's
 * credentials, so the READ model masks every value (`{ "TOKEN": "***" }`)
 * while preserving every key. The REAL values stay in the DB column and are
 * still forwarded to the child process (the restart / spawn path).
 *
 * SA4E-445 NEW-09: the OTHER credential carriers are masked too — the URL
 * userinfo password and the credential-bearing command-line arguments. The
 * `mcp_servers` table has NO `headers` column, so there is no header carrier
 * on this read path (the file-based config path masks it instead).
 */

import { redactMcpArgs, redactMcpEnv, redactMcpUrl } from '../../../modules/orchestration/McpEnvRedaction.js';

/** A persisted `mcp_servers` row (only the columns the read model needs). */
export interface McpServerRow {
  server_id?: string;
  name?: string;
  url?: string | null;
  command?: string | null;
  args?: string | null;
  env?: string | null;
  tools?: string | null;
  auto_approve?: string | null;
  transport_type?: string | null;
  disabled?: number | null;
}

/** The per-server tool toggles (tool name -> enabled). */
export type ServerToolToggles = Record<string, boolean>;

/** Parse a JSON column defensively (malformed JSON degrades to null). */
export function safeParseJson(value: string | null | undefined): any {
  try { return value ? JSON.parse(value) : null; } catch { return null; }
}

/** The transport type of a row (the legacy 'streamable-http' is normalized). */
export function resolveTransportType(row: McpServerRow): string {
  if (row.transport_type === 'streamable-http') return 'httpStream';
  return row.transport_type || 'stdio';
}

/** The connection status shown in the admin read model. */
export function resolveStatus(row: McpServerRow, isConnected: boolean): string {
  if (row.disabled) return 'stopped';
  return isConnected ? 'running' : 'disconnected';
}

/** The proxied tools of a connected server. */
function resolveProxiedTools(clientManager: any, name: string, toggles: ServerToolToggles): any[] {
  const proxied = (clientManager?.getProxiedTools?.() || []).filter((t: any) => t.category === name);
  return proxied.map((t: any) => ({
    name: t.name, description: t.description || '', enabled: toggles[t.name] !== false,
  }));
}

/** The persisted tools of a server (config tools, then auto-approve). */
function resolveConfiguredTools(row: McpServerRow, toggles: ServerToolToggles): any[] {
  const configTools = safeParseJson(row.tools) || safeParseJson(row.auto_approve) || [];
  return (Array.isArray(configTools) ? configTools : []).map((t: string) => ({
    name: t, description: '', enabled: toggles[t] !== false,
  }));
}

/** The identity + transport fields of the admin read model. */
function buildServerFields(row: McpServerRow): Record<string, unknown> {
  const transportType = resolveTransportType(row);
  return {
    // NEW-09: the READ model masks every credential carrier (env values, the
    // URL userinfo password and the credential-bearing args).
    url: redactMcpUrl(row.url || ''),
    type: transportType,
    transportType,
    command: row.command || '',
    args: redactMcpArgs(safeParseJson(row.args) || []),
    // SA4E-445 NEW-01: the READ model masks the child server's credentials.
    env: redactMcpEnv(safeParseJson(row.env) || {}),
    disabled: !!row.disabled,
  };
}

/** Map a persisted row to the admin read model (the env values are MASKED). */
export function rowToAdminServer(row: McpServerRow, toggles: ServerToolToggles, clientManager: any): any {
  const name = String(row.name ?? '');
  const isConnected = clientManager?.isServerConnected?.(name) ?? false;
  const actualToolCount = clientManager?.getServerToolCount?.(name) ?? 0;
  const tools = isConnected && actualToolCount > 0
    ? resolveProxiedTools(clientManager, name, toggles)
    : resolveConfiguredTools(row, toggles);
  return {
    ...buildServerFields(row),
    id: name,
    name,
    status: resolveStatus(row, isConnected),
    tools,
  };
}
