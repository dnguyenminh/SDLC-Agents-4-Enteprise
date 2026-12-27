/**
 * mcp-admin-view — the admin read model of a persisted MCP server row.
 * SA4E-445 NEW-01 / NEW-09: credential masking preserved unchanged.
 * SA4E-483: enriches tool entries with persistent policy metadata.
 */

import { redactMcpArgs, redactMcpEnv, redactMcpUrl } from '../../../modules/orchestration/McpEnvRedaction.js';
import {
  DEFAULT_READ_DATA_TOOLS,
  type EffectiveToolPolicy,
} from '../../tool-policy/tool-policy-types.js';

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

/** Enrich one tool entry with persisted policy metadata or effective defaults. */
export function formatAdminToolEntry(
  name: string,
  description: string,
  toggles: ServerToolToggles,
  policyMap?: Map<string, EffectiveToolPolicy>,
): Record<string, unknown> {
  const policy = policyMap?.get(name);
  const visibility = policy ? policy.visibility : (toggles[name] === false ? 'hidden' : 'visible');
  const outputMasking = policy
    ? policy.outputMasking
    : (DEFAULT_READ_DATA_TOOLS.has(name) ? 'pii-secrets' : 'none');
  const requireApproval = policy ? policy.requireApproval : 'default';
  return {
    name,
    description,
    enabled: visibility !== 'hidden',
    visibility,
    outputMasking,
    requireApproval,
    updatedBy: policy?.updatedBy ?? null,
    updatedAt: policy?.updatedAt ?? null,
    isDefault: policy ? policy.isDefault : true,
  };
}

/** The proxied tools of a connected server. */
function resolveProxiedTools(
  clientManager: any,
  name: string,
  toggles: ServerToolToggles,
  policyMap?: Map<string, EffectiveToolPolicy>,
): any[] {
  const proxied = (clientManager?.getProxiedTools?.() || []).filter((t: any) => t.category === name);
  return proxied.map((t: any) => formatAdminToolEntry(t.name, t.description || '', toggles, policyMap));
}

/** The persisted tools of a server (config tools, then auto-approve). */
function resolveConfiguredTools(
  row: McpServerRow,
  toggles: ServerToolToggles,
  policyMap?: Map<string, EffectiveToolPolicy>,
): any[] {
  const configTools = safeParseJson(row.tools) || safeParseJson(row.auto_approve) || [];
  return (Array.isArray(configTools) ? configTools : []).map((t: string) =>
    formatAdminToolEntry(t, '', toggles, policyMap),
  );
}

/** The identity + transport fields of the admin read model. */
function buildServerFields(row: McpServerRow): Record<string, unknown> {
  const transportType = resolveTransportType(row);
  return {
    url: redactMcpUrl(row.url || ''),
    type: transportType,
    transportType,
    command: row.command || '',
    args: redactMcpArgs(safeParseJson(row.args) || []),
    env: redactMcpEnv(safeParseJson(row.env) || {}),
    disabled: !!row.disabled,
  };
}

/** Map a persisted row to the admin read model (env masked + policy fields attached). */
export function rowToAdminServer(
  row: McpServerRow,
  toggles: ServerToolToggles,
  clientManager: any,
  policyMap?: Map<string, EffectiveToolPolicy>,
): any {
  const name = String(row.name ?? '');
  const isConnected = clientManager?.isServerConnected?.(name) ?? false;
  const actualToolCount = clientManager?.getServerToolCount?.(name) ?? 0;
  const tools = isConnected && actualToolCount > 0
    ? resolveProxiedTools(clientManager, name, toggles, policyMap)
    : resolveConfiguredTools(row, toggles, policyMap);
  return {
    ...buildServerFields(row),
    id: name,
    name,
    status: resolveStatus(row, isConnected),
    tools,
  };
}
