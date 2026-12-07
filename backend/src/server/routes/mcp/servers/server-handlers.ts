/**
 * Create/update handlers for sa4e-215 MCP server routes.
 * Extracted from server/routes/mcp/servers.ts (BR-18) — no behavior change.
 *
 * The implementations live in ../mcp-servers-create.ts, ../mcp-servers-update.ts
 * and ../mcp-servers-row.ts; this module keeps the public export path stable.
 */

export type { Sa4eUser } from '../mcp-servers-types.js';
export { createServerHandler } from '../mcp-servers-create.js';
export { updateServerHandler } from '../mcp-servers-update.js';
export { rowToServer } from '../mcp-servers-row.js';
