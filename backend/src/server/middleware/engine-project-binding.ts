/**
 * SA4E-411 SEC (DEFECT-02) — bind `X-Project-Id` to the JWT grant for the
 * 16K Engine v6 routes.
 *
 * `jwtAuthStrict` trusts the client-controlled `X-Project-Id` header without
 * checking it against the token's project grant, so a valid principal of
 * project A could read/write project B by sending `X-Project-Id: <B>`
 * (cross-tenant IDOR). This middleware applies the SAME SEC-03 binding that
 * `/mcp/tools/call` and the index routes already enforce.
 */
import type { Context, MiddlewareHandler } from 'hono';
import pino, { type Logger } from 'pino';
import { verifyProjectBinding } from '../routes/tools-scope.js';

const defaultLogger = pino({ name: 'engine-project-binding' });

/** Resolve the project context of one engine request (already authenticated). */
function projectIdOf(c: Context): string | undefined {
  return (c.get('projectContext' as never) as { projectId?: string } | undefined)?.projectId
    ?? c.req.header('X-Project-Id')
    ?? undefined;
}

/** Build the engine project-binding middleware (SEC-03 / IDOR fix). */
export function engineProjectBinding(logger: Logger = defaultLogger): MiddlewareHandler {
  return async (c, next) => {
    const error = await verifyProjectBinding(c, projectIdOf(c), logger);
    if (error) return c.json({ data: null, error: { code: 'PROJECT_FORBIDDEN', message: error } }, 403);
    return next();
  };
}