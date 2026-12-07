/**
 * McpConfigService — CRUD operations for child MCP server configs.
 * Persists to .code-intel/orchestration.json with atomic writes.
 * NOT an MCP tool — exposed via REST API only.
 *
 * SA4E-445 NEW-08: the SYNC methods (addServer / updateServer) keep their
 * original contract — they validate with the synchronous policy only. The
 * ASYNC methods (addServerAsync / updateServerAsync) add the DNS-resolution
 * layer and are the ones the REST write path uses, so a config whose hostname
 * resolves to a blocked address is never persisted.
 */

import * as fs from 'fs';
import * as path from 'path';
import type { Logger } from 'pino';
import { validateMcpServerConfig } from './McpServerConfigValidator.js';
import { validateMcpServerConfigAsync } from './McpServerConfigValidator-async.js';
import { ConfigError } from './McpConfigService-error.js';
import type {
  OrchestrationConfig,
  ServerConfig,
  ServerInfo,
  ValidationError,
} from './McpConfigService-types.js';

export type { ServerConfig, ServerInfo, ValidationError } from './McpConfigService-types.js';
export { ConfigError } from './McpConfigService-error.js';

const RESERVED_NAME = 'code-intelligence';

export class McpConfigService {
  private configPath: string;
  private logger?: Logger;

  constructor(
    private workspace: string,
    private dataDir: string,
    logger?: Logger
  ) {
    this.configPath = path.resolve(workspace, dataDir, 'orchestration.json');
    this.logger = logger;
  }

  listServers(): ServerConfig[] {
    const config = this.readConfig();
    return Object.entries(config.mcpServers).map(([name, cfg]) => ({
      ...cfg, name,
    }));
  }

  getServer(name: string): ServerConfig | null {
    const config = this.readConfig();
    const server = config.mcpServers[name];
    return server ? { ...server, name } : null;
  }

  /** Create a server config (synchronous validation — unchanged contract). */
  addServer(name: string, serverConfig: ServerConfig): void {
    const config = this.assertCreatable(name);
    const errors = this.validateConfig(serverConfig);
    if (errors.length > 0) {
      throw new ConfigError(400, 'Validation failed', errors);
    }
    this.persistServer(config, name, serverConfig, 'added');
  }

  /** Create a server config with the ASYNC validation layer (DNS resolution). */
  async addServerAsync(name: string, serverConfig: ServerConfig): Promise<void> {
    const config = this.assertCreatable(name);
    const errors = await this.validateConfigAsync(serverConfig);
    if (errors.length > 0) {
      throw new ConfigError(400, 'Validation failed', errors);
    }
    this.persistServer(config, name, serverConfig, 'added');
  }

  /** Update a server config (synchronous validation — unchanged contract). */
  updateServer(name: string, serverConfig: Partial<ServerConfig>): void {
    const { config, existing } = this.requireExisting(name);
    const merged = { ...existing, ...serverConfig };
    const errors = this.validateConfig(merged);
    if (errors.length > 0) {
      throw new ConfigError(400, 'Validation failed', errors);
    }
    this.persistServer(config, name, merged, 'updated');
  }

  /** Update a server config with the ASYNC validation layer (DNS resolution). */
  async updateServerAsync(name: string, serverConfig: Partial<ServerConfig>): Promise<void> {
    const { config, existing } = this.requireExisting(name);
    const merged = { ...existing, ...serverConfig };
    const errors = await this.validateConfigAsync(merged);
    if (errors.length > 0) {
      throw new ConfigError(400, 'Validation failed', errors);
    }
    this.persistServer(config, name, merged, 'updated');
  }

  removeServer(name: string): void {
    if (name === RESERVED_NAME) {
      throw new ConfigError(403, 'Cannot modify reserved server: code-intelligence');
    }
    const config = this.readConfig();
    if (!config.mcpServers[name]) {
      throw new ConfigError(404, `Server "${name}" not found`);
    }
    delete config.mcpServers[name];
    this.writeConfig(config);
    this.logger?.info({ name }, 'MCP server config removed');
  }

  private readConfig(): OrchestrationConfig {
    if (!fs.existsSync(this.configPath)) {
      return { mcpServers: {} };
    }
    const raw = fs.readFileSync(this.configPath, 'utf-8');
    return JSON.parse(raw) as OrchestrationConfig;
  }

  private writeConfig(config: OrchestrationConfig): void {
    const dir = path.dirname(this.configPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const json = JSON.stringify(config, null, 2);
    const tmpPath = this.configPath + '.tmp';
    fs.writeFileSync(tmpPath, json, 'utf-8');
    fs.renameSync(tmpPath, this.configPath);
  }

  /**
   * Validate a server config with the ONE shared validator (SA4E-445 RES-02):
   * url policy + command allowlist + env deny-list.
   */
  private validateConfig(config: ServerConfig): ValidationError[] {
    return validateMcpServerConfig(config);
  }

  /** Validate a server config with the sync rules AND the DNS layer (NEW-08). */
  private async validateConfigAsync(config: ServerConfig): Promise<ValidationError[]> {
    return validateMcpServerConfigAsync(config);
  }

  /** Reject the reserved name (403) and a duplicate name (409). */
  private assertCreatable(name: string): OrchestrationConfig {
    if (name === RESERVED_NAME) {
      throw new ConfigError(403, 'Cannot modify reserved server: code-intelligence');
    }
    const config = this.readConfig();
    if (config.mcpServers[name]) {
      throw new ConfigError(409, `Server "${name}" already exists`);
    }
    return config;
  }

  /** The existing config of a server (404 when it does not exist). */
  private requireExisting(name: string): { config: OrchestrationConfig; existing: ServerConfig } {
    if (name === RESERVED_NAME) {
      throw new ConfigError(403, 'Cannot modify reserved server: code-intelligence');
    }
    const config = this.readConfig();
    const existing = config.mcpServers[name];
    if (!existing) throw new ConfigError(404, `Server "${name}" not found`);
    return { config, existing };
  }

  /** Persist a server config (atomic write) and log the change. */
  private persistServer(
    config: OrchestrationConfig,
    name: string,
    serverConfig: ServerConfig,
    action: 'added' | 'updated',
  ): void {
    config.mcpServers[name] = this.cleanConfig(serverConfig);
    this.writeConfig(config);
    this.logger?.info({ name }, `MCP server config ${action}`);
  }

  private cleanConfig(config: ServerConfig): ServerConfig {
    const rest = { ...config };
    delete rest.name;
    return rest;
  }
}
