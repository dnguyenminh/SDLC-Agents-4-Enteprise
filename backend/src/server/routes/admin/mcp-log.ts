/**
 * mcp-log — the in-memory admin log of the MCP server events.
 * Extracted from ./mcp.ts (SA4E-445 line-count gate). `addMcpLog` is
 * re-exported by ./mcp.ts, so the existing import path stays unchanged.
 */
import type { AdminContext } from './context.js';

/** Append a log entry (the buffer keeps the last 100 entries per server). */
export function addMcpLog(ctx: AdminContext, serverId: string, level: string, message: string) {
  if (!ctx.mcpServerLogs[serverId]) ctx.mcpServerLogs[serverId] = [];
  ctx.mcpServerLogs[serverId].push({ timestamp: new Date().toISOString(), level, message });
  if (ctx.mcpServerLogs[serverId].length > 100) ctx.mcpServerLogs[serverId].shift();
}
