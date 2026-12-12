/**
 * Code Intelligence Module — handles code_* tool operations.
 * SA4E-53: DatabaseManager only created for SQLite engine.
 * PostgreSQL uses resolveEngineAdapter directly — no SQLite file created.
 */

import type { IModule, ModuleStatus } from '../../types/module.js';
import type { ToolHandler, ToolDefinition } from '../../types/tool.js';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import type { Logger } from 'pino';
import { DatabaseManager } from '../../engine/db/database-manager.js';
import { IndexingEngine } from '../../engine/indexer/indexing-engine.js';
import { QueryLayer } from '../../engine/query/query-layer.js';
import { loadConfig } from '../../engine/config.js';
import { getEngineWorkspacePath } from '../../config/index.js';
import { resolveEngineAdapter } from '../../database/factory/resolveEngineAdapter.js';
import { ensureEngineV6Pg } from '../../database/schema-registry/ensure-engine-v6-pg.js';
import { CODE_INTEL_TOOL_DEFINITIONS, dispatchCodeIntelTool } from '../../engine/tools/register-tools.js';
import { withErrorHandling, withTextResult } from '../../tool-router/ToolHandlerDecorators.js';
import { OnboardingService } from './onboarding/OnboardingService.js';
import { OnboardingToolHandler } from './onboarding/OnboardingToolHandler.js';
import { ONBOARDING_TOOL_DEFINITIONS } from './onboarding/definitions.js';
import { getSharedPathResolver } from '../../shared/path-resolver-provider.js';
import type { MultiWorktreePathResolver } from '../../shared/multi-worktree-path-resolver.js';
// SA4E-420 — core agent tools (search_symbols, get_file_skeleton, query_call_graph). SA4E-445: read_code_block is client-side (extension).
import { SnapshotRetrievalService } from '../../engine/retrieval/snapshot-retrieval.js';
import { CoreAgentTools } from '../../engine/agent-tools/core-tools.js';
import { CORE_AGENT_TOOL_DEFINITIONS } from '../../engine/agent-tools/mcp-tool-definitions.js';
import { createCoreAgentToolHandlers } from '../../engine/agent-tools/mcp-tool-handlers.js';
import { createWorkspaceSourceLoader } from '../../engine/agent-tools/workspace-source-loader.js';
import { createEngineEmbedder } from '../../engine/chunking/async-embedder.js';

export class CodeIntelModule implements IModule {
  readonly name = 'codeIntel';
  private _status: ModuleStatus = 'initializing';
  private logger: Logger;
  /** Only set when engine is SQLite — null for PostgreSQL. */
  private dbManager: DatabaseManager | null = null;
  private indexer!: IndexingEngine;
  private workspace!: string;
  private queryLayer!: QueryLayer;
  private adapter!: DatabaseAdapter;
  private onboardingHandler!: OnboardingToolHandler;
  /** SA4E-394 — shared multi-worktree path resolver (base_dir support). */
  private pathResolver!: MultiWorktreePathResolver;

  constructor(logger: Logger) {
    this.logger = logger.child({ module: this.name });
  }

  get status(): ModuleStatus { return this._status; }

  getIndexer(): IndexingEngine { return this.indexer; }

  async initialize(): Promise<void> {
    this.logger.info('Initializing code intelligence module');
    try {
      const config = loadConfig();
      // SA4E-445: the ENGINE workspace is the REPO ROOT (the code being indexed),
      // not the backend package. Otherwise `backend/src/...` resolves to
      // `backend/backend/src/...` → PATH_OUTSIDE_WORKSPACE (SYMLINK_ESCAPE).
      this.workspace = getEngineWorkspacePath();
      // SA4E-394 — BR-13: shared resolver created once per process (index.ts
      // installs it at boot; this is a no-op getter in production).
      this.pathResolver = getSharedPathResolver(this.logger);

      // Resolve adapter — only opens SQLite file when engine is sqlite
      this.adapter = await resolveEngineAdapter(config.dataDir, config.dbPath);

      // For SQLite: initialize DatabaseManager (runs V1..V8 migrations).
      // For PostgreSQL: ensure 16K V6/V7/V8 schema idempotently.
      if (this.adapter.getEngine() === 'sqlite') {
        this.dbManager = new DatabaseManager(config.dbPath, config.projectId);
        await this.dbManager.initialize();
      } else if (this.adapter.getEngine() === 'postgresql') {
        await ensureEngineV6Pg(this.adapter);
      }

      this.queryLayer = new QueryLayer(this.adapter);
      this.indexer = new IndexingEngine(this.adapter, config);
      this.indexer.startBackgroundIndexing();
      // SA4E-166: Initialize onboarding service
      const onboardingService = new OnboardingService(this.workspace, this.logger);
      this.onboardingHandler = new OnboardingToolHandler(onboardingService, this.logger);
      this._status = 'ready';
    } catch (error) {
      this.logger.error({ err: error }, 'Failed to initialize code intelligence module');
      this._status = 'error';
    }
  }

  async shutdown(): Promise<void> {
    this.logger.info('Shutting down code intelligence module');
    if (this.indexer) this.indexer.stop();
    if (this.dbManager) await this.dbManager.close();
    this._status = 'stopped';
  }

  getToolHandlers(): Map<string, ToolHandler> {
    const handlers = new Map<string, ToolHandler>();

    for (const def of CODE_INTEL_TOOL_DEFINITIONS) {
      const handler = withErrorHandling(this.logger, def.name)(
        withTextResult(
          async (args) => {
            const projectId = (args as Record<string, unknown>).__projectId as string | undefined;
            return dispatchCodeIntelTool(
              def.name, args,
              this.queryLayer, this.adapter, this.dbManager,
              this.indexer, this.workspace, projectId, this.pathResolver,
            );
          },
        ),
      );
      handlers.set(def.name, handler);
    }

    // SA4E-166: Register onboarding tool handlers
    for (const [name, handler] of this.onboardingHandler.getHandlers()) {
      handlers.set(name, withErrorHandling(this.logger, name)(handler));
    }

    // SA4E-420: 4 core agent tools over the pinned snapshot
    for (const [name, handler] of this.buildCoreAgentHandlers()) {
      handlers.set(name, withErrorHandling(this.logger, name)(handler));
    }

    return handlers;
  }

  /** Wire CoreAgentTools + get_repo_map to the shared adapter & real EmbeddingService. */
  private buildCoreAgentHandlers(): Map<string, ToolHandler> {
    const retrieval = new SnapshotRetrievalService(this.adapter);
    const embedder = createEngineEmbedder();
    const tools = new CoreAgentTools(
      this.adapter, retrieval, embedder.embedFn, createWorkspaceSourceLoader(this.workspace), () => embedder.toEmbedModel(),
    );
    return createCoreAgentToolHandlers(this.adapter, retrieval, tools);
  }

  getToolDefinitions(): ToolDefinition[] {
    const codeIntelDefs = CODE_INTEL_TOOL_DEFINITIONS.map(def => ({
      name: def.name,
      description: def.description,
      inputSchema: def.inputSchema as any,
      category: 'code' as const,
    }));
    return [...codeIntelDefs, ...ONBOARDING_TOOL_DEFINITIONS, ...CORE_AGENT_TOOL_DEFINITIONS];
  }
}
