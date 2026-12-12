/**
 * TransportFactory — Creates MCP transports from ServerConfig.
 * SA4E-37
 */

import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { ServerConfig } from '../McpConfigService.js';
import { buildChildEnv } from './child-env.js';

export function createTransport(name: string, config: ServerConfig): unknown {
  if (config.type === 'sse' || config.transportType === 'sse') {
    return new SSEClientTransport(new URL(config.url!));
  }
  if (config.type === 'httpStream' || config.transportType === 'httpStream') {
    return new StreamableHTTPClientTransport(new URL(config.url!));
  }
  if (config.command) {
    // SA4E-445 SEC-03 (MED-02): forward only the safe parent keys plus the
    // per-server overrides — never the complete parent environment.
    const env = buildChildEnv(config.env ?? {});
    return new StdioClientTransport({ command: config.command, args: config.args ?? [], env });
  }
  throw new Error(`Unknown transport for server ${name}`);
}
