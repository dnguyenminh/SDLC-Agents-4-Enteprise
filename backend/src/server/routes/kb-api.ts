/**
 * KB REST API Routes — SA4E-30
 * Replaces MCP tool interface with standard REST endpoints.
 * All routes require JWT auth via jwtAuth middleware.
 */

import { Hono, type Context } from 'hono';
import type { Logger } from 'pino';
import type { ModuleRegistry } from '../../modules/ModuleRegistry.js';
import { jwtAuth } from '../middleware/jwt-auth.js';
import { resolveCoreToolNames } from '../../config/CoreTools.js';
import { resolveLegacyPinDeps, tryPinnedLegacySearch, type LegacyPinDeps } from '../../engine/api/legacy-pin-guard.js';
import { stripReservedKeys, type Args } from './tools-scope.js';

type KBEnv = { Variables: { projectContext: any } };

async function handleLegacyOrPinnedSearch(
  c: Context<KBEnv>, registry: ModuleRegistry, logger: Logger,
  toolName: 'code_search' | 'get_curated_context', label: string, engineDeps?: LegacyPinDeps,
): Promise<Response> {
  const ctx = c.get('projectContext');
  const body = await c.req.json() as Record<string, unknown>;
  try {
    const { db, workspaceRoot } = resolveLegacyPinDeps(registry, engineDeps);
    const pinned = await tryPinnedLegacySearch(c, db, body, workspaceRoot);
    if (pinned.mode === 'handled') return pinned.response;
    const handler = registry.getToolHandlers().get(toolName);
    if (!handler) return c.json({ data: null, error: { code: 'NOT_FOUND', message: 'Not available' } }, 404);
    return c.json({ data: await handler(stampScope(body, ctx)), error: null });
  } catch (e: any) {
    logger.error({ err: e }, `${label} failed`);
    return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: e.message } }, 500);
  }
}

export function createKbApiRoutes(registry: ModuleRegistry, logger: Logger, engineDeps?: LegacyPinDeps): Hono<KBEnv> {
  const api = new Hono<KBEnv>();
  api.use('*', jwtAuth);

  api.post('/memory/search', async (c) => {
    const ctx = c.get('projectContext');
    const body = await c.req.json();
    const handler = registry.getToolHandlers().get('mem_search');
    if (!handler) return c.json({ data: null, error: { code: 'NOT_FOUND', message: 'Not available' } }, 404);
    try {
      const result = await handler({ ...body, _projectContext: ctx });
      return c.json({ data: result, error: null });
    } catch (e: any) {
      logger.error({ err: e }, 'memory/search failed');
      return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: e.message } }, 500);
    }
  });

  api.post('/memory/ingest', async (c) => {
    const ctx = c.get('projectContext');
    const body = await c.req.json();
    const handler = registry.getToolHandlers().get('mem_ingest');
    if (!handler) return c.json({ data: null, error: { code: 'NOT_FOUND', message: 'Not available' } }, 404);
    try {
      const result = await handler({ ...body, _projectContext: ctx });
      return c.json({ data: result, error: null }, 201);
    } catch (e: any) {
      logger.error({ err: e }, 'memory/ingest failed');
      return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: e.message } }, 500);
    }
  });

  api.post('/memory/ingest-file', async (c) => {
    const ctx = c.get('projectContext');
    const body = await c.req.json();
    const handler = registry.getToolHandlers().get('mem_ingest_file');
    if (!handler) return c.json({ data: null, error: { code: 'NOT_FOUND', message: 'Not available' } }, 404);
    try {
      const result = await handler({ ...body, _projectContext: ctx });
      return c.json({ data: result, error: null }, 201);
    } catch (e: any) {
      logger.error({ err: e }, 'memory/ingest-file failed');
      return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: e.message } }, 500);
    }
  });

  api.post('/code/search', (c) =>
    handleLegacyOrPinnedSearch(c, registry, logger, 'code_search', 'code/search', engineDeps));

  api.post('/context/curated', (c) =>
    handleLegacyOrPinnedSearch(c, registry, logger, 'get_curated_context', 'context/curated', engineDeps));

  api.get('/admin/status', async (c) => {
    const handler = registry.getToolHandlers().get('orchestration_status');
    if (!handler) return c.json({ data: { status: 'healthy' }, error: null });
    try {
      const result = await handler({});
      return c.json({ data: result, error: null });
    } catch (e: any) {
      return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: e.message } }, 500);
    }
  });

  api.post('/admin/migrate-scope', async (c) => {
    const body = await c.req.json();
    if (!body.mapping || typeof body.mapping !== 'object') {
      return c.json({ data: null, error: { code: 'INVALID_REQUEST', message: 'mapping required' } }, 400);
    }
    const memModule = registry.getModule('memory') as any;
    if (!memModule?.migrateScopes) {
      return c.json({ data: null, error: { code: 'NOT_FOUND', message: 'Migration not available' } }, 404);
    }
    try {
      const result = await memModule.migrateScopes(body.mapping, body.dry_run ?? false);
      return c.json({ data: result, error: null });
    } catch (e: any) {
      logger.error({ err: e }, 'admin/migrate-scope failed');
      return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: e.message } }, 500);
    }
  });

  return api;
}


/** SA4E-30: REST endpoint for tools listing + generic tool execution. */
export function createToolsApiRoutes(registry: ModuleRegistry, logger: Logger): Hono<KBEnv> {
  const api = new Hono<KBEnv>();
  api.use('*', jwtAuth);

  // GET /api/tools — list ONLY CORE tools (tiered visibility, BR-01/BR-06)
  // Non-core tools are discovered via find_tools + execute_dynamic_tool
  api.get('/', (c) => {
    const coreNames = resolveCoreToolNames(logger);
    const allTools = registry.getAllToolDefinitions();
    const filtered = allTools.filter(t => coreNames.has(t.name));
    return c.json({ tools: filtered.map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) });
  });

  // POST /api/tools/find — semantic tool search
  api.post('/find', async (c) => {
    const body = await c.req.json();
    const handler = registry.getToolHandlers().get('find_tools');
    if (!handler) return c.json({ data: null, error: { code: 'NOT_FOUND', message: 'find_tools not available' } }, 404);
    try {
      const result = await handler(body);
      return c.json({ data: result, error: null });
    } catch (e: any) {
      logger.error({ err: e }, 'tools/find failed');
      return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: e.message } }, 500);
    }
  });

  // POST /api/tools/execute — generic tool execution (replaces /mcp/tools/call)
  api.post('/execute', async (c) => {
    const ctx = c.get('projectContext');
    const body = await c.req.json();
    const toolName = body.tool_name || body.toolName;
    const args = body.arguments || {};
    if (!toolName) return c.json({ data: null, error: { code: 'INVALID_REQUEST', message: 'tool_name required' } }, 400);
    const handler = registry.getToolHandlers().get(toolName);
    if (!handler) {
      const unavailable = typeof (registry as { getUnavailableToolInfo?: (n: string) => { moduleName: string; status: string } | null }).getUnavailableToolInfo === 'function'
        ? (registry as { getUnavailableToolInfo: (n: string) => { moduleName: string; status: string } | null }).getUnavailableToolInfo(toolName)
        : null;
      if (unavailable) {
        logger.warn({ tool: toolName, module: unavailable.moduleName, status: unavailable.status }, 'tools/execute rejected: owning module not ready');
        return c.json({
          data: null,
          error: {
            code: 'MODULE_NOT_READY',
            message: `Tool ${toolName} unavailable: module '${unavailable.moduleName}' status is '${unavailable.status}'`,
          },
        }, 503);
      }
      return c.json({ data: null, error: { code: 'NOT_FOUND', message: `Tool ${toolName} not found` } }, 404);
    }
    try {
      // SA4E-461 FIX-461-08 (SEC-461-13): deep-strip reserved scope keys at EVERY
      // nesting level BEFORE stamping trusted ones — same strip-before-stamp
      // contract as the other two transports (tools.ts:121, mcpServer.ts:79).
      stripReservedKeys(args as Args, logger, toolName);
      const result = await handler(stampScope(args, ctx));
      return c.json({ data: result, error: null });
    } catch (e: any) {
      logger.error({ err: e, tool: toolName }, 'tools/execute failed');
      return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: e.message } }, 500);
    }
  });

  return api;
}

/**
 * Stamp trusted tenant scope onto tool arguments (SA4E-41).
 *
 * Code-intel tools and QueryLayer scope filters read the canonical `__projectId`
 * (and `__userId`) keys and are fail-closed when they are absent — which
 * previously made scoped reads like code_search return "No results found".
 * Stamping only `_projectContext` (the memory-decorator form) was insufficient.
 *
 * SEC-02: client-supplied reserved keys are stripped first so callers can never
 * spoof a tenant; trusted values from the authenticated projectContext win.
 */
function stampScope(
  args: Record<string, unknown>,
  ctx: { projectId?: string; userId?: string; workspaceId?: string } | undefined,
): Record<string, unknown> {
  const clean = { ...args };
  delete clean.__projectId;
  delete clean.__userId;
  delete clean.__workspaceRoot;
  if (!ctx) return clean;
  clean._projectContext = ctx;
  if (ctx.projectId) clean.__projectId = ctx.projectId;
  if (ctx.userId) clean.__userId = ctx.userId;
  if (ctx.workspaceId) clean.__workspaceRoot = ctx.workspaceId;
  return clean;
}
