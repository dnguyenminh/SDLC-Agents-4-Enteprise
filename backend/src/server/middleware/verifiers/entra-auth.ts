/**
 * Entra RS256 auth wiring helpers (SA4E-266).
 * Centralizes the SSO gate, env-based startup validation, token-type detection
 * and the fail-closed verification handler so jwt-auth.ts stays focused on
 * the request lifecycle.
 */

import type { Context, Next } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { createProjectContext } from '../../../modules/memory/ProjectContext.js';
import { EntraRS256Verifier } from './EntraRS256Verifier.js';
import { parseJwtHeader, type TokenVerifier } from './TokenVerifier.js';
import { loadEntraConfigAsync } from '../../../config/EntraConfig.js';
import { idpEndpointViolations } from '../../../config/EntraConfig/schema.js';

const SSO_ENABLED = process.env.SSO_ENABLED === 'true' || process.env.SSO_ENABLED === '1';
const ENTRA_AUTHORITY = (process.env.ENTRA_AUTHORITY || '').trim();
const ENTRA_ISSUER = (process.env.ENTRA_ISSUER || '').trim();
const ENTRA_CLIENT_ID = (process.env.ENTRA_CLIENT_ID || '').trim();

let entraVerifier: TokenVerifier | null = null;
// Cache the config signature used to build the verifier so a change in the
// DB-backed Entra config (Hướng A: sso_providers) rebuilds it instead of
// serving a stale env-based verifier.
let verifierKey = '';

/** Fail-fast (TDD §3.1): when the SSO gate is on, Entra verification vars are required. */
export function validateEntraAuthConfig(): void {
  if (!SSO_ENABLED) return;
  if (!ENTRA_AUTHORITY) throw new Error('ENTRA_AUTHORITY must be set when SSO_ENABLED=true');
  if (!ENTRA_ISSUER) throw new Error('ENTRA_ISSUER must be set when SSO_ENABLED=true');
  if (!ENTRA_CLIENT_ID) throw new Error('ENTRA_CLIENT_ID must be set when SSO_ENABLED=true');
  assertEntraEndpointsAllowed();
}

const ENV_NAME = { authority: 'ENTRA_AUTHORITY', issuer: 'ENTRA_ISSUER', jwksUri: 'ENTRA_JWKS_URI' } as const;

/**
 * SEC-11: the env-based path bypasses EntraConfigSchema, so re-apply the same
 * IdP host allowlist (and tenant binding when ENTRA_TENANT_ID is set) here.
 * @throws Error naming the offending variable; no verifier is built from it.
 */
function assertEntraEndpointsAllowed(): void {
  const violations = idpEndpointViolations({
    tenantId: (process.env.ENTRA_TENANT_ID || '').trim(),
    authority: ENTRA_AUTHORITY,
    issuer: ENTRA_ISSUER,
    jwksUri: (process.env.ENTRA_JWKS_URI || '').trim() || undefined,
  });
  if (violations.length) {
    throw new Error(violations.map(v => `${ENV_NAME[v.field]}: ${v.message}`).join('; '));
  }
}

/**
 * Sync verifier (legacy detection path in jwt-auth). Uses env only — retained so
 * bearer-token detection keeps working without an async hop. Callback flow uses
 * getEntraVerifierAsync() which honors the DB-backed config (Hướng A).
 */
export function getEntraVerifier(): TokenVerifier | null {
  if (!SSO_ENABLED || !ENTRA_AUTHORITY || !ENTRA_ISSUER || !ENTRA_CLIENT_ID) return null;
  assertEntraEndpointsAllowed(); // SEC-11: reject non-allowlisted ENTRA_JWKS_URI/authority/issuer
  if (!entraVerifier || verifierKey !== `env:${ENTRA_ISSUER}`) {
    entraVerifier = new EntraRS256Verifier({
      authority: ENTRA_AUTHORITY,
      issuer: ENTRA_ISSUER,
      audience: ENTRA_CLIENT_ID,
      jwksUri: (process.env.ENTRA_JWKS_URI || '').trim() || undefined,
    });
    verifierKey = `env:${ENTRA_ISSUER}`;
  }
  return entraVerifier;
}

/**
 * DB-first verifier (Hướng A — single source of truth). Loads the effective Entra
 * config from sso_providers (fallback env) and builds/reuses an RS256 verifier
 * keyed on issuer+audience so config changes take effect without a restart.
 */
export async function getEntraVerifierAsync(): Promise<TokenVerifier | null> {
  const { config } = await loadEntraConfigAsync(process.env);
  if (!config) return null;
  const key = `db:${config.issuer}:${config.clientId}`;
  if (!entraVerifier || verifierKey !== key) {
    entraVerifier = new EntraRS256Verifier({
      authority: config.authority,
      issuer: config.issuer,
      audience: config.clientId,
      jwksUri: config.jwksUri || undefined,
    });
    verifierKey = key;
  }
  return entraVerifier;
}

/**
 * SA4E-266 detection rule (FSD §8.1): header carries `kid` AND the payload `iss`
 * points at the configured Entra authority. Signature is not checked here.
 */
export function isEntraToken(token: string, detPayload: Record<string, unknown> | null): boolean {
  if (!SSO_ENABLED || !detPayload?.iss) return false;
  const header = parseJwtHeader(token);
  if (!header?.kid) return false;
  const issHitsEntra =
    detPayload.iss === ENTRA_ISSUER ||
    (!!ENTRA_AUTHORITY && typeof detPayload.iss === 'string' && detPayload.iss.startsWith(ENTRA_AUTHORITY));
  return issHitsEntra;
}

/**
 * Verify an Entra RS256 token and bind identity or return a fail-closed error.
 * Never falls back to anonymous (§5); 503 poison for any unexpected internal error.
 */
export async function tryEntraVerification(
  entra: TokenVerifier,
  token: string,
  c: Context,
  next: Next,
  projectId: string,
): Promise<Response | void> {
  try {
    const claims = await entra.verify(token);
    const ctx = createProjectContext(
      projectId || claims.oid || claims.sub,
      claims.sub || claims.email || 'entra-user',
    );
    c.set('projectContext', ctx);
    return next();
  } catch (err) {
    const e = err as { name?: string; code?: string; status?: number; message?: string } | undefined;
    if (e?.name === 'TokenVerificationError' && typeof e.code === 'string' && typeof e.status === 'number') {
      return c.json({ data: null, error: { code: e.code, message: e.message ?? '' } }, e.status as ContentfulStatusCode);
    }
    return c.json(
      { data: null, error: { code: 'jwks_fetch_failed', message: 'JWKS unavailable after refresh attempt' } },
      503,
    );
  }
}