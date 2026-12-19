/**
 * MCP tools endpoints — GET /mcp/tools/list, POST /mcp/tools/call
 * Implements: UC-2, UC-7, BR-6, BR-7, BR-8, BR-9, BR-11
 */

import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from 'zod';
import type { ToolRouter } from '../../tool-router/ToolRouter.js';
import type { Logger } from 'pino';
import { isApiKeyAuthEnabled, safeCompare } from '../middleware/api-key-auth.js';
import { verifyJwtToken } from '../middleware/jwt-auth.js';
import { allowUnauthenticatedTools, stripReservedKeys, stampUserId, verifyProjectBinding, stampProjectScope, type Args } from './tools-scope.js';
import { validateSession } from '../../admin/db/sessions.js';
import { getUserPermissions } from '../../admin/admin-db.js';

const ToolCallSchema = z.object({
  tool_name: z.string().min(1, 'Missing required field: tool_name'),
  arguments: z.record(z.string(), z.unknown()).default({}),
});

/** Resolve caller identity: { userId, apiKey: true } for API keys, { userId, apiKey:false } for valid admin sessions or JWTs, null otherwise (unauthenticated). */
async function resolveCallerIdentity(c: Context): Promise<{ userId: string; apiKey: boolean } | null> {
  const authHeader = c.req.header('Authorization') || '';
  const apiKeyHeader = c.req.header('X-API-Key') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  // API key mode: if enabled, only API key callers are accepted
  if (isApiKeyAuthEnabled()) {
    const envKey = process.env.CODE_INTEL_API_KEY || '';
    const provided = token || apiKeyHeader;
    if (!provided || !safeCompare(provided, envKey)) return null; // SEC-12: constant-time compare
    return { userId: 'api-key-user', apiKey: true };
  }

  // Session mode: accept admin session token or JWT
  if (token) {
    // Try admin session first
    const session = await validateSession(token);
    if (session) return { userId: session.userId, apiKey: false };
    // Try JWT
    const { valid, payload } = await verifyJwtToken(token);
    if (valid && payload?.sub) return { userId: String(payload.sub), apiKey: false };
  }

  return null;
}

export function createToolsRoute(router: ToolRouter, logger: Logger): Hono {
  const app = new Hono();

  // GET /mcp/tools/list — list available tool definitions (auth required, filtered by MCP_ACCESS roleData)
  app.get('/mcp/tools/list', async (c) => {
    try {
      const caller = await resolveCallerIdentity(c);
      if (!caller) {
        return c.json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }, 401);
      }

      let tools = router.listTools();

      // RBAC filter: if session user (not API key), apply MCP_ACCESS.toolAccess restrictions
      if (!caller.apiKey && caller.userId !== 'api-key-user') {
        try {
          const permissions = await getUserPermissions(caller.userId);
          const mcpAccess = permissions.find((p: any) => p.permissionId === 'MCP_ACCESS');
          if (!mcpAccess) {
            // No MCP_ACCESS permission → return empty list
            return c.json({ tools: [] });
          }
          // Apply per-server/per-tool filter from roleData.toolAccess
          const toolAccess = (mcpAccess.roleData as any)?.toolAccess as Record<string, { enabled?: boolean; tools?: Record<string, boolean> }> | undefined;
          if (toolAccess && Object.keys(toolAccess).length > 0) {
            tools = tools.filter(t => {
              for (const [, srvAccess] of Object.entries(toolAccess)) {
                if (srvAccess.enabled === false) continue;
                const toolPerms = srvAccess.tools || {};
                if (Object.keys(toolPerms).length === 0) return true;
                if (toolPerms[t.name] !== false) return true;
              }
              return false;
            });
          }
        } catch (err) {
          logger.warn({ err, userId: caller.userId }, '[tools/list] RBAC check failed — returning empty list');
          return c.json({ tools: [] });
        }
      }

      return c.json({ tools });
    } catch (e) {
      logger.error({ err: e }, '[tools/list] Failed to list tools');
      return c.json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to list tools' } }, 500);
    }
  });

  // POST /mcp/tools/call — execute an MCP tool
  app.post('/mcp/tools/call', async (c) => {
    // SEC-12: require an authenticated principal (unless the explicit dev flag is set).
    const caller = await resolveCallerIdentity(c);
    if (!caller && !allowUnauthenticatedTools(logger)) {
      return c.json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }, 401);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: { code: 'INVALID_REQUEST', message: 'Invalid JSON body' } }, 400);
    }

    const parsed = ToolCallSchema.safeParse(body);
    if (!parsed.success) {
      const message = parsed.error.issues.map(i => i.message).join('; ');
      return c.json({ error: { code: 'INVALID_REQUEST', message } }, 400);
    }

    const { tool_name, arguments: args } = parsed.data;

    // SEC-02: strip client-supplied reserved keys UNCONDITIONALLY, then stamp trusted values.
    // SA4E-461 FIX-461-02: deep strip (every nesting level) + SCOPE_INJECTION_STRIPPED log.
    stripReservedKeys(args as Args, logger, tool_name);
    stampUserId(c, caller, args as Args, logger);

    // SEC-03: bind requested tenant to the authenticated principal's grant.
    const requestedProject = c.req.header('X-Project-Id') || c.req.header('x-project-id');
    const bindingError = await verifyProjectBinding(c, requestedProject, logger);
    if (bindingError) {
      return c.json({ error: { code: 'FORBIDDEN', message: bindingError } }, 403);
    }
    const scopeError = stampProjectScope(c, args as Args, logger);
    if (scopeError) return c.json({ error: { code: 'FORBIDDEN', message: scopeError } }, 403);

    // Check if tool exists
    const tools = router.listTools();
    if (!tools.some(t => t.name === tool_name)) {
      return c.json({ error: { code: 'TOOL_NOT_FOUND', message: `Tool '${tool_name}' not found` } }, 404);
    }

    let result: unknown;
    try {
      result = await router.route({ tool_name, arguments: args });
    } catch (err) {
      logger.error({ err, tool_name }, 'Tool call failed');
      return c.json({ error: { code: 'EXECUTION_ERROR', message: (err as Error).message } }, 500);
    }
    return c.json(result, 200);
  });

  return app;
}

