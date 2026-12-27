/**
 * McpClientManager — Facade for child MCP server management with health monitoring.
 * SA4E-37: health check, auto-reconnect, connection state tracking.
 * SA4E-223: config discovery / tool registry / health wiring extracted to keep
 * this file <= 200 lines.
 * SA4E-445: tool execution / content-proxy wiring extracted to keep this file
 * <= 200 lines and every method <= 20 lines.
 */

import type { Logger } from 'pino';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { ToolDefinition } from '../../types/tool.js';
import type { ServerConfig } from './McpConfigService.js';
import type { HealthCheckConfig, ServerStatusEntry, ServerStateChangeCallback, Unsubscribe } from './types/health.js';
import { ConnectionStateTracker } from './health/ConnectionStateTracker.js';
import { HealthCoordinator } from './health/HealthCoordinator.js';
import { McpServerConfigLoader } from './McpServerConfigLoader.js';
import { ProxiedToolRegistry } from './ProxiedToolRegistry.js';
import { executeToolOnClient } from './McpClientManager-execution.js';
import { openMcpClientConnection } from './McpClientManager-connect.js';

export class McpClientManager {
  private clients: Map<string, Client> = new Map();
  private serverConfigs: Map<string, ServerConfig> = new Map();
  private logger: Logger;
  private stateTracker: ConnectionStateTracker;
  private toolRegistry: ProxiedToolRegistry;
  private configLoader: McpServerConfigLoader;
  private health: HealthCoordinator;

  constructor(logger: Logger) {
    this.logger = logger.child({ component: 'McpClientManager' });
    this.stateTracker = new ConnectionStateTracker(logger);
    this.toolRegistry = new ProxiedToolRegistry(logger);
    this.configLoader = new McpServerConfigLoader(logger);
    this.health = new HealthCoordinator({
      logger,
      stateTracker: this.stateTracker,
      clients: this.clients,
      serverConfigs: this.serverConfigs,
      toolRegistry: this.toolRegistry,
    });
  }

  async initializeAll(): Promise<void> {
    const servers = await this.configLoader.loadAll();
    for (const { name, config } of servers) {
      try {
        await this.connectServer(name, config);
      } catch (err) {
        this.logger.error({ err, server: name }, 'Failed to connect child server (will retry via health monitor)');
        if (!this.stateTracker.getState(name)) this.stateTracker.register(name);
        this.serverConfigs.set(name, config);
      }
    }
    this.registerRejectedServers();
  }

  getProxiedTools(): ToolDefinition[] { return this.toolRegistry.getProxiedTools(); }

  getServersStatus(): ServerStatusEntry[] { return this.stateTracker.getAllStatuses((name) => this.getServerToolCount(name)); }

  /**
   * Reserve a set of tool names that are provided locally by the orchestrator/registry.
   * Any child server attempting to register a tool with one of these names will be skipped,
   * preventing it from shadowing the locally-provided (correct) handler. SA4E-218.
   */
  setReservedToolNames(names: Set<string>): void { this.toolRegistry.setReservedToolNames(names); }

  ownsTool(toolName: string): boolean { return this.toolRegistry.ownsTool(toolName); }

  getOwningServer(toolName: string): string | undefined { return this.toolRegistry.getOwningServer(toolName); }

  async executeTool(toolName: string, args: unknown): Promise<any> {
    const serverName = this.toolRegistry.getOwningServer(toolName);
    if (!serverName) throw new Error(`Tool ${toolName} is not managed by any child server`);
    return this.executeToolOnServer(serverName, toolName, args);
  }

  /**
   * Execute a tool on a named child server (no registry lookup).
   * Content-proxy capabilities are applied here: wrapper mode maps
   * content_base64 → child content arg and inlines artifacts as output_base64.
   */
  async executeToolOnServer(serverName: string, toolName: string, args: unknown): Promise<any> {
    const state = this.stateTracker.getState(serverName);
    if (state !== 'connected') throw new Error(this.health.getErrorMsg(serverName, state));
    const client = this.clients.get(serverName);
    if (!client) throw new Error(`Client for server ${serverName} is disconnected`);
    return executeToolOnClient({
      client,
      capability: this.toolRegistry.getCapability(toolName),
      logger: this.logger,
      serverName,
      toolName,
      args,
    });
  }

  async connectServer(name: string, config: ServerConfig): Promise<void> {
    if (config.disabled || name === 'code-intelligence') return;

    // SA4E-445 RES-02 / NEW-08: the config is validated (sync rules + DNS
    // resolution) right before the spawn, inside openMcpClientConnection.
    const client = await openMcpClientConnection(name, config);
    this.clients.set(name, client);
    this.serverConfigs.set(name, config);
    if (!this.stateTracker.getState(name)) this.stateTracker.register(name);
    this.stateTracker.transition(name, 'connected');
    await this.registerServerTools(name, client);
    this.logger.info({ name, tools: this.getServerToolCount(name) }, 'Server connected');
  }

  async disconnectServer(name: string): Promise<void> {
    this.health.cancelReconnect(name);
    const client = this.clients.get(name);
    if (client) {
      try { await client.close(); } catch (err) {
        this.logger.warn({ err, name }, 'Failed to close MCP client connection');
      }
      this.clients.delete(name);
    }
    this.toolRegistry.clearServerTools(name);
    this.stateTracker.transition(name, 'disconnected');
    this.serverConfigs.delete(name);
  }

  async shutdownAll(): Promise<void> {
    this.stopHealthMonitor();
    for (const [name, client] of this.clients.entries()) {
      try { await client.close(); } catch (e) {
        this.logger.error({ err: e, serverName: name }, 'Error closing client');
      }
    }
  }

  startHealthMonitor(): void { this.health.start(); }
  stopHealthMonitor(): void { this.health.stop(); }

  async reconnectServer(name: string): Promise<void> {
    const state = this.stateTracker.getState(name);
    if (state === undefined) throw new Error(`Unknown server: ${name}`);
    if (state === 'disconnected') throw new Error('Cannot reconnect manually disconnected server');
    if (state === 'connected' || state === 'reconnecting') return;
    this.stateTracker.resetReconnectState(name);
    this.stateTracker.transition(name, 'reconnecting');
    const config = this.serverConfigs.get(name);
    if (!config) throw new Error(`Server config not found for '${name}'`);
    this.health.scheduleReconnect(name, config, 1);
  }

  onServerStateChange(cb: ServerStateChangeCallback): Unsubscribe {
    return this.stateTracker.onStateChange(cb);
  }

  setHealthCheckConfig(config: Partial<HealthCheckConfig>): void { this.health.updateConfig(config); }

  isServerConnected(name: string): boolean {
    return this.clients.has(name) && this.stateTracker.getState(name) === 'connected';
  }

  getServerToolCount(name: string): number { return this.toolRegistry.getToolCount(name); }

  // --- Private ---

  /**
   * Register the persisted entries the loader rejected (SA4E-445 NEW-06).
   * They become VISIBLE in the status surface with the explicit `invalid`
   * state and the violation summary attached (as the status `lastError`),
   * instead of being silently absent.
   */
  private registerRejectedServers(): void {
    for (const rejected of this.configLoader.getRejectedConfigs()) {
      if (!this.stateTracker.getState(rejected.name)) this.stateTracker.register(rejected.name);
      this.stateTracker.transition(rejected.name, 'invalid', rejected.violations);
    }
  }

  private registerServerTools(name: string, client: Client): Promise<void> {
    return this.toolRegistry.registerServerTools(name, client);
  }
}
