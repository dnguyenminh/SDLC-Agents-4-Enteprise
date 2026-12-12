/**
 * Global middleware stack for the Hono app.
 * Extracted from HttpRouteRegistrar.ts — the registration ORDER is load-bearing:
 * jwtAuthStrict, requireSa4eSession and requireMcpPermissionForMethod must all
 * be registered BEFORE the /api/mcp-servers routes are mounted.
 */

import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Logger } from 'pino';
import { createRequestLogger } from './middleware/request-logger.js';
import { rateLimiter } from './middleware/rate-limiter.js';
import { securityHeaders } from './middleware/security-headers.js';
import { apiKeyAuth } from './middleware/api-key-auth.js';
import { jwtAuth, jwtAuthStrict } from './middleware/jwt-auth.js';
import { requireSa4eSession } from './middleware/sa4e-session-guard.js';
import { requireMcpPermissionForMethod } from './middleware/sa4e-permission-guard.js';
import { engineProjectBinding } from './middleware/engine-project-binding.js';

/** Enforce login session for all /api/v1/* endpoints except login itself and enrichment (public for testing). */
const apiV1SessionGate: MiddlewareHandler = async (c, next) => {
  const path = c.req.path;
  if (path === '/api/v1/auth/login' || path.startsWith('/api/v1/auth/login/')) {
    return next();
  }
  // Allow public access to enrichment endpoints for SA4E-387 UAT
  if (path.startsWith('/api/v1/enrich')) {
    return next();
  }
  return jwtAuthStrict(c, next);
};

/** Security headers, body limit, request logging and the admin rate limits. */
function registerBaseMiddleware(app: Hono, logger: Logger): void {
  app.use('*', securityHeaders);
  // Exempt streaming ingest from body limit — it uses ReadableStream getReader() directly
  app.use('*', async (c, next) => {
    if (c.req.path === '/api/v1/pega/ingest-stream') return next();
    return bodyLimit({ maxSize: 100 * 1024 * 1024 })(c, next);
  });
  app.use('*', createRequestLogger(logger));
  app.use('/api/admin/*', rateLimiter);
  app.use('/api/admin/auth/login', rateLimiter);
}

/** API-key / JWT gates for the index, tags, MCP and /api/v1 route groups. */
function registerApiAuthMiddleware(app: Hono): void {
  app.use('/api/index/*', jwtAuth);
  app.use('/api/tags/*', apiKeyAuth);
  app.use('/mcp/*', apiKeyAuth);
  // SA4E-241 SEC-01: bind identity to the whole Pega route group (mounted at
  // /api/v1/pega/*). projectId is derived from the authenticated identity
  // (X-Project-Id / JWT pid), never from the request body (fail-closed).
  // Require login session for all Pega APIs except login itself.
  // Dev-friendly: use jwtAuth to allow anonymous when CODE_INTEL_REQUIRE_AUTH is false
  app.use('/api/v1/pega/*', jwtAuth);
  app.use('/api/v1/*', apiV1SessionGate);
  // SA4E-241 SEC-08: per-identity rate limit on the Pega group (defense-in-depth).
  app.use('/api/v1/pega/*', rateLimiter);
  // SA4E-411 (DEFECT-02 / SEC-12): strict auth on all 16K Engine v6 routes (never anonymous).
  app.use('/api/engine/*', jwtAuthStrict);
  // SA4E-411 SEC (IDOR fix): bind X-Project-Id to the JWT grant (SEC-03).
  app.use('/api/engine/*', engineProjectBinding());
  // SA4E-411 (12-Factor P0-3): the external agent-run trigger starts REAL runs —
  // an unauthenticated caller could spawn work at will, so it gets the SAME
  // strict gate + project binding as the engine group it mirrors.
  app.use('/api/agent-runs/*', jwtAuthStrict);
  app.use('/api/agent-runs/*', engineProjectBinding());
}

/** SA4E-445 SEC-01 / RES-03: the three guards of the /api/mcp-servers group. */
function registerMcpServerGuards(app: Hono): void {
  // SA4E-445 SEC-01 (HIGH-01): /api/mcp-servers/* writes stdio MCP server
  // configs that spawn child processes, so it is a critical function.
  // Both guards are required and are registered BEFORE the routes are mounted
  // (mountCoreRoutes runs after registerMiddleware):
  //   1. jwtAuthStrict — a signed token is mandatory (never anonymous);
  //   2. requireSa4eSession — the token must resolve to a live DB session.
  // requireSa4eSession is the effective check: it fails closed even when
  // CODE_INTEL_REQUIRE_AUTH is false.
  app.use('/api/mcp-servers/*', jwtAuthStrict);
  app.use('/api/mcp-servers/*', requireSa4eSession);
  // SA4E-445 RES-03: authentication is NOT authorization. A live session in a
  // group without MCP permissions (e.g. grp-viewer) must not be able to
  // manage MCP server configs — that is a process-execution primitive.
  //   read methods (GET)            -> MCP_ACCESS
  //   mutating methods (POST, ...)  -> MCP_MANAGE
  // The guard is registered AFTER requireSa4eSession and BEFORE the routes are
  // mounted (mountCoreRoutes runs after registerMiddleware).
  app.use('/api/mcp-servers/*', requireMcpPermissionForMethod);
}

/** Global middleware stack: security, logging, rate limits, auth gates. */
export function registerMiddleware(app: Hono, logger: Logger): void {
  registerBaseMiddleware(app, logger);
  registerApiAuthMiddleware(app);
  registerMcpServerGuards(app);
}
