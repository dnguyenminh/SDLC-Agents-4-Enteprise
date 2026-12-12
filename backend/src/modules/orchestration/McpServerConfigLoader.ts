/**
 * McpServerConfigLoader — discovers child MCP server configs from orchestration.json and the DB.
 * Extracted from McpClientManager (SA4E-223 line-count gate, <= 200 lines/file).
 *
 * SA4E-445 NEW-06: a persisted entry that the validator rejects is no longer
 * silently ABSENT — it is recorded as a rejected entry and exposed through
 * `getRejectedConfigs()`, so `McpClientManager.initializeAll()` can register
 * it in the state tracker with an explicit `invalid` state. `loadAll()` keeps
 * its original return type.
 * SA4E-445 NEW-08: the startup validation uses the ASYNC layer, so a persisted
 * URL whose hostname resolves to a blocked address is never connected.
 * SA4E-445 NEW-14: a rejected server no longer leaves its stale tool-proxy
 * rows behind — the rows are pruned when the entry is rejected.
 */

import * as fs from 'fs';
import * as path from 'path';
import type { Logger } from 'pino';
import type { ServerConfig } from './McpConfigService.js';
import { getDbAdapter } from '../../admin/admin-db.js';
import { McpServerConfigRepository } from './McpServerConfigRepository.js';
import { formatMcpConfigViolations } from './McpServerConfigValidator.js';
import { validateMcpServerConfigAsync } from './McpServerConfigValidator-async.js';

export interface DiscoveredServer {
  name: string;
  config: ServerConfig;
}

/** A persisted entry the validator rejected (SA4E-445 NEW-06). */
export interface RejectedServerConfig {
  /** The name the entry is registered under. */
  name: string;
  /** The one-line summary of the violated rules. */
  violations: string;
}

/** Resolve the orchestration.json path from the workspace / data dir env vars. */
function resolveConfigPath(): string {
  const workspace = process.env.CODE_INTEL_WORKSPACE || process.cwd();
  const dataDir = process.env.CODE_INTEL_DATA_DIR || '.code-intel';
  return path.resolve(workspace, dataDir, 'orchestration.json');
}

export class McpServerConfigLoader {
  private logger: Logger;
  private rejected: RejectedServerConfig[] = [];

  constructor(logger: Logger) {
    this.logger = logger.child({ component: 'McpServerConfigLoader' });
  }

  /** Returns all enabled child servers, file-based entries first, then DB entries. */
  async loadAll(): Promise<DiscoveredServer[]> {
    this.rejected = [];
    const [fromFile, fromDb] = await Promise.all([this.loadFileServers(), this.loadDbServers()]);
    return [...fromFile, ...fromDb];
  }

  /**
   * The persisted entries the validator rejected during the last loadAll().
   * NEW-06: they are VISIBLE (with their violated rules) instead of absent.
   */
  getRejectedConfigs(): RejectedServerConfig[] {
    return [...this.rejected];
  }

  /** Normalize legacy 'streamable-http' transport type to the current 'httpStream' value. */
  private normalizeTransportType(config: ServerConfig): ServerConfig {
    const type = config.type || config.transportType;
    if (type === 'streamable-http') {
      return { ...config, type: 'httpStream', transportType: 'httpStream' };
    }
    return config;
  }

  /**
   * SA4E-445 NEW-14: remove the stale tool-proxy rows of a rejected server.
   *
   * The `mcp_tools` rows of a server are the PROXY surface of that server. A
   * server the policy refuses must not keep advertising its tools, so the
   * rows are deleted when the entry is rejected.
   *
   * FAIL-SAFE: the pruning runs in its own try/catch. A failure (missing
   * table, locked DB) is logged and never prevents the OTHER servers from
   * loading — the loader must never abort the startup because of a cleanup.
   */
  private async pruneRejectedProxyRows(name: string): Promise<void> {
    try {
      const adapter = getDbAdapter();
      if (!adapter.isConnected?.()) return;
      const result = await adapter.runAsync('DELETE FROM mcp_tools WHERE server = ?', [name]);
      this.logger.warn(
        { server: name, removed: result.changes },
        'Pruned the stale tool-proxy rows of a rejected MCP server',
      );
    } catch (err) {
      this.logger.warn(
        { err, server: name },
        'Failed to prune the stale tool-proxy rows of a rejected MCP server (non-fatal)',
      );
    }
  }

  /**
   * Re-validate a persisted config (SA4E-445 RES-02). A config written before
   * the hardening — or through a path that bypassed validation — must never be
   * connected: invalid entries are skipped with a warning AND recorded as
   * rejected (NEW-06) so they stay visible in the status surface.
   */
  private async accept(name: string, config: ServerConfig): Promise<DiscoveredServer | null> {
    const violations = await validateMcpServerConfigAsync(config);
    if (violations.length === 0) return { name, config };
    const summary = formatMcpConfigViolations(violations);
    this.rejected.push({ name, violations: summary });
    this.logger.warn(
      { server: name, violations: summary },
      'Skipping invalid persisted MCP server config (not connected)'
    );
    // NEW-14: the refused server must not keep its tool-proxy rows.
    await this.pruneRejectedProxyRows(name);
    return null;
  }

  private async loadFileServers(): Promise<DiscoveredServer[]> {
    const configPath = resolveConfigPath();

    if (!fs.existsSync(configPath)) {
      this.logger.info({ configPath }, 'No orchestration.json found, skipping child servers');
      return [];
    }

    return this.collectFileServers(configPath);
  }

  /** Parse orchestration.json and keep only the configs that pass validation. */
  private async collectFileServers(configPath: string): Promise<DiscoveredServer[]> {
    const servers: DiscoveredServer[] = [];
    try {
      const raw = fs.readFileSync(configPath, 'utf-8');
      const config = JSON.parse(raw) as { mcpServers: Record<string, ServerConfig> };
      const entries = Object.entries(config.mcpServers || {});
      this.logger.info({ count: entries.length, source: 'file' }, 'Discovered child MCP servers from orchestration.json');
      for (const [name, serverConfig] of entries) {
        const accepted = await this.accept(name, this.normalizeTransportType(serverConfig));
        if (accepted) servers.push(accepted);
      }
    } catch (err) {
      this.logger.error({ err, configPath }, 'Failed to read orchestration.json');
    }
    return servers;
  }

  private async loadDbServers(): Promise<DiscoveredServer[]> {
    const servers: DiscoveredServer[] = [];
    try {
      const dbConfigs = await McpServerConfigRepository.listEnabledServers();
      this.logger.info({ count: dbConfigs.length, source: 'db' }, 'Discovered child MCP servers from DB');
      for (const cfg of dbConfigs) {
        if (cfg.name === 'code-intelligence' || cfg.name === 'code-intel') continue;
        const accepted = await this.accept(cfg.name, this.normalizeTransportType(cfg));
        if (accepted) servers.push(accepted);
      }
    } catch (err) {
      this.logger.warn({ err }, 'Failed to load DB servers, continuing startup');
    }
    return servers;
  }
}
