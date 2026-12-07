/**
 * SA4E-262 — SSO callback (redirect_uri) helper.
 *
 * The OAuth2/OIDC redirect_uri MUST match exactly between the authorize request
 * and the token exchange, and must point at THIS backend's /auth/{provider}/callback
 * endpoint. Admins should not have to hand-type it (and must not get it wrong),
 * so when the sso_providers row leaves redirect_uri empty we derive a sensible
 * default from the deployment base URL. The same value is surfaced in the Admin UI
 * so it can be registered verbatim at the IdP (Google/GitHub/Entra console).
 */

/** SA4E-446: warn once per process — localhost callbacks break SSO in production. */
let warnedMissingSsoBaseUrl = false;

/**
 * Log a clear warning when production runs without an explicit SSO_BASE_URL.
 * The localhost fallback cannot receive IdP redirects from other machines, so
 * admins must set SSO_BASE_URL to the deployment's public base URL.
 */
function warnIfProductionMissingBaseUrl(): void {
  if (warnedMissingSsoBaseUrl || process.env.NODE_ENV !== 'production') return;
  warnedMissingSsoBaseUrl = true;
  console.warn(
    '[sso-callback] SSO_BASE_URL is not set in production — OAuth/SSO redirect_uri ' +
      'will default to http://localhost, which is unreachable from user browsers. ' +
      'Set SSO_BASE_URL (e.g. https://sso.example.com) to keep SSO working.'
  );
}

/** Base URL of this backend, used to build absolute callback URLs. */
export function ssoBaseUrl(): string {
  const explicit = process.env.SSO_BASE_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, '');
  warnIfProductionMissingBaseUrl();
  const port = process.env.CODE_INTEL_PORT || process.env.PORT || '48721';
  return `http://localhost:${port}`;
}

/**
 * The canonical callback URL the backend serves for a provider.
 * @param providerType e.g. 'google' | 'github' | 'entra'
 */
export function defaultCallbackUrl(providerType: string): string {
  return `${ssoBaseUrl()}/auth/${providerType}/callback`;
}

/**
 * Resolve the effective redirect_uri for a provider: use the configured value
 * when present, otherwise fall back to the derived default callback URL.
 */
export function resolveRedirectUri(providerType: string, configured: string | undefined): string {
  const trimmed = configured?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : defaultCallbackUrl(providerType);
}
