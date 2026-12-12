/**
 * McpConfigRoutes — REST API for MCP server config management.
 * Endpoints: GET/POST/PUT/DELETE /api/mcp-servers
 *
 * SA4E-445: the route handlers live in McpConfigRoutes-handlers.ts so this
 * module stays a thin wiring layer (<= 200 lines/file, <= 20 lines/function).
 */

import { Hono } from 'hono';
import type { McpConfigService } from './McpConfigService.js';
import type { McpClientManager } from './McpClientManager.js';
import type { Logger } from 'pino';
import {
  createServer,
  deleteServer,
  getServer,
  listServers,
  reconnectServer,
  updateServer,
  type McpConfigRouteDeps,
} from './McpConfigRoutes-handlers.js';

export function createMcpConfigRoutes(
  configService: McpConfigService,
  clientManager: McpClientManager,
  logger?: Logger
): Hono {
  const app = new Hono();
  const deps: McpConfigRouteDeps = { configService, clientManager, logger };

  app.get('/api/mcp-servers', (c) => listServers(c, deps));
  app.get('/api/mcp-servers/:name', (c) => getServer(c, deps));
  app.post('/api/mcp-servers', (c) => createServer(c, deps));
  app.put('/api/mcp-servers/:name', (c) => updateServer(c, deps));
  app.delete('/api/mcp-servers/:name', (c) => deleteServer(c, deps));
  app.post('/api/mcp-servers/:name/reconnect', (c) => reconnectServer(c, deps));

  return app;
}
