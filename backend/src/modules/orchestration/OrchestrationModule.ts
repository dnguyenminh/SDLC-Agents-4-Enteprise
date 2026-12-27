/**
 * Orchestration Module — manages child MCP servers and tool discovery.
 * SA4E-483: wires `searchVisibleTools` for `find_tools` and enforces
 * `ToolPolicyEnforcer` + `applyOutputMasking` inside `execute_dynamic_tool` (SEC-483-01).
 */
import type { IModule, ModuleStatus } from '../../types/module.js';
import type { ToolHandler, ToolDefinition } from '../../types/tool.js';
import type { Logger } from 'pino';
import type { ModuleRegistry } from '../ModuleRegistry.js';
import { McpClientManager } from './McpClientManager.js';
import { trackToolUsage } from '../../server/toolUsageTracker.js';
import { createReindexSubscriber } from './reindex/ReindexSubscriberFactory.js';
import type { ReindexSubscriber } from './reindex/ReindexSubscriber.js';
import type { ToolSearchService } from './ToolSearchService.js';
import { searchVisibleTools } from './find-tools-filter.js';
import { getSharedToolPolicyStore, type ToolPolicyStore } from '../../server/tool-policy/ToolPolicyStore.js';
import { enforceToolAccessAndPolicy, resolveServerId, type PermissionLookup } from '../../server/tool-policy/ToolPolicyEnforcer.js';
import { applyOutputMasking } from '../../server/tool-policy/ToolOutputMasker.js';
import { getUserPermissions } from '../../admin/admin-db.js';

const SCOPE_KEYS = ['__projectId', '__userId', '__workspaceRoot', '_projectContext'] as const;

function propagateScope(outer: Record<string, unknown>, inner: Record<string, unknown>): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...inner };
  for (const key of SCOPE_KEYS) {
    if (outer[key] !== undefined) merged[key] = outer[key];
  }
  return merged;
}

export class OrchestrationModule implements IModule {
  readonly name = 'orchestration';
  private _status: ModuleStatus = 'initializing';
  private logger: Logger;
  private registry?: ModuleRegistry;
  private clientManager: McpClientManager;
  private reindexSubscriber?: ReindexSubscriber;
  private toolSearchService?: ToolSearchService;
  private policyStore?: ToolPolicyStore;
  private permissionLookup?: PermissionLookup;

  constructor(logger: Logger, registry?: ModuleRegistry) {
    this.logger = logger.child({ module: this.name });
    this.registry = registry;
    this.clientManager = new McpClientManager(logger);
  }

  getClientManager(): McpClientManager { return this.clientManager; }
  get status(): ModuleStatus { return this._status; }
  setToolSearchService(svc: ToolSearchService): void { this.toolSearchService = svc; }
  setToolPolicyDeps(store: ToolPolicyStore, permLookup?: PermissionLookup): void {
    this.policyStore = store;
    this.permissionLookup = permLookup;
  }

  private getPolicyStore(): ToolPolicyStore {
    return this.policyStore ?? getSharedToolPolicyStore();
  }

  private getPerms(): PermissionLookup {
    return this.permissionLookup ?? (async (uid) => (await getUserPermissions(uid)) as Array<{ permissionId: string; roleData?: unknown }>);
  }

  private getOwningServerFn = (name: string): string | undefined => this.clientManager.getOwningServer?.(name);

  async initialize(): Promise<void> {
    this.logger.info('Initializing orchestration module');
    if (this.registry) {
      this.clientManager.setReservedToolNames(new Set<string>(this.registry.getToolHandlers().keys()));
    }
    await this.clientManager.initializeAll();
    this.clientManager.startHealthMonitor();
    this.reindexSubscriber = createReindexSubscriber(this.clientManager, this.logger, this.registry);
    this.reindexSubscriber.start();
    this._status = 'ready';
  }

  async shutdown(): Promise<void> {
    this.reindexSubscriber?.stop();
    this.reindexSubscriber = undefined;
    this.clientManager.stopHealthMonitor();
    await this.clientManager.shutdownAll();
    this._status = 'stopped';
  }

  private async handleFindTools(args: any) {
    const query = args.query as string;
    const limit = (args.top_k as number) || 5;
    const threshold = typeof args.threshold === 'number' && Number.isFinite(args.threshold) ? args.threshold : undefined;
    if (!this.toolSearchService) {
      this.logger.warn('find_tools called but ToolSearchService not yet injected');
      return { content: [{ type: 'text' as const, text: JSON.stringify({ tools: [], query }) }], isError: false };
    }
    const tools = await searchVisibleTools({
      searchService: this.toolSearchService,
      query,
      limit,
      threshold,
      userId: typeof args.__userId === 'string' ? args.__userId : undefined,
      policyStore: this.getPolicyStore(),
      getOwningServer: this.getOwningServerFn,
      getPermissions: this.getPerms(),
    });
    return { content: [{ type: 'text' as const, text: JSON.stringify({ tools, query }) }], isError: false };
  }

  private async handleExecuteDynamicTool(args: any) {
    const toolName = String(args.toolName || args.tool_name || '');
    const innerArgs = args.arguments || {};
    if (!toolName) {
      return { content: [{ type: 'text' as const, text: 'Error: toolName is required' }], isError: true };
    }

    // SEC-483-01: enforce policy & RBAC on the inner tool BEFORE proxying/routing
    const def = this.registry?.getAllToolDefinitions?.().find((d) => d.name === toolName);
    const serverId = resolveServerId(toolName, def?.category, this.getOwningServerFn);
    const uid = typeof args.__userId === 'string' ? args.__userId : undefined;
    const caller = uid ? { userId: uid, apiKey: uid === 'api-key-user' } : null;
    const check = await enforceToolAccessAndPolicy(serverId, toolName, caller, this.getPolicyStore(), this.getPerms(), this.logger);
    if (!check.allowed) {
      return { content: [{ type: 'text' as const, text: `FORBIDDEN: ${check.reason || 'Access denied'}` }], isError: true };
    }
    const maskingLevel = check.policy?.outputMasking ?? 'none';

    const finalize = (result: any) => {
      try {
        return applyOutputMasking(result, maskingLevel) as typeof result;
      } catch (err: any) {
        this.logger.error({ err, toolName, maskingLevel }, 'MASKING_ERROR in execute_dynamic_tool (fail-closed)');
        return { content: [{ type: 'text' as const, text: `MASKING_ERROR: ${err.message || err}` }], isError: true };
      }
    };

    if (this.clientManager.ownsTool(toolName)) {
      try {
        const result = await this.clientManager.executeTool(toolName, innerArgs);
        if (this.registry && !result.isError) trackToolUsage(this.registry, this.logger, toolName);
        return finalize(result);
      } catch (err: any) {
        return { content: [{ type: 'text' as const, text: `Error proxying tool ${toolName}: ${err.message || err}` }], isError: true };
      }
    }

    if (!this.registry) {
      return { content: [{ type: 'text' as const, text: 'Registry not available' }], isError: true };
    }
    const handler = this.registry.getToolHandlers().get(toolName);
    if (!handler) {
      return { content: [{ type: 'text' as const, text: `Tool ${toolName} not found` }], isError: true };
    }
    try {
      const result = await handler(propagateScope(args, innerArgs));
      if (!result.isError) trackToolUsage(this.registry, this.logger, toolName);
      return finalize(result);
    } catch (err: any) {
      this.logger.error({ err, toolName }, 'Failed to execute dynamic tool');
      return { content: [{ type: 'text' as const, text: `Error executing tool ${toolName}: ${err.message || err}` }], isError: true };
    }
  }

  getToolHandlers(): Map<string, ToolHandler> {
    const handlers = new Map<string, ToolHandler>();
    handlers.set('orchestration_status', async () => {
      const servers = this.clientManager.getServersStatus();
      const totalProxiedTools = servers.reduce((sum, s) => sum + s.toolCount, 0);
      return {
        content: [{ type: 'text', text: JSON.stringify({ servers, serverCount: servers.length, totalProxiedTools, status: 'ready' }) }],
        isError: false,
      };
    });
    handlers.set('find_tools', (args: any) => this.handleFindTools(args));
    handlers.set('execute_dynamic_tool', (args: any) => this.handleExecuteDynamicTool(args));
    handlers.set('toggle_tool', async (args: any) => ({
      content: [{ type: 'text', text: `Tool ${args.toolName} enabled=${args.enabled}` }],
      isError: false,
    }));
    return handlers;
  }

  getToolDefinitions(): ToolDefinition[] {
    return [
      { name: 'orchestration_status', description: 'Get status of all child MCP servers', inputSchema: { type: 'object', properties: {} }, category: 'orchestration' },
      { name: 'find_tools', description: 'Search available tools by semantic query', inputSchema: { type: 'object', properties: { query: { type: 'string' }, threshold: { type: 'number' }, top_k: { type: 'number' } }, required: ['query'] }, category: 'orchestration' },
      { name: 'execute_dynamic_tool', description: 'Execute a dynamically discovered tool', inputSchema: { type: 'object', properties: { toolName: { type: 'string' }, arguments: { type: 'object' } }, required: ['toolName', 'arguments'] }, category: 'orchestration' },
      { name: 'toggle_tool', description: 'Enable or disable a tool', inputSchema: { type: 'object', properties: { tool_name: { type: 'string' }, enabled: { type: 'boolean' } }, required: ['tool_name'] }, category: 'orchestration' },
    ];
  }
}
