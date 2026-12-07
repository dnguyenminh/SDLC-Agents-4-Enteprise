/**
 * McpClientManager-connect — opens the transport + client of a child server.
 * Extracted from ./McpClientManager.ts (SA4E-445 line-count gate: every method
 * must stay <= 20 lines).
 *
 * The validation is deliberately INSIDE this module: it is the last point
 * before the process is spawned, so a config that bypassed the route-level
 * validation can still never reach the OS.
 *
 * SA4E-445 NEW-11: the hostname is resolved ONCE, right before the connect,
 * and the validated address is PINNED into the transport (see
 * McpUrlPolicy-pin.ts). The socket therefore connects to the address the
 * policy validated, so a DNS rebinding answer can no longer be used between
 * the validation and the connect (the DNS TOCTOU of NEW-08 is closed).
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { ServerConfig } from './McpConfigService.js';
import { assertConnectableMcpServerConfig, formatMcpConfigViolations } from './McpServerConfigValidator.js';
import { resolvePinnedMcpTarget } from './McpUrlPolicy-pin.js';
import type { McpPinnedTarget } from './McpUrlPolicy-pin.js';
import { createMcpTransport } from './McpClientManager-transport.js';

/** The timeout of the initial client handshake. */
const CONNECT_TIMEOUT_MS = 10_000;

/**
 * Resolve the destination of a config and refuse a blocked answer.
 * @throws Error describing the violated URL rule (same format as the
 *   synchronous validator, so the callers see one error contract)
 */
async function resolveValidatedTarget(name: string, config: ServerConfig): Promise<McpPinnedTarget | null> {
  const pin = await resolvePinnedMcpTarget(config.url);
  if (pin.ok) return pin.target;
  const summary = formatMcpConfigViolations(pin.violations);
  throw new Error(`Refusing to connect MCP server '${name}': invalid configuration (${summary})`);
}

/**
 * Validate the config and open the MCP client of a child server.
 * @param name the server name
 * @param config the server config that would be spawned
 * @returns the connected client
 * @throws Error when the config is invalid or the handshake times out
 */
export async function openMcpClientConnection(name: string, config: ServerConfig): Promise<Client> {
  // SA4E-445 RES-02: defence in depth — never spawn an invalid config, even
  // when a caller bypassed the route-level validation.
  assertConnectableMcpServerConfig(name, config);
  // SA4E-445 NEW-11: resolve + validate + PIN the address (one resolution).
  const target = await resolveValidatedTarget(name, config);
  const transport = createMcpTransport(name, config, target) as any;
  const client = new Client({ name: 'code-intel-orchestrator', version: '1.0.0' }, { capabilities: {} });
  await Promise.race([
    client.connect(transport),
    new Promise((_, rej) => setTimeout(() => rej(new Error('Connection timeout')), CONNECT_TIMEOUT_MS)),
  ]);
  return client;
}
