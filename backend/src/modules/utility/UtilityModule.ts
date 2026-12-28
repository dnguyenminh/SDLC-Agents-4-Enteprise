/**
 * Utility Module - agent_log (structured logging).
 * agent_log writes to pino logger with configurable level.
 */

import type { IModule, ModuleStatus } from '../../types/module.js';
import type { ToolHandler, ToolDefinition } from '../../types/tool.js';
import type { Logger } from 'pino';
import { withErrorHandling } from '../../tool-router/ToolHandlerDecorators.js';

/** Supported log levels for agent_log. */
type LogLevel = 'debug' | 'info' | 'warn' | 'error';
const VALID_LEVELS: LogLevel[] = ['debug', 'info', 'warn', 'error'];

export class UtilityModule implements IModule {
  readonly name = 'utility';
  private _status: ModuleStatus = 'initializing';
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger.child({ module: this.name });
  }

  get status(): ModuleStatus { return this._status; }

  async initialize(): Promise<void> {
    this.logger.info('Initializing utility module');
    this._status = 'ready';
  }

  async shutdown(): Promise<void> { this._status = 'stopped'; }

  getToolHandlers(): Map<string, ToolHandler> {
    const handlers = new Map<string, ToolHandler>();

    handlers.set('agent_log', withErrorHandling(this.logger, 'agent_log')(
      async (args) => {
      const message = String(args.message || '');
      if (!message) {
        return { content: [{ type: 'text', text: 'Missing required argument: message' }], isError: true };
      }
      const rawLevel = String(args.level || 'info').toLowerCase();
      const level: LogLevel = VALID_LEVELS.includes(rawLevel as LogLevel) ? (rawLevel as LogLevel) : 'info';
      const meta = args.meta && typeof args.meta === 'object' ? args.meta : {};
      this.logger[level]({ source: 'agent_log', ...meta }, message);
      return { content: [{ type: 'text', text: `[${level.toUpperCase()}] ${message}` }], isError: false };
    }));

    return handlers;
  }

  getToolDefinitions(): ToolDefinition[] {
    return [
      {
        name: 'agent_log',
        description: 'Write a structured log message at the specified level (debug/info/warn/error). Use for agent activity tracing.',
        inputSchema: {
          type: 'object',
          properties: {
            message: { type: 'string', description: 'Log message text' },
            level: { type: 'string', enum: ['debug', 'info', 'warn', 'error'], description: 'Log level (default: info)' },
            meta: { type: 'object', description: 'Optional additional structured metadata' },
          },
          required: ['message'],
        },
        category: 'utility',
      },
    ];
  }
}
