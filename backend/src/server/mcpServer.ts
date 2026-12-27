/**
 * MCP Server setup — registers tools and handles MCP protocol requests.
 * OCP fix: notification routing uses a declarative pattern map instead of name.includes() chain.
 * Adding a new notification type only requires adding a pattern entry — no if/else changes.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { ModuleRegistry } from '../modules/ModuleRegistry.js';
import type { Logger } from 'pino';
import pino from 'pino';
import { resolveCoreToolNames } from '../config/CoreTools.js';
import { trackToolUsage } from './toolUsageTracker.js';
import { stripReservedKeys, type Args } from './routes/tools-scope.js';

const connectedTransports = new Set<any>();
const log = pino({ name: 'mcp-server' });

/**
 * OCP: Declarative map of tool name patterns to notification method.
 * To add a new notification type: add one entry here. getMcpServer() is not modified.
 * Patterns are matched in order — first match wins.
 */
const NOTIFICATION_PATTERNS: Array<{ test: (name: string) => boolean; method: string }> = [
  { test: (n) => n.includes('ingest') || n.includes('create'),  method: 'kb_entry_added' },
  { test: (n) => n.includes('update') || n.includes('modify'),  method: 'kb_entry_updated' },
  { test: (n) => n.includes('delete') || n.includes('remove'),  method: 'kb_entry_deleted' },
  { test: (n) => n.includes('tag'),                             method: 'tag_created' },
];

/** Resolve notification method for a tool name, or undefined if no pattern matches. */
function resolveNotification(toolName: string): string | undefined {
  return NOTIFICATION_PATTERNS.find(p => p.test(toolName))?.method;
}

export function getMcpServer(registry: ModuleRegistry, logger: Logger, projectContext?: { projectId: string; userId?: string }): Server {
  const server = new Server(
    { name: 'kiro-backend-mcp', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  const tools = registry.getAllToolDefinitions();
  const handlers = registry.getToolHandlers();

  // Resolve CORE allowlist once (SA4E-18); warn on unmatched core names (BR-04).
  const coreNames = resolveCoreToolNames(logger);
  const registered = new Set(tools.map(t => t.name));
  for (const name of coreNames) {
    if (!registered.has(name)) {
      logger.warn({ name }, 'CORE_TOOLS name has no registered tool — skipped (BR-04)');
    }
  }

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const filtered = tools.filter(t => coreNames.has(t.name)); // BR-01
    return {
      tools: filtered.map(tool => ({
        name: tool.name,
        description: tool.description || '',
        inputSchema: tool.inputSchema || { type: 'object', properties: {} },
      })),
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const handler = handlers.get(name);

    if (!handler) {
      return { content: [{ type: 'text', text: `Error: Unknown tool ${name}` }], isError: true };
    }

    try {
      // SA4E-461 FIX-461-02 point 4 (v2.2, closes SEC-461-08 on /mcp transport):
      // strip caller-supplied reserved scope keys at EVERY nesting level BEFORE
      // any stamp — same deep strip as the REST edge (tools.ts). Order is invariant:
      //   projectContext present => trusted keys below OVERWRITE (safe as before);
      //   projectContext absent  => args stay stripped (no scope) => fail-closed.
      stripReservedKeys((args || {}) as Args, logger, name);
      // Inject project context from HTTP request headers (multi-tenant support).
      // Stamp the trusted scope under BOTH conventions so every consumer sees it:
      //  - `__projectId` / `__userId`: canonical keys read by code-intel tools and
      //    QueryLayer scope filters (fail-closed when absent → empty results).
      //  - `_projectContext`: object form read by the memory tool decorators
      //    (trusted carrier — only ever set here from the authenticated context).
      // Mirrors stampProjectScope() on the REST /tools route (single source of truth).
      const enrichedArgs = projectContext
        ? {
            ...(args || {}),
            _projectContext: projectContext,
            __projectId: projectContext.projectId,
            ...(projectContext.userId ? { __userId: projectContext.userId } : {}),
          }
        : (args || {});
      const result = await handler(enrichedArgs);

      if (!result.isError) {
        trackToolUsage(registry, logger, name); // BR-07/BR-12: count only success
        const notifMethod = resolveNotification(name);
        if (notifMethod) broadcastNotification(notifMethod, { tool: name });
      }

      return result as any;
    } catch (err: any) {
      logger.error({ err, tool: name }, 'Error executing MCP tool');
      return { content: [{ type: 'text', text: `Error: ${err.message}` }], isError: true };
    }
  });

  return server;
}

export function broadcastNotification(method: string, params?: any) {
  for (const transport of connectedTransports) {
    try {
      transport.send({ jsonrpc: '2.0', method: `notifications/${method}`, params });
    } catch (err) {
      log.warn({ err }, 'Failed to send broadcast notification to transport');
    }
  }
}

export function registerTransport(transport: any) {
  connectedTransports.add(transport);
  transport.onclose = () => { connectedTransports.delete(transport); };
}
