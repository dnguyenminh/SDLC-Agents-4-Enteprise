/**
 * Hono app assembly: middleware stack, route mounting, MCP transport.
 * Extracted from HttpServer.ts. DIP: ToolRouter and McpConfigService are
 * injected via HttpServerOptions; production defaults are created internally.
 * Implements: UC-2, UC-7, BR-35, BR-37
 *
 * The middleware stack lives in ./HttpRouteRegistrar-middleware.ts and the route
 * groups in ./HttpRouteRegistrar-routes.ts (BR-18 SRP split, no behaviour change).
 */

import { Hono } from 'hono';
import type { Logger } from 'pino';
import type { ModuleRegistry } from '../modules/ModuleRegistry.js';
import type { McpConfigService } from '../modules/orchestration/McpConfigService.js';
import type { EngineRouteDeps } from './routes/engine-routes.js';
import { ToolRouter } from '../tool-router/ToolRouter.js';
import { createErrorHandler } from './middleware/error-handler.js';
import { registerMiddleware } from './HttpRouteRegistrar-middleware.js';
import { mountApiRoutes, mountCoreRoutes } from './HttpRouteRegistrar-routes.js';
import { mountMcpEndpoint } from './mcp-endpoint.js';

export interface HttpServerOptions {
  port: number;
  host: string;
  logger: Logger;
  registry: ModuleRegistry;
  version: string;
  /** DIP: optionally inject a pre-built ToolRouter (useful for testing). Defaults to new ToolRouter(registry). */
  toolRouter?: ToolRouter;
  /** DIP: optionally inject a pre-built McpConfigService. Defaults to new McpConfigService(workspace, dataDir). */
  mcpConfigService?: McpConfigService;
  /** DIP: optional deps for Engine v6 routes (/api/engine/*). */
  engineDeps?: EngineRouteDeps;
}

/** Build the fully-configured Hono app (middleware + routes + MCP endpoint). */
export function createConfiguredApp(options: HttpServerOptions): Hono {
  const logger = options.logger;
  const app = new Hono();
  // DIP: use injected ToolRouter or create default
  const toolRouter = options.toolRouter ?? new ToolRouter(options.registry, logger);

  registerMiddleware(app, logger);
  app.onError(createErrorHandler(logger));

  mountCoreRoutes(app, options, toolRouter);
  mountApiRoutes(app, options);
  mountMcpEndpoint(app, options);

  return app;
}
