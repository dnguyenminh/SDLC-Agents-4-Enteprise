/**
 * SA4E-479 FEAT-003 — auth guard of the Migrations routes (TDD 4 checks 1-3, 11).
 * Every route: Bearer session (`ctx.requireAuth`) then `RBAC_MANAGE` (`ctx.requirePermission`).
 * Mutating routes additionally require the custom action header, a matching `Origin` (when
 * present) and refuse admin impersonation, so the audited actor is always the real admin.
 */
import type { AdminContext } from './context.js';
import { errorResponse } from './migrations-errors.js';

/** Custom header required on every mutating route (TDD D10). */
export const ADMIN_ACTION_HEADER = 'x-sa4e-admin-action';
/** The only accepted value of the action header. */
export const ADMIN_ACTION_VALUE = 'migrations';
/** The permission every console route requires (FSD section 6). */
export const CONSOLE_PERMISSION = 'RBAC_MANAGE';

/** The authenticated console user as the guard chain sees it. */
export interface ConsoleUser {
  readonly userId: string;
  readonly username: string;
  readonly ip: string;
  readonly impersonating: boolean;
}

/** Auth result: the user, or the refusal Response to return as-is. */
export type AuthResult = { user: ConsoleUser } | Response;

/** Read the client IP for the audit entry (first XFF hop, else the direct peer). */
export function clientIp(c: { req: { header(name: string): string | undefined } }): string {
  const xff = c.req.header('x-forwarded-for');
  if (xff) return xff.split(',')[0]?.trim() || 'local';
  return c.req.header('x-real-ip') || 'local';
}

/** The audit actor of a console user (MigrationAudit's `AuditActor` shape). */
export function auditActorOf(user: ConsoleUser): { userId: string; username: string; ip: string } {
  return { userId: user.userId, username: user.username, ip: user.ip };
}

/**
 * Checks 1-2: authenticated + RBAC_MANAGE. The foundation's 401/403 bodies are replaced by the
 * FSD error contract `{error, message, details}` with the documented codes.
 */
export async function requireConsoleAdmin(ctx: AdminContext, c: any): Promise<AuthResult> {
  const user = await ctx.requireAuth(c);
  if (user instanceof Response) return errorResponse('UNAUTHENTICATED', 'authentication required', 401);
  const perm = await ctx.requirePermission(c, user.userId, CONSOLE_PERMISSION);
  if (perm instanceof Response) return errorResponse('FORBIDDEN', `missing permission ${CONSOLE_PERMISSION}`, 403);
  return {
    user: {
      userId: user.userId, username: user.username ?? user.userId,
      ip: clientIp(c), impersonating: user.impersonating === true,
    },
  };
}

/** Does the request carry no Origin, or an Origin equal to the request host? (TDD D10) */
export function originAllowed(c: { req: { header(name: string): string | undefined; url: string } }): boolean {
  const origin = c.req.header('Origin'); // Hono header lookup is case-insensitive
  if (!origin) return true; // Bearer-header clients send no Origin; the header auth already ran
  try {
    const host = c.req.header('Host') || new URL(c.req.url).host;
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * Check 3 (+ impersonation refusal): the action header, the Origin and the impersonation state.
 * @returns the refusal Response, or null when the mutating request is allowed to proceed
 */
export function mutationGuard(c: any, user: ConsoleUser): Response | null {
  if (c.req.header(ADMIN_ACTION_HEADER) !== ADMIN_ACTION_VALUE) {
    return errorResponse('CSRF_CHECK_FAILED', `missing ${ADMIN_ACTION_HEADER}: ${ADMIN_ACTION_VALUE} header`, 403);
  }
  if (!originAllowed(c)) {
    return errorResponse('CSRF_CHECK_FAILED', 'Origin does not match the request host', 403);
  }
  if (user.impersonating) {
    return errorResponse('IMPERSONATION_NOT_ALLOWED', 'migrations cannot be run while impersonating', 403);
  }
  return null;
}