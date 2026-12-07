/**
 * McpClientManager-execution — tool execution / content-proxy concern extracted
 * from McpClientManager (SA4E-445 line-count gate, <= 200 lines/file and
 * <= 20 lines/function).
 *
 * Behaviour is unchanged: the same capability adaptation, the same proxy log
 * line and the same result shaping are applied — only the location moved.
 */

import type { Logger } from 'pino';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { ContentCapability } from './content-proxy/types.js';
import { adaptInvocation } from './content-proxy/invocation-adapter.js';
import { adaptResult } from './content-proxy/result-adapter.js';

/** Everything the execution path needs from the owning manager. */
export interface ToolExecutionDeps {
  /** Live MCP client of the target child server. */
  client: Client;
  /** Content-proxy capability of the tool, or undefined for a plain tool. */
  capability: ContentCapability | undefined;
  /** Logger of the owning manager (already bound to its component child). */
  logger: Logger;
  /** Target child server name. */
  serverName: string;
  /** Tool name to call on the child server. */
  toolName: string;
  /** Raw arguments coming from the caller. */
  args: unknown;
}

/** Execute one tool on a connected child server, applying content-proxy adaptation. */
export async function executeToolOnClient(deps: ToolExecutionDeps): Promise<any> {
  const { client, capability, logger, serverName, toolName, args } = deps;
  const invocation = capability ? adaptInvocation(capability, args) : undefined;
  if (invocation?.error) {
    return { content: [{ type: 'text', text: invocation.error }], isError: true };
  }
  logger.info({ toolName, serverName, wrapperMode: invocation?.wrapperMode ?? false }, 'Proxying tool execution to child server');
  const result = await client.callTool({
    name: toolName,
    arguments: (invocation ? invocation.args : args) as Record<string, unknown>,
  });
  const raw = { content: result.content, isError: result.isError };
  if (!invocation) return raw;
  return adaptResult(invocation, raw, {
    serverName,
    readResource: (uri) => readResourceFromClient(client, uri),
  });
}

/**
 * Fetch a resource from a child server. Works for remote (httpStream) servers
 * that expose their artifacts through resources/read; servers without resource
 * support simply yield null and the adapter falls back to a local read.
 */
async function readResourceFromClient(client: Client, uri: string): Promise<Buffer | null> {
  try {
    const response: any = await client.readResource({ uri });
    for (const item of response?.contents ?? []) {
      if (typeof item?.blob === 'string') return Buffer.from(item.blob, 'base64');
      if (typeof item?.text === 'string') return Buffer.from(item.text, 'utf8');
    }
  } catch {
    // No resources capability or unknown URI — the adapter reports the failure.
  }
  return null;
}
