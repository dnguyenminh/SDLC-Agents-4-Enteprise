/**
 * Trusted scope stamping for POST /mcp/tools/call (SEC-02, SEC-03, SEC-12).
 * Identity comes ONLY from an authenticated principal; project/workspace scope
 * headers are accepted only after authentication (or the explicit dev flag).
 */
import type { Context } from 'hono';
import type { Logger } from 'pino';
import { isApiKeyAuthEnabled } from '../middleware/api-key-auth.js';
import { verifyJwtToken, allowedProjectsFromClaims } from '../middleware/jwt-auth.js';
import { WorkspaceAllowlist } from '../../shared/workspace-allowlist.js';

/** SA4E-41 SEC-02: server-controlled scope keys clients must NEVER supply. */
const RESERVED_SCOPE_KEYS = ['__projectId', '__userId', '__workspaceRoot'] as const;

export type Args = Record<string, unknown>;
export interface Caller { userId: string; apiKey: boolean }

/**
 * SEC-12: explicit dev/test opt-in to accept unauthenticated tool calls.
 * Evaluated per request; off by default (fail-closed) and ignored when NODE_ENV=production.
 */
export function allowUnauthenticatedTools(logger?: Logger): boolean {
  if (process.env.CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS !== 'true') return false;
  // SEC-12: never honoured in production, even if the env var is set by mistake.
  if (process.env.NODE_ENV === 'production') {
    logger?.warn('CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS ignored because NODE_ENV=production');
    return false;
  }
  return true;
}

/** SEC-02: drop any client-supplied reserved scope keys before we stamp trusted ones. */
export function stripReservedKeys(args: Args): void {
  for (const key of RESERVED_SCOPE_KEYS) delete args[key];
}

/**
 * Stamp the trusted user identity (never from client args). Header identity is
 * honoured only under the explicit unauthenticated dev flag (logged as warning).
 */
export function stampUserId(c: Context, caller: Caller | null, args: Args, logger: Logger): void {
  if (caller) { args.__userId = caller.userId; return; }
  if (!allowUnauthenticatedTools(logger)) return;
  const userId = c.req.header('X-User-Id');
  if (userId) {
    logger.warn({ userId }, 'X-User-Id used under CODE_INTEL_ALLOW_UNAUTHENTICATED_TOOLS — identity unverified');
    args.__userId = userId;
  }
}

/**
 * SEC-03: bind X-Project-Id to the authenticated principal. A valid JWT with a
 * project grant must contain the requested project, else reject (403).
 */
export async function verifyProjectBinding(c: Context, projectId: string | undefined, logger: Logger): Promise<string | null> {
  const authHeader = c.req.header('Authorization');
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return null;
  const { valid, payload } = await verifyJwtToken(token);
  if (!valid || !payload) return null; // opaque/admin-session token → no per-tenant grant
  const granted = allowedProjectsFromClaims(payload);
  if (granted.length === 0) return null;
  if (projectId && !granted.includes(projectId)) {
    logger.warn({ projectId, granted, sub: payload.sub }, 'SEC-03: X-Project-Id outside principal grant — rejected');
    return `X-Project-Id '${projectId}' is not permitted for this principal`;
  }
  return null;
}

/**
 * Stamp project + workspace scope from headers (caller is already authenticated).
 * SEC-12: X-Workspace-Root must be inside the configured allowlist when one exists.
 * @returns an error message when the workspace root is rejected, else null.
 */
export function stampProjectScope(c: Context, args: Args, logger: Logger): string | null {
  const projectId = c.req.header('X-Project-Id');
  if (projectId) args.__projectId = projectId;
  else if (!isApiKeyAuthEnabled()) logger.warn('No X-Project-Id header — code-intel reads will be fail-closed (empty)');
  const workspaceRoot = c.req.header('X-Workspace-Root');
  if (!workspaceRoot) return null;
  const allowlist = WorkspaceAllowlist.load(process.cwd(), logger);
  if (!allowlist.isLegacyMode() && !allowlist.contains(workspaceRoot)) {
    logger.warn({ workspaceRoot }, 'SEC-12: X-Workspace-Root outside allowlist — rejected');
    return 'X-Workspace-Root is not in the configured workspace allowlist';
  }
  args.__workspaceRoot = workspaceRoot;
  return null;
}

