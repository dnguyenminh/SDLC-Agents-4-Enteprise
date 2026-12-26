/**
 * McpServerConfigRepository — Read MCP server configs from DB table mcp_servers.
 * SA4E-257
 */

import { getDbAdapter } from '../../admin/admin-db.js';
import type { ServerConfig } from './McpConfigService.js';

export interface ServerConfigWithName extends ServerConfig {
  name: string;
  serverId?: string;
}

interface DbRow {
  server_id: string;
  name: string;
  transport_type: string;
  url?: string | null;
  command?: string | null;
  args?: string | null;
  env?: string | null;
  disabled: number;
  auto_approve?: string | null;
  tools?: string | null;
  created_at?: string;
  updated_at?: string;
}

export class McpServerConfigRepository {
  private static safeParse(value: string | null | undefined): unknown {
    if (!value) return null;
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }

  /**
   * Defensive normalization for stdio args. Historical rows in mcp_servers may
   * contain double-encoded elements (e.g. `"\"--directory\""`) which reach the
   * spawned process as literal `"--directory"` and break `uv`. Strip a single
   * pair of wrapping double quotes from each arg so legacy data still connects.
   * @param raw Parsed args array from the DB (may be null).
   * @returns Sanitized string[] safe to pass to the transport spawn.
   */
  private static sanitizeArgs(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    return raw.map((a) => {
      const s = String(a);
      return s.length >= 2 && s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1) : s;
    });
  }

  private static normalizeTransport(type: string): string {
    return type === 'streamable-http' ? 'httpStream' : type;
  }

  private static mapRow(row: DbRow): ServerConfigWithName {
    const transport = this.normalizeTransport(row.transport_type);
    return {
      name: row.name,
      serverId: row.server_id,
      type: transport,
      transportType: transport,
      url: row.url || undefined,
      command: row.command || undefined,
      args: this.sanitizeArgs(this.safeParse(row.args)),
      env: (this.safeParse(row.env) as Record<string, string>) || {},
      disabled: !!row.disabled,
      autoApprove: (this.safeParse(row.auto_approve) as string[]) || [],
    };
  }

  static async listEnabledServers(): Promise<ServerConfigWithName[]> {
    try {
      const adapter = getDbAdapter();
      if (!adapter.isConnected?.()) {
        console.warn('[McpServerConfigRepository] DB not connected');
        return [];
      }
      const rows = await adapter.allAsync<DbRow>('SELECT * FROM mcp_servers WHERE disabled = 0', []);
      return rows.map(r => this.mapRow(r));
    } catch (err) {
      console.warn('[McpServerConfigRepository] Failed to load enabled servers', err);
      return [];
    }
  }

  static async getServerByName(name: string): Promise<ServerConfigWithName | null> {
    try {
      const adapter = getDbAdapter();
      if (!adapter.isConnected?.()) return null;
      const row = await adapter.getAsync<DbRow>('SELECT * FROM mcp_servers WHERE name = ?', [name]);
      if (!row) return null;
      return this.mapRow(row);
    } catch (err) {
      console.warn('[McpServerConfigRepository] Failed to get server', err);
      return null;
    }
  }
}
