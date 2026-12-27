/**
 * SA4E-51 — KB Graph Module.
 * Passes getDbAdapter() to GraphService so graph_nodes/graph_edges
 * are stored in the active engine (SQLite or PostgreSQL), not hardcoded SQLite.
 * Facade (BR-18): tool definitions in kb-graph-tool-definitions.ts, handlers in
 * kb-graph-handlers.ts.
 */

import type { IModule, ModuleStatus } from '../../types/module.js';
import type { ToolHandler, ToolDefinition } from '../../types/tool.js';
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../database/adapters/DatabaseAdapter.js';
import { getDbAdapter } from '../../admin/db/core.js';
import { GraphService } from './service/index.js';
import { getKbGraphToolDefinitions } from './kb-graph-tool-definitions.js';
import { registerQueryHandlers } from './kb-graph-handlers.js';
import { GovernedAuditWriter } from '../memory/security/GovernedAuditWriter.js';

export class KBGraphModule implements IModule {
  readonly name = 'kbGraph';
  private _status: ModuleStatus = 'initializing';
  private readonly logger: Logger;
  private readonly graphService: GraphService;
  /** SA4E-461 FIX-461-01: adapter for project-scoped edge resolution in handlers. */
  private readonly db: DatabaseAdapter;

  /**
   * @param logger - Pino logger; child logger scoped to module name is created internally
   */
  constructor(logger: Logger) {
    this.logger = logger.child({ module: this.name });
    // DIP: inject DatabaseAdapter so GraphService is engine-agnostic
    this.db = getDbAdapter();
    this.graphService = new GraphService(this.db, this.logger);
  }

  get status(): ModuleStatus { return this._status; }

  async initialize(): Promise<void> {
    this.logger.info('Initializing KB graph module');
    await this.graphService.initialize();
    // Expose globally for admin routes spatial endpoint
    (globalThis as any).__sqliteGraphService = this.graphService;
    this._status = 'ready';
  }

  async shutdown(): Promise<void> {
    this._status = 'stopped';
  }

  getToolHandlers(): Map<string, ToolHandler> {
    const handlers = new Map<string, ToolHandler>();
    // SA4E-461 §5.7.6: governed audit wired lazily so test fixtures that swap
    // this.db AFTER construction (KBGraphModule.fixtures.ts) are respected.
    registerQueryHandlers(handlers, this.graphService, this.logger, this.db, new GovernedAuditWriter(this.db));
    return handlers;
  }

  getToolDefinitions(): ToolDefinition[] {
    return getKbGraphToolDefinitions();
  }
}
