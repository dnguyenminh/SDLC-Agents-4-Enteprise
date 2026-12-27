/**
 * Idempotent boot-time DB migration that seeds the two Python stdio MCP servers
 * baked into the production Docker image (`markitdown-mcp`,
 * `markdown-exporter-mcp-local`) into `mcp_servers`.
 *
 * Design guarantees:
 *   - Runs inside `ensureSa4e215Tables()` BEFORE OrchestrationModule loads servers,
 *     so a fresh Docker container automatically boots and connects both servers.
 *   - Works on both SQLite and PostgreSQL (`?` placeholder via DatabaseAdapter).
 *   - Non-destructive: NEVER overwrites an existing row (preserves custom local
 *     configs such as `uvx` or admin-disabled state).
 *   - Environment-aware: only seeds a server when its bare executable is present
 *     on `PATH`, avoiding broken rows on local dev machines without the venvs.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import pino from 'pino';
import type { getDbAdapter } from '../../admin/db/core.js';

const logger = pino({ name: 'seed-bundled-mcp-servers' });

export interface BundledMcpServerSpec {
  serverId: string;
  name: string;
  command: string;
  args: string[];
  env: Record<string, string>;
}

export const BUNDLED_MCP_SERVERS: readonly BundledMcpServerSpec[] = [
  {
    serverId: 'mcp-bundled-markitdown',
    name: 'markitdown',
    command: 'markitdown-mcp',
    args: [],
    env: {},
  },
  {
    serverId: 'mcp-bundled-markdown-exporter-local',
    name: 'markdown-exporter-local',
    command: 'markdown-exporter-mcp-local',
    args: [],
    env: {},
  },
] as const;

export function isCommandOnPath(command: string, pathEnv: string = process.env.PATH ?? ''): boolean {
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  const exts = process.platform === 'win32'
    ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean)
    : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, `${command}${ext}`);
      try {
        if (fs.statSync(candidate).isFile()) return true;
      } catch {
        // continue
      }
    }
  }
  return false;
}

export interface SeedResult {
  inserted: string[];
  skippedExisting: string[];
  skippedMissingBinary: string[];
}

export async function seedBundledMcpServers(
  adapter: ReturnType<typeof getDbAdapter>,
  opts?: {
    isAvailable?: (command: string) => boolean;
    servers?: readonly BundledMcpServerSpec[];
    nowIso?: string;
  },
): Promise<SeedResult> {
  const isAvailable = opts?.isAvailable ?? isCommandOnPath;
  const servers = opts?.servers ?? BUNDLED_MCP_SERVERS;
  const now = opts?.nowIso ?? new Date().toISOString();
  const result: SeedResult = { inserted: [], skippedExisting: [], skippedMissingBinary: [] };

  for (const srv of servers) {
    const existing = await adapter.getAsync<{ server_id: string }>(
      'SELECT server_id FROM mcp_servers WHERE name = ?',
      [srv.name],
    );
    if (existing) {
      result.skippedExisting.push(srv.name);
      continue;
    }
    if (!isAvailable(srv.command)) {
      result.skippedMissingBinary.push(srv.name);
      continue;
    }
    await adapter.runAsync(
      `INSERT INTO mcp_servers
         (server_id, name, transport_type, url, command, args, env, disabled, auto_approve, tools, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        srv.serverId,
        srv.name,
        'stdio',
        null,
        srv.command,
        JSON.stringify(srv.args),
        JSON.stringify(srv.env),
        0,
        '[]',
        '[]',
        now,
        now,
      ],
    );
    result.inserted.push(srv.name);
    logger.info({ name: srv.name, command: srv.command }, '[mcp-seed] registered bundled MCP server');
  }

  return result;
}
