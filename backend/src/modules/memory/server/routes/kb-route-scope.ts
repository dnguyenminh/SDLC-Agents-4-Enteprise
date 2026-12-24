/**
 * The shared scope helpers of the H6 KB routes (SA4E-460).
 *
 * The routes are JWT-protected and PROJECT-SCOPED: a query parameter can
 * never widen the scope of the authenticated caller, so no cross-project row
 * can leak through the chunk, the quarantine or the audit surface.
 */
import type { Context } from 'hono';
import pino from 'pino';
import { getUserPermissions } from '../../../../admin/db/groups.js';
const logger = pino({ name: 'kb-route-scope' });

/** The Hono environment of the routes (the JWT binds the project context). */
export type KbChunkEnv = { Variables: { projectContext: any } };

/** The resolved scope of a request. */
export type ScopeResult =
  | { ok: true; projectId: string; userId: string }
  | { ok: false; status: 403; code: string; message: string };

/** The scope of the caller — fail closed when the project is unknown. */
export function resolveProjectScope(c: Context<KbChunkEnv>, requested?: string): ScopeResult {
  const ctx = c.get('projectContext');
  const projectId = String(ctx?.projectId ?? '').trim();
  const userId = String(ctx?.userId ?? '').trim();
  if (!projectId) {
    return { ok: false, status: 403, code: 'KB_PROJECT_SCOPE_REQUIRED', message: 'The project scope is required.' };
  }
  const asked = (requested ?? '').trim();
  if (asked && asked !== projectId) {
    return { ok: false, status: 403, code: 'KB_PROJECT_SCOPE_MISMATCH', message: 'The requested project does not match the authenticated project.' };
  }
  return { ok: true, projectId, userId };
}

/** Does the caller hold the `KB_PROMOTE` permission? (fail closed) */
export async function hasKbPromote(userId: string): Promise<boolean> {
  if (!userId) return false;
  try {
    const perms = await getUserPermissions(userId);
    return perms.some((entry) => entry.permissionId === 'KB_PROMOTE');
  } catch (err) {
    logger.warn({ err, userId }, '[kb-route-scope] permission lookup failed — KB_PROMOTE denied (fail closed)');
    return false;
  }
}

/** The bounded value of a numeric query parameter. */
export function boundedNumber(raw: string | undefined, fallback: number, max: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(Math.floor(parsed), max);
}
