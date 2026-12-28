/**
 * MCP tools endpoints — GET /mcp/tools/list, POST /mcp/tools/call
 * SA4E-483: Centralized ToolPolicyEnforcer + fail-closed ToolOutputMasker + SEC-483-01/04.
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
import { getSharedToolPolicyStore, type ToolPolicyStore } from '../tool-policy/ToolPolicyStore.js';
import {
  enforceToolAccessAndPolicy,
  getCallerToolAccess,
  isAllowedByToolAccess,
  resolveServerId,
  type PermissionLookup,
} from '../tool-policy/ToolPolicyEnforcer.js';
import { applyOutputMasking, MaskingGateError } from '../tool-policy/ToolOutputMasker.js';

const ToolCallSchema = z.object({
  tool_name: z.string().min(1, 'Missing required field: tool_name'),
  arguments: z.record(z.string(), z.unknown()).default({}),
});

export interface ToolsRouteOptions {
  policyStore?: ToolPolicyStore;
  getOwningServer?: (toolName: string) => string | undefined;
  /** Optional provider for live proxied tools from integrated/custom MCP servers. */
  getProxiedTools?: () => Array<{ name: string; description?: string; category?: string; inputSchema?: Record<string, unknown> }>;
  getPermissions?: PermissionLookup;
}

async function resolveCallerIdentity(c: Context): Promise<{ userId: string; apiKey: boolean } | null> {
  const authHeader = c.req.header('Authorization') || '';
  const apiKeyHeader = c.req.header('X-API-Key') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (isApiKeyAuthEnabled()) {
    const envKey = process.env.CODE_INTEL_API_KEY || '';
    const provided = token || apiKeyHeader;
    if (!provided || !safeCompare(provided, envKey)) return null;
    return { userId: 'api-key-user', apiKey: true };
  }
  if (token) {
    const session = await validateSession(token);
    if (session) return { userId: session.userId, apiKey: false };
    const { valid, payload } = await verifyJwtToken(token);
    if (valid && payload?.sub) return { userId: String(payload.sub), apiKey: false };
  }
  return null;
}

export function createToolsRoute(router: ToolRouter, logger: Logger, opts?: ToolsRouteOptions): Hono {
  const app = new Hono();
  const policyStore = opts?.policyStore ?? getSharedToolPolicyStore();
  const getPermissions: PermissionLookup = opts?.getPermissions ?? (async (uid) => (await getUserPermissions(uid)) as Array<{ permissionId: string; roleData?: unknown }>);
  const getOwningServer = opts?.getOwningServer;
  const getProxiedTools = opts?.getProxiedTools;

  // GET /mcp/tools/list — return backend + proxied custom MCP tools filtered by RBAC + visibility
  app.get('/mcp/tools/list', async (c) => {
    try {
      const caller = await resolveCallerIdentity(c);
      if (!caller) return c.json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } }, 401);

      let access;
      try {
        access = await getCallerToolAccess(caller, getPermissions);
      } catch (err) {
        logger.warn({ err, userId: caller.userId }, '[tools/list] RBAC check failed — returning empty list');
        return c.json({ tools: [] });
      }
      if (!access.hasAccess) return c.json({ tools: [] });

      // SEC-483-04: `?includeHidden=true` strictly gated by MCP_MANAGE permission (no API-key header bypass).
      const wantHidden = c.req.query('includeHidden') === 'true';
      const allowHidden = wantHidden && access.canManage;

      const merged: Array<{ tool: { name: string; category?: string; [k: string]: unknown }; source: 'backend' | 'mcp-proxied' }> = [];
      const seen = new Set<string>();
      for (const tool of router.listTools()) {
        if (seen.has(tool.name)) continue;
        seen.add(tool.name);
        merged.push({ tool: tool as unknown as { name: string; category?: string; [k: string]: unknown }, source: 'backend' });
      }
      if (getProxiedTools) {
        for (const tool of getProxiedTools()) {
          if (!tool?.name || seen.has(tool.name)) continue;
          seen.add(tool.name);
          merged.push({ tool, source: 'mcp-proxied' });
        }
      }

      const out: Array<Record<string, unknown>> = [];
      for (const { tool, source } of merged) {
        const serverId = resolveServerId(tool.name, tool.category, getOwningServer);
        if (!isAllowedByToolAccess(access.toolAccess, serverId, tool.name)) continue;
        let policy;
        try {
          policy = await policyStore.getEffectivePolicy(serverId, tool.name);
        } catch (err) {
          logger.warn({ err, serverId, tool: tool.name }, '[tools/list] Policy lookup failed — omitting tool (fail-closed)');
          continue;
        }
        if (policy.visibility === 'hidden' && !allowHidden) continue;
        out.push({
          ...tool,
          serverId,
          source,
          _policy: {
            visibility: policy.visibility,
            outputMasking: policy.outputMasking,
            requireApproval: policy.requireApproval,
          },
        });
      }
      return c.json({ tools: out });
    } catch (e) {
      logger.error({ err: e }, '[tools/list] Failed to list tools');
      return c.json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to list tools' } }, 500);
    }
  });

  // POST /mcp/tools/call — enforce visibility + RBAC + fail-closed output masking
  app.post('/mcp/tools/call', async (c) => {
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
      return c.json({ error: { code: 'INVALID_REQUEST', message: parsed.error.issues.map(i => i.message).join('; ') } }, 400);
    }
    const { tool_name, arguments: args } = parsed.data;
    stripReservedKeys(args as Args, logger, tool_name);
    stampUserId(c, caller, args as Args, logger);

    const requestedProject = c.req.header('X-Project-Id') || c.req.header('x-project-id');
    const bindingError = await verifyProjectBinding(c, requestedProject, logger);
    if (bindingError) return c.json({ error: { code: 'FORBIDDEN', message: bindingError } }, 403);
    const scopeError = stampProjectScope(c, args as Args, logger);
    if (scopeError) return c.json({ error: { code: 'FORBIDDEN', message: scopeError } }, 403);

    // SEC-483-10: verify MCP_ACCESS before tool existence/readiness checks (prevents probing oracle).
    if (caller) {
      let hasAccess = false;
      try {
        hasAccess = (await getCallerToolAccess(caller, getPermissions)).hasAccess;
      } catch {
        hasAccess = false;
      }
      if (!hasAccess) return c.json({ error: { code: 'FORBIDDEN', message: 'Access denied' } }, 403);
    }

    const tools = router.listTools();
    const targetTool = tools.find(t => t.name === tool_name);
    if (!targetTool) {
      const unavail = (router as { getUnavailableInfo?: (n: string) => unknown }).getUnavailableInfo?.(tool_name);
      if (unavail) return c.json({ error: { code: 'MODULE_NOT_READY', message: `Tool '${tool_name}' is not ready`, details: unavail } }, 503);
      return c.json({ error: { code: 'TOOL_NOT_FOUND', message: `Tool '${tool_name}' not found` } }, 404);
    }

    const serverId = resolveServerId(tool_name, targetTool.category, getOwningServer);
    const decision = await enforceToolAccessAndPolicy(serverId, tool_name, caller, policyStore, getPermissions, logger);
    if (!decision.allowed) {
      return c.json({ error: { code: 'FORBIDDEN', message: decision.reason || 'Access denied' } }, 403);
    }

    // SEC-483-01: enforce inner tool policy & masking when called via execute_dynamic_tool
    let maskingLevel = decision.policy?.outputMasking ?? 'none';
    if (tool_name === 'execute_dynamic_tool') {
      const innerName = String((args as Args).toolName || (args as Args).tool_name || '');
      if (!innerName) return c.json({ error: { code: 'INVALID_REQUEST', message: 'execute_dynamic_tool requires toolName' } }, 400);
      const innerDef = tools.find(t => t.name === innerName);
      const innerServerId = resolveServerId(innerName, innerDef?.category, getOwningServer);
      const innerCheck = await enforceToolAccessAndPolicy(innerServerId, innerName, caller, policyStore, getPermissions, logger);
      if (!innerCheck.allowed) {
        return c.json({ error: { code: 'FORBIDDEN', message: innerCheck.reason || 'Access denied' } }, 403);
      }
      maskingLevel = innerCheck.policy?.outputMasking === 'strict' || maskingLevel === 'strict'
        ? 'strict'
        : innerCheck.policy?.outputMasking === 'pii-secrets' || maskingLevel === 'pii-secrets'
          ? 'pii-secrets'
          : 'none';
    }

    let result: unknown;
    try {
      result = await router.route({ tool_name, arguments: args });
    } catch (err) {
      logger.error({ err, tool_name }, 'Tool call failed');
      return c.json({ error: { code: 'EXECUTION_ERROR', message: (err as Error).message } }, 500);
    }

    try {
      const masked = applyOutputMasking(result, maskingLevel);
      return c.json(masked, 200);
    } catch (err) {
      const msg = err instanceof MaskingGateError ? err.message : 'Output masking failed';
      logger.error({ err, tool_name, maskingLevel }, '[tools/call] Masking gate error (fail-closed)');
      return c.json({ error: { code: 'MASKING_ERROR', message: msg } }, 500);
    }
  });

  return app;
}
