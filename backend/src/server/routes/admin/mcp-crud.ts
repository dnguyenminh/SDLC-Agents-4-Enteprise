/**
 * Admin CRUD routes for the MCP server configs.
 * The POST / DELETE / PUT handlers live in ./mcp-crud-create.ts,
 * ./mcp-crud-delete.ts and ./mcp-crud-update.ts (BR-18 SRP split, no behaviour
 * change); this module keeps the public export path stable.
 */
import { Hono } from 'hono';
import type { AdminContext } from './context.js';
import { handleCreateMcpServer } from './mcp-crud-create.js';
import { handleDeleteMcpServer } from './mcp-crud-delete.js';
import { handleUpdateMcpServer } from './mcp-crud-update.js';

export function createMcpCrudRoutes(ctx: AdminContext): Hono {
  const app = new Hono();

  app.post('/api/admin/mcp/servers', (c) => handleCreateMcpServer(ctx, c));
  app.delete('/api/admin/mcp/servers/:id', (c) => handleDeleteMcpServer(ctx, c));
  app.put('/api/admin/mcp/servers/:id', (c) => handleUpdateMcpServer(ctx, c));

  return app;
}
