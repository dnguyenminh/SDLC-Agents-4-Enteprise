/**
 * sa4e-session-guard.ts — Fail-closed session guard for privileged route groups.
 * SA4E-445 SEC-01 (HIGH-01).
 *
 * Reuses the SA4E-215 guard unchanged: the Bearer token must resolve to a
 * live, DB-backed session row. There is no anonymous path — a missing, expired
 * or unknown session always yields 401. This is the control that keeps the
 * MCP server configuration API away from any local process that does not hold
 * a session credential.
 */

import type { MiddlewareHandler } from 'hono';
import { requireSa4eUser } from '../routes/sa4e-215/guard.js';

/** 401 body used when the session cannot be validated. */
export function sa4eUnauthorized(c: Parameters<MiddlewareHandler>[0]): Response {
  return c.json({ success: false, error: { code: 'ERR_002', message: 'Unauthorized' } }, 401);
}

/** Require a live session before the protected route handler runs. */
export const requireSa4eSession: MiddlewareHandler = async (c, next) => {
  try {
    const result = await requireSa4eUser(c);
    if (result instanceof Response) return result;
    return next();
  } catch {
    // A DB/session lookup failure must fail closed, never open.
    return sa4eUnauthorized(c);
  }
};
