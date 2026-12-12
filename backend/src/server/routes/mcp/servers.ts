/**
 * SA4E-215 — MCP Server declaration/config routes (aligned to real sa4e_db).
 *
 * CRUD on the NEW `mcp_servers` table. Distinct from mcp_tools (server tool
 * ingest/search). Scoped by project_registry.project_id (TEXT FK, no constraint
 * enforced via adapter but validated against project_registry).
 * Uses getDbAdapter() + recordAudit.
 * Mounted at /api/sa4e-215/mcp/servers (via sa4e-215/index.ts).
 *
 * BR-18 facade — the handlers live in ./mcp-servers-*.ts and the create/update
 * handlers + row mapper stay re-exported from ./servers/server-handlers.ts.
 */
import { Hono } from 'hono';
import { listServersHandler } from './mcp-servers-list.js';
import { getServerHandler } from './mcp-servers-get.js';
import { deleteServerHandler } from './mcp-servers-delete.js';
import { createServerRoute } from './mcp-servers-create.js';
import { updateServerRoute } from './mcp-servers-update.js';

export function createSa4e215McpServersRoutes(): Hono {
  const app = new Hono();

  // GET /api/sa4e-215/mcp/servers?projectId=&disabled=
  app.get('/', listServersHandler);

  // POST /api/sa4e-215/mcp/servers
  app.post('/', createServerRoute);

  // GET /api/sa4e-215/mcp/servers/:id
  app.get('/:id', getServerHandler);

  // PUT /api/sa4e-215/mcp/servers/:id
  app.put('/:id', updateServerRoute);

  // DELETE /api/sa4e-215/mcp/servers/:id
  app.delete('/:id', deleteServerHandler);

  return app;
}
