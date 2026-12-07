/**
 * Row mapper for the SA4E-215 MCP server routes.
 * Extracted from server/routes/mcp/servers.ts (BR-18) — no behavior change.
 *
 * SA4E-445 NEW-01: the persisted `env` column holds the child server's
 * credentials, so the READ model masks every value (`{ "TOKEN": "***" }`) while
 * preserving every key. The REAL values stay in the `mcp_servers.env` column
 * and are still forwarded to the child process (buildChildEnv).
 *
 * SA4E-445 NEW-09: the OTHER credential carriers are masked too — the URL
 * userinfo password and the credential-bearing command-line arguments. The
 * `mcp_servers` table has NO `headers` column, so there is no header carrier
 * on this read path (the file-based config path masks it instead).
 */

import { redactMcpArgs, redactMcpEnv, redactMcpUrl } from '../../../modules/orchestration/McpEnvRedaction.js';

/** Parse the persisted env JSON column (malformed JSON degrades to {}). */
function parseEnvColumn(value: unknown): Record<string, string> {
  if (typeof value !== 'string' || !value) return {};
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, string>;
  } catch {
    return {};
  }
}

/** Map a DB row to the API shape (the credential carriers are MASKED). */
export function rowToServer(r: Record<string, unknown>) {
  return {
    serverId: r.server_id,
    projectId: r.project_id,
    name: r.name,
    transportType: r.transport_type,
    // NEW-09: the URL userinfo password and the credential-bearing args are
    // masked — the READ model never discloses a credential.
    url: redactMcpUrl(r.url as string | null | undefined),
    command: r.command,
    args: redactMcpArgs(r.args ? JSON.parse(r.args as string) : []),
    env: redactMcpEnv(parseEnvColumn(r.env)),
    disabled: !!(r.disabled as number),
    autoApprove: r.auto_approve ? JSON.parse(r.auto_approve as string) : [],
    tools: r.tools ? JSON.parse(r.tools as string) : [],
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
