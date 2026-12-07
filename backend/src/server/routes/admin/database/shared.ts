/**
 * Shared schema + helpers for admin database routes.
 * Extracted from server/routes/admin/database.ts (BR-18) — no behavior change.
 */

import { z } from 'zod';
import { validateExternalHostResolved } from '../../../middleware/url-validator.js';

export const connectionSchema = z.object({
  engine: z.enum(['postgresql', 'mysql']),
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  username: z.string().min(1),
  password: z.string().default(''),
  database: z.string().min(1),
  ssl: z.boolean().default(false),
  /** Dev-only opt-in: permit loopback DB host (ignored when NODE_ENV=production). */
  allowLocalhost: z.boolean().default(false),
});

/** Resolve active engine name from per-engine `active` flag (source of truth), falling back to `activeEngine`. */
export function resolveActiveEngineName(config: { activeEngine?: string; engines?: Record<string, { active?: boolean }> }): string {
  const engines = config.engines || {};
  for (const e of ['postgresql', 'mysql', 'sqlite']) {
    if (engines[e] && engines[e].active === true) return e;
  }
  return config.activeEngine || 'sqlite';
}

/** SEC-13: generic client-facing messages — details go to server logs only. */
export const GENERIC_HOST_ERROR = { success: false, error: { code: 'HOST_NOT_ALLOWED', message: 'Host is not allowed' } } as const;
export const GENERIC_CONN_ERROR = { success: false, error: { code: 'CONN_ERROR', message: 'Connection failed' } } as const;

/** Loopback names/IPs that the dev-only opt-in may allow (nothing else internal is ever allowed). */
const LOOPBACK_DB_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * SEC-13: SSRF guard for the DB host taken from the request body.
 * @param host - DB host from request body
 * @param allowLocalhost - explicit dev opt-in; honoured ONLY for exact loopback hosts and never in production,
 *   so a forged flag cannot be used to reach other internal addresses or to bypass the guard on Prod.
 */
export async function isAllowedDbHost(host: string, allowLocalhost = false): Promise<boolean> {
  const isProd = process.env.NODE_ENV === 'production';
  if (allowLocalhost && !isProd && LOOPBACK_DB_HOSTS.has((host ?? '').trim().toLowerCase())) return true;
  return (await validateExternalHostResolved(host)).valid; // resolves A+AAAA, rejects if any IP is internal
}
/**
 * Shared switch body schema: sqlite (or missing engine) carries no connection fields;
 * postgresql/mysql must satisfy connectionSchema.
 */
export const switchSchema = z.union([
  z.object({ engine: z.literal('sqlite').optional() }).passthrough(),
  connectionSchema,
]);

