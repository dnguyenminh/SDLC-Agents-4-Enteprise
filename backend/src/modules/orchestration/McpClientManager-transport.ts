/**
 * McpClientManager-transport — the transport factory of the connect path.
 * SA4E-445 NEW-11 — the HTTP / SSE transports are built with the PINNED
 * fetch, so the socket connects to the address the URL policy validated
 * instead of to whatever the resolver answers a second time.
 *
 * The stdio transport is delegated to the existing health/TransportFactory
 * (UNCHANGED): a child process is spawned locally, so there is no DNS and no
 * address to pin.
 *
 * The dispatch mirrors health/TransportFactory exactly, so the transport that
 * is selected for a given config does not change — only the fetch of the two
 * HTTP transports does.
 */

import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import type { ServerConfig } from './McpConfigService.js';
import { createTransport } from './health/TransportFactory.js';
import { createPinnedMcpFetch } from './McpUrlPolicy-pin.js';
import type { McpFetch, McpPinnedTarget } from './McpUrlPolicy-pin.js';

/** Close the pinned agent when the transport is closed (no socket leak). */
function closePinnedAgent(transport: any, pinned: McpFetch): any {
  const original = transport.close?.bind(transport);
  transport.close = async () => {
    try { await original?.(); } finally { await (pinned as any).close?.(); }
  };
  return transport;
}

/** Build the HTTP / SSE transport of a config with the pinned fetch. */
function buildHttpTransport(config: ServerConfig, pinned: McpFetch): unknown {
  const url = new URL(config.url!);
  if (config.type === 'sse' || config.transportType === 'sse') {
    return closePinnedAgent(new SSEClientTransport(url, { fetch: pinned } as any), pinned);
  }
  return closePinnedAgent(new StreamableHTTPClientTransport(url, { fetch: pinned } as any), pinned);
}

/**
 * Build the transport of a child MCP server.
 * @param name the server name (used in the error message of the stdio path)
 * @param config the server config
 * @param target the validated destination (null when there is nothing to pin)
 * @returns the transport the MCP client connects through
 */
export function createMcpTransport(name: string, config: ServerConfig, target: McpPinnedTarget | null): unknown {
  const isHttp = config.type === 'sse' || config.transportType === 'sse'
    || config.type === 'httpStream' || config.transportType === 'httpStream';
  if (!isHttp || !config.url) return createTransport(name, config);
  if (!target) return createTransport(name, config);
  return buildHttpTransport(config, createPinnedMcpFetch(target.addresses));
}
