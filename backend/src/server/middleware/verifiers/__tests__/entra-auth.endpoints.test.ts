/**
 * SEC-11 (SA4E-429) — getEntraVerifier / validateEntraAuthConfig must apply the
 * same IdP host allowlist as EntraConfig. REPRO: ENTRA_JWKS_URI on an attacker
 * host used to flow straight into EntraRS256Verifier (env read bypassed schema).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ISSUER, AUTHORITY, AUDIENCE } from '../helpers.js';

vi.mock('../../../../modules/memory/ProjectContext.js', () => ({ createProjectContext: vi.fn() }));

const KEYS = ['SSO_ENABLED', 'ENTRA_AUTHORITY', 'ENTRA_ISSUER', 'ENTRA_CLIENT_ID', 'ENTRA_JWKS_URI', 'ENTRA_TENANT_ID'];
const load = async () => {
  vi.resetModules();
  return import('../entra-auth.js');
};

describe('entra-auth endpoint allowlist (SEC-11)', () => {
  beforeEach(() => {
    process.env.SSO_ENABLED = 'true';
    process.env.ENTRA_AUTHORITY = AUTHORITY;
    process.env.ENTRA_ISSUER = ISSUER;
    process.env.ENTRA_CLIENT_ID = AUDIENCE;
  });
  afterEach(() => {
    for (const k of KEYS) delete process.env[k];
  });

  it('REPRO: ENTRA_JWKS_URI outside the allowlist is rejected by getEntraVerifier', async () => {
    process.env.ENTRA_JWKS_URI = 'https://evil.example/keys';
    const { getEntraVerifier } = await load();
    expect(() => getEntraVerifier()).toThrow(/ENTRA_JWKS_URI.*host must be login\.microsoftonline\.com/);
  });

  it('REPRO: ENTRA_AUTHORITY on another host is rejected by getEntraVerifier', async () => {
    process.env.ENTRA_AUTHORITY = 'https://evil.example/tenant-1';
    const { getEntraVerifier } = await load();
    expect(() => getEntraVerifier()).toThrow(/ENTRA_AUTHORITY/);
  });

  it('fails fast at startup validation too', async () => {
    process.env.ENTRA_JWKS_URI = 'https://evil.example/keys';
    const { validateEntraAuthConfig } = await load();
    expect(() => validateEntraAuthConfig()).toThrow(/ENTRA_JWKS_URI/);
  });

  it('accepts the Entra host and the default (no JWKS override)', async () => {
    process.env.ENTRA_JWKS_URI = `${AUTHORITY}/discovery/v2.0/keys`;
    const { getEntraVerifier, validateEntraAuthConfig } = await load();
    expect(() => validateEntraAuthConfig()).not.toThrow();
    expect(getEntraVerifier()).not.toBeNull();
  });
});
