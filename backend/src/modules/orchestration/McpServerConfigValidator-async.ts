/**
 * McpServerConfigValidator-async — the ASYNC validation layer (SA4E-445 NEW-08).
 *
 * `validateMcpServerConfig` is synchronous: it cannot resolve DNS, so a public
 * hostname that answers with a link-local / cloud-metadata address slips past
 * the URL policy (DNS rebinding). This module runs the synchronous rules first
 * and then the DNS-resolution layer of McpUrlPolicy-dns.
 *
 * It is used by every ALREADY-ASYNC write path (the file-based config service,
 * the SA4E-215 CRUD, the admin CRUD), by the startup loader and by
 * `McpClientManager.connectServer` (defence in depth right before the spawn).
 */

import type { ServerConfig } from './McpConfigService.js';
import type { McpConfigViolation } from './McpServerConfigValidator.js';
import { formatMcpConfigViolations, validateMcpServerConfig } from './McpServerConfigValidator.js';
import { validateMcpUrlResolved } from './McpUrlPolicy-dns.js';

/**
 * Validate an MCP server config with the sync rules AND the DNS layer.
 * @param config the server config as persisted / requested
 * @returns one violation per rejected rule (empty when the config is valid)
 */
export async function validateMcpServerConfigAsync(config: ServerConfig): Promise<McpConfigViolation[]> {
  const violations = validateMcpServerConfig(config);
  if (violations.length > 0) return violations;
  if (!config.url) return violations;
  const urlViolations = await validateMcpUrlResolved(config.url);
  return [...violations, ...urlViolations];
}

/**
 * Defence in depth: refuse to connect a server whose config is invalid.
 * @param name the server name (used in the error message)
 * @param config the config that would be spawned
 * @throws Error describing every violated rule
 */
export async function assertConnectableMcpServerConfigAsync(name: string, config: ServerConfig): Promise<void> {
  const violations = await validateMcpServerConfigAsync(config);
  if (violations.length === 0) return;
  const summary = formatMcpConfigViolations(violations);
  throw new Error(`Refusing to connect MCP server '${name}': invalid configuration (${summary})`);
}
