/**
 * SEC-17 — allowlist for the Pega endpoint that may receive credentials.
 * The only trusted source is the admin-set PEGA_ENDPOINT env; a client-supplied
 * pegaEndpoint is accepted only when it has the same origin. Default = deny.
 */

/** Origin of a URL string, or null when unparsable / not http(s). */
function originOf(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : null;
  } catch {
    return null;
  }
}

/**
 * True only when `endpoint` shares its origin with the configured PEGA_ENDPOINT.
 * Origin (not prefix) comparison so https://pega.example.com.evil.com cannot match.
 */
export function isAllowedPegaEndpoint(endpoint: string, configured = process.env.PEGA_ENDPOINT): boolean {
  const allowed = originOf(configured);
  return allowed !== null && originOf(endpoint) === allowed;
}
