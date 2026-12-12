/**
 * Zod schema + types for Entra ID SSO configuration.
 * Extracted from config/EntraConfig.ts (BR-18) — no behavior change.
 */

import { z } from 'zod';

const GUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const MULTI_TENANT = ['common', 'organizations', 'consumers'] as const;
const SCOPE_TOKEN_REGEX = /^[A-Za-z0-9._:/-]+$/;
const DEFAULT_SCOPES = ['openid', 'profile', 'email', 'offline_access'];

const httpsUrl = z.string().url().refine(
    v => v.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)(\/|$)/.test(v),
    { message: 'must be https://, or http://localhost[:port]' }
  );

/** The only identity-provider host the verifier trusts (issuer is derived from it, BR-04). */
export const ENTRA_IDP_HOST = 'login.microsoftonline.com';
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1'];

/** Loopback IdP stubs are a dev/test convenience only — never accepted when NODE_ENV=production. */
function hostAllowed(url: URL): boolean {
  if (url.hostname === ENTRA_IDP_HOST) return url.protocol === 'https:';
  return process.env.NODE_ENV !== 'production' && LOOPBACK_HOSTS.includes(url.hostname);
}

function firstSegment(url: URL): string {
  return url.pathname.split('/').filter(Boolean)[0]?.toLowerCase() ?? '';
}

interface IdpViolation { field: 'authority' | 'issuer' | 'jwksUri'; message: string }

/**
 * SEC-11 — a JWKS URL on an attacker-controlled https host would let the
 * attacker mint tokens that verify. Rules: host allowlist for authority,
 * issuer and jwksUri; authority and issuer bound to the configured tenant;
 * jwksUri on the same host as the effective authority.
 */
export function idpEndpointViolations(cfg: { tenantId: string; authority?: string; issuer?: string; jwksUri?: string }): IdpViolation[] {
  const out: IdpViolation[] = [];
  const tenant = cfg.tenantId.toLowerCase();
  // Multi-tenant ids (common|organizations|consumers) issue tokens for many tenants: host rules only.
  const bound = GUID_REGEX.test(cfg.tenantId);
  const parsed = (field: IdpViolation['field'], value?: string): URL | null => {
    if (!value) return null;
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return null; // malformed URL: the httpsUrl field validator already reports it
    }
    if (!hostAllowed(url)) out.push({ field, message: `host must be ${ENTRA_IDP_HOST}` });
    return url;
  };
  const authority = parsed('authority', cfg.authority);
  const issuer = parsed('issuer', cfg.issuer);
  const jwks = parsed('jwksUri', cfg.jwksUri);
  if (bound && authority && firstSegment(authority) !== tenant) out.push({ field: 'authority', message: 'authority path must be the configured tenant' });
  if (bound && issuer && firstSegment(issuer) !== tenant) out.push({ field: 'issuer', message: 'issuer path must be the configured tenant' });
  const authorityHost = authority?.hostname ?? ENTRA_IDP_HOST;
  if (jwks && jwks.hostname !== authorityHost) out.push({ field: 'jwksUri', message: 'jwksUri host must equal the authority host' });
  if (bound && jwks && firstSegment(jwks) !== tenant) out.push({ field: 'jwksUri', message: 'jwksUri path must be the configured tenant' });
  return out;
}

export interface EntraConfig {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  authority: string;
  issuer: string;
  jwksUri: string;
  scopes: string[];
}

export interface EntraSurface {
  ssoEnabled: boolean;
  config: EntraConfig | null;
}

export const EntraConfigSchema = z.object({
  tenantId: z.string().trim().min(1)
    .refine(v => GUID_REGEX.test(v) || (MULTI_TENANT as readonly string[]).includes(v),
      { message: 'expected GUID or common|organizations|consumers' }),
  clientId: z.string().trim().regex(GUID_REGEX, 'expected UUID/GUID'),
  clientSecret: z.string().trim().min(8, 'min 8 chars after trim'),
  redirectUri: z.string().url()
    .refine(v => v.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)(\/|$)/.test(v),
      { message: 'must be https:// or http://localhost with port' })
    // SEC-11: plain-http loopback redirect is a dev/test convenience only.
    .refine(v => v.startsWith('https://') || process.env.NODE_ENV !== 'production',
      { message: 'http:// redirectUri is not allowed in production (use https://)' })
    .refine(v => !v.includes('#'), { message: 'fragment not allowed' }),
  // Optional + https-only (ERR-03). Must stay `undefined` when absent so
  // applyDerivedDefaults() can derive tenant values via `??`. A `.default('')`
  // here (regression df1a4f12) yields '' under zod v4 and bypasses the https refine.
  authority: httpsUrl.optional(),
  issuer: httpsUrl.optional(),
  jwksUri: httpsUrl.optional(),
  scopes: z.string().default('openid profile email offline_access')
    .transform(v => v.trim().split(/\s+/).filter(Boolean))
    .pipe(z.array(z.string().regex(SCOPE_TOKEN_REGEX)).min(1)),
}).superRefine((cfg, ctx) => {
  // SEC-11: authority / issuer / jwksUri must stay on the Entra identity host and be tenant-bound.
  for (const msg of idpEndpointViolations(cfg)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: [msg.field], message: msg.message });
  }
  // BR-04: explicit issuer must match the tenant-derived value — no silent overwrite.
  if (cfg.issuer && GUID_REGEX.test(cfg.tenantId)) {
    const derived = `https://login.microsoftonline.com/${cfg.tenantId}/v2.0`;
    if (cfg.issuer !== derived) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['issuer'],
        message: `explicit issuer mismatch with tenant-derived ${derived}`,
      });
    }
  }
});

// Runtime invariant: loadEntraConfig() always applies derived defaults, so a
// non-null `config` satisfies the full EntraConfig interface.
export const EntraSurfaceSchema = z.object({
  ssoEnabled: z.boolean(),
  config: EntraConfigSchema.nullable().default(null),
});

export { GUID_REGEX };

/** Apply tenant-derived defaults (authority/issuer/jwksUri/scopes). */
export function applyDerivedDefaults(cfg: z.infer<typeof EntraConfigSchema>): EntraConfig {
  // NOTE: `||` (not `??`) — the schema defaults these to '' when the env var is
  // absent, and `'' ?? fallback` keeps the empty string (SA4E-411 regression).
  const authority = cfg.authority || `https://login.microsoftonline.com/${cfg.tenantId}`;
  return {
    tenantId: cfg.tenantId,
    clientId: cfg.clientId,
    clientSecret: cfg.clientSecret,
    redirectUri: cfg.redirectUri,
    authority,
    issuer: cfg.issuer || `https://login.microsoftonline.com/${cfg.tenantId}/v2.0`,
    jwksUri: cfg.jwksUri || `${authority}/discovery/v2.0/keys`,
    scopes: cfg.scopes || DEFAULT_SCOPES,
  };
}
