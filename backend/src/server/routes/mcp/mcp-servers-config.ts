/**
 * MCP server config validation helpers shared by the SA4E-215 routes.
 * SA4E-445 RES-02 — one validator for every MCP server config path.
 */

import type { Context } from 'hono';
import type { ServerConfig } from '../../../modules/orchestration/McpConfigService.js';
import {
  decodeStoredMcpConfig,
  formatMcpConfigViolations,
  validateMcpServerConfig,
} from '../../../modules/orchestration/McpServerConfigValidator.js';
import { validateMcpServerConfigAsync } from '../../../modules/orchestration/McpServerConfigValidator-async.js';

/**
 * Validate an MCP server config with the shared validator (SA4E-445 RES-02).
 * @returns a 400 Response when the config is invalid, otherwise null
 */
export function configViolationResponse(c: Context, config: ServerConfig): Response | null {
  const violations = validateMcpServerConfig(config);
  if (violations.length === 0) return null;
  const message = `Invalid MCP server configuration: ${formatMcpConfigViolations(violations)}`;
  return c.json({ success: false, error: { code: 'ERR_001', message } }, 400);
}

/**
 * Validate an MCP server config with the ASYNC layer (SA4E-445 NEW-08): the
 * synchronous rules plus the DNS-resolution check.
 * @returns a 400 Response when the config is invalid, otherwise null
 */
export async function configViolationResponseAsync(c: Context, config: ServerConfig): Promise<Response | null> {
  const violations = await validateMcpServerConfigAsync(config);
  if (violations.length === 0) return null;
  const message = `Invalid MCP server configuration: ${formatMcpConfigViolations(violations)}`;
  return c.json({ success: false, error: { code: 'ERR_001', message } }, 400);
}

/** The merged config (current row + patch) that an UPDATE is validated against. */
export function mergeServerConfig(body: any, existing: Record<string, unknown>): ServerConfig {
  const current = decodeStoredMcpConfig(existing);
  return {
    url: body.url !== undefined ? body.url : current.url,
    command: body.command !== undefined ? body.command : current.command,
    args: body.args !== undefined ? body.args : current.args,
    env: body.env !== undefined ? body.env : current.env,
  };
}
