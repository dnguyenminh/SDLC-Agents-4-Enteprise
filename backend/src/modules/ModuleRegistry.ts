/**
 * Module lifecycle registry.
 * Observer pattern: emits lifecycle events via EventBus.
 * Modules and wiring logic subscribe to events instead of post-init casting.
 */

import type { IModule, ModuleHealth, ModuleStatus } from '../types/module.js';
import type { ToolHandler, ToolDefinition } from '../types/tool.js';
import type { Logger } from 'pino';
import { bus, Events } from '../shared/EventBus.js';
import type { CodeEnrichmentHandler } from '../engine/enrichment/CodeEnrichmentHandler.js';

export class ModuleRegistry {
  private modules: Map<string, IModule> = new Map();
  private logger: Logger;
  private eventBus: typeof bus;
  private enrichmentHandler: CodeEnrichmentHandler | null = null;

  constructor(logger: Logger, eventBus?: typeof bus) {
    this.logger = logger;
    this.eventBus = eventBus || bus;
  }

  register(module: IModule): void {
    this.modules.set(module.name, module);
    this.logger.info({ module: module.name }, 'Module registered');
    this.eventBus.emit(Events.MODULE_REGISTERED, { name: module.name });
  }

  /** Register the CodeEnrichmentHandler for TaskWorker access (SA4E-387) */
  registerEnrichmentHandler(handler: CodeEnrichmentHandler): void {
    this.enrichmentHandler = handler;
    this.logger.info('CodeEnrichmentHandler registered');
  }

  /** Get the registered CodeEnrichmentHandler */
  getEnrichmentHandler(): CodeEnrichmentHandler | null {
    return this.enrichmentHandler;
  }

  async initializeAll(): Promise<void> {
    const initPromises = Array.from(this.modules.entries()).map(
      async ([name, module]) => {
        try {
          this.logger.info({ module: name }, 'Initializing module');
          await module.initialize();
          this.logger.info({ module: name, status: module.status }, 'Module initialized');
          if (module.status === 'ready') {
            this.eventBus.emit(Events.MODULE_READY, { name });
          } else {
            this.eventBus.emit(Events.MODULE_ERROR, { name, status: module.status });
          }
        } catch (err) {
          this.logger.error({ module: name, err }, 'Module initialization failed');
          this.eventBus.emit(Events.MODULE_ERROR, { name, error: String(err) });
        }
      }
    );

    await Promise.allSettled(initPromises);
  }

  async shutdownAll(): Promise<void> {
    const shutdownPromises = Array.from(this.modules.entries()).map(
      async ([name, module]) => {
        try {
          await module.shutdown();
          this.logger.info({ module: name }, 'Module shutdown complete');
          this.eventBus.emit(Events.MODULE_STOPPED, { name });
        } catch (err) {
          this.logger.error({ module: name, err }, 'Module shutdown failed');
        }
      }
    );

    await Promise.allSettled(shutdownPromises);
  }

  /**
   * SA4E-45: Hot-swap a module — shutdown then reinitialize.
   * Used when database engine is switched on-the-fly via admin UI.
   */
  async reinitializeModule(name: string): Promise<void> {
    const module = this.modules.get(name);
    if (!module) {
      this.logger.warn({ module: name }, 'Cannot reinitialize: module not found');
      return;
    }
    try {
      this.logger.info({ module: name }, 'Reinitializing module (hot-swap)');
      await module.shutdown();
      this.eventBus.emit(Events.MODULE_STOPPED, { name });
      await module.initialize();
      if (module.status === 'ready') {
        this.eventBus.emit(Events.MODULE_READY, { name });
      }
      this.logger.info({ module: name, status: module.status }, 'Module reinitialized');
    } catch (err) {
      this.logger.error({ module: name, err }, 'Module reinitialization failed');
      this.eventBus.emit(Events.MODULE_ERROR, { name, error: String(err) });
    }
  }

  /**
   * SA4E-45: Reinitialize all engine modules after DB switch.
   * Shuts down memory + codeIntel, then reinitializes with new adapter.
   */
  async reinitializeEngineModules(): Promise<void> {
    const engineModules = ['memory', 'codeIntel'];
    for (const name of engineModules) {
      await this.reinitializeModule(name);
    }
  }

  getToolHandlers(): Map<string, ToolHandler> {
    const handlers = new Map<string, ToolHandler>();
    for (const module of this.modules.values()) {
      if (module.status === 'ready') {
        for (const [name, handler] of module.getToolHandlers()) {
          handlers.set(name, handler);
        }
      }
    }
    return handlers;
  }

  /**
   * Returns module metadata when a tool EXISTS in a registered module that is
   * currently not `ready` (initializing / stopped / error), so HTTP callers can
   * return 503 MODULE_NOT_READY instead of a misleading 404 NOT_FOUND.
   */
  getUnavailableToolInfo(toolName: string): { moduleName: string; status: ModuleStatus } | null {
    for (const module of this.modules.values()) {
      if (module.status === 'ready') continue;
      const defs = module.getToolDefinitions();
      if (defs.some((d) => d.name === toolName)) {
        return { moduleName: module.name, status: module.status };
      }
    }
    return null;
  }

  getModule(name: string): IModule | undefined {
    return this.modules.get(name);
  }

  getAllToolDefinitions(): ToolDefinition[] {
    const definitions: ToolDefinition[] = [];
    for (const module of this.modules.values()) {
      if (module.status === 'ready') {
        definitions.push(...module.getToolDefinitions());
      }
    }
    return definitions;
  }

  getHealth(): Record<string, ModuleStatus> {
    const health: Record<string, ModuleStatus> = {};
    for (const [name, module] of this.modules) {
      health[name] = module.status;
    }
    return health;
  }

  getModuleHealth(): ModuleHealth[] {
    return Array.from(this.modules.entries()).map(([name, module]) => ({
      name,
      status: module.status,
    }));
  }

  getReadyCount(): number {
    return Array.from(this.modules.values()).filter(m => m.status === 'ready').length;
  }

  getTotalCount(): number {
    return this.modules.size;
  }

  isAllReady(): boolean {
    return Array.from(this.modules.values()).every(m => m.status === 'ready');
  }
}
