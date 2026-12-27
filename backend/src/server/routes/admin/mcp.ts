/**
 * mcp.ts — the admin MCP server routes (thin wiring layer).
 *
 * The handler bodies live in ./mcp-admin-handlers.ts and the read model in
 * ./mcp-admin-view.ts (SA4E-445 line-count gate) — behaviour unchanged: the
 * same paths, the same status codes and the same audit entries.
 *
 * SA4E-445 NEW-01: the LIST read model masks the persisted `env` values.
 */

import { Hono } from 'hono';
import type { AdminContext } from './context.js';
import {
  listAdminMcpServersHandler,
  restartAdminMcpServerHandler,
  toggleAdminMcpToolHandler,
  adminMcpServerLogsHandler,
} from './mcp-admin-handlers.js';
import { updateAdminMcpToolPolicyHandler } from './mcp-policy-handlers.js';

/** The in-memory MCP server log helper (re-exported for the existing imports). */
export { addMcpLog } from './mcp-log.js';

export function createMcpRoutes(ctx: AdminContext): Hono {
  const app = new Hono();

  app.get('/api/admin/mcp/servers', (c) => listAdminMcpServersHandler(ctx, c));
  app.post('/api/admin/mcp/servers/:id/restart', (c) => restartAdminMcpServerHandler(ctx, c));
  app.post('/api/admin/mcp/servers/:id/tools/:toolName/toggle', (c) => toggleAdminMcpToolHandler(ctx, c));
  app.put('/api/admin/mcp/servers/:id/tools/:toolName/policy', (c) => updateAdminMcpToolPolicyHandler(ctx, c));
  app.get('/api/admin/mcp/servers/:id/logs', (c) => adminMcpServerLogsHandler(ctx, c));

  return app;
}
