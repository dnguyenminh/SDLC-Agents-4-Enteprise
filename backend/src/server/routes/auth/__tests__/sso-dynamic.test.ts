import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Hono } from 'hono';
import { createSsoDynamicRoutes } from '../sso-dynamic.js';
import * as adminDbCore from '../../../../admin/db/core.js';
import { ssoStrategyRegistry } from '../../../auth/strategies/index.js';

describe('sso-dynamic routes', () => {
  let app: Hono;
  let mockDb: any;

  beforeEach(() => {
    mockDb = {
      allAsync: vi.fn(),
      getAsync: vi.fn(),
      runAsync: vi.fn(),
    };
    vi.spyOn(adminDbCore, 'getDbAdapter').mockReturnValue(mockDb);

    app = new Hono();
    app.route('/auth', createSsoDynamicRoutes());
  });

  it('GET /auth/sso/providers returns enabled providers', async () => {
    mockDb.allAsync.mockResolvedValueOnce([
      { provider_id: 'p-1', provider_type: 'entra', name: 'Microsoft Entra', login_ui_html: '<button>Entra</button>' },
    ]);

    const res = await app.request('/auth/sso/providers');
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.providers).toHaveLength(1);
    expect(data.providers[0].provider_type).toBe('entra');
  });

  it('GET /auth/:provider/login redirects when strategy is registered in registry', async () => {
    mockDb.getAsync.mockResolvedValueOnce({
      redirect_uri: 'http://localhost:3000/auth/entra/callback',
      name: 'Microsoft Entra',
    });

    const res = await app.request('/auth/entra/login');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      '/auth/entra/login?redirect_to=' + encodeURIComponent('http://localhost:3000/auth/entra/callback')
    );
  });

  // SA4E-308/309: google + github are now registered in ssoStrategyRegistry,
  // so /auth/:provider/login must redirect (302) to the generic strategy route
  // instead of returning the old 501 "not implemented" placeholder.
  it('GET /auth/:provider/login redirects (302) for a registered strategy (google)', async () => {
    mockDb.getAsync.mockResolvedValueOnce({
      redirect_uri: 'http://localhost:3000/auth/google/callback',
      name: 'Google',
    });

    const res = await app.request('/auth/google/login');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      '/auth/google/login?redirect_to=' + encodeURIComponent('http://localhost:3000/auth/google/callback')
    );
  });

  it('GET /auth/:provider/login redirects (302) for a registered strategy (github)', async () => {
    mockDb.getAsync.mockResolvedValueOnce({
      redirect_uri: 'http://localhost:3000/auth/github/callback',
      name: 'GitHub',
    });

    const res = await app.request('/auth/github/login');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      '/auth/github/login?redirect_to=' + encodeURIComponent('http://localhost:3000/auth/github/callback')
    );
  });

  // Covers the 501 branch: a KNOWN provider that is NOT yet registered in the
  // strategy registry (facebook is in KNOWN_PROVIDERS but has no strategy).
  it('GET /auth/:provider/login returns 501 for known but unregistered strategy (facebook)', async () => {
    mockDb.getAsync.mockResolvedValueOnce({
      redirect_uri: 'http://localhost:3000/auth/facebook/callback',
      name: 'Facebook',
    });

    const res = await app.request('/auth/facebook/login');
    expect(res.status).toBe(501);
    const data = await res.json();
    expect(data.provider).toBe('facebook');
    expect(data.message).toBe('Provider not implemented yet');
  });

  it('GET /auth/:provider/login returns 404 if provider not enabled in DB', async () => {
    mockDb.getAsync.mockResolvedValueOnce(undefined);

    const res = await app.request('/auth/entra/login');
    expect(res.status).toBe(404);
  });

  it('GET /auth/:provider/login returns 404 for unknown provider type', async () => {
    mockDb.getAsync.mockResolvedValueOnce({
      redirect_uri: 'http://localhost:3000/auth/unknown/callback',
      name: 'Unknown Provider',
    });

    const res = await app.request('/auth/unsupported/login');
    expect(res.status).toBe(404);
  });
});

// SA4E-446: /auth/:provider/login must derive redirect_uri from the shared
// ssoBaseUrl() (SSO_BASE_URL -> CODE_INTEL_PORT/PORT -> 48721) — NOT from its
// old inline `http://localhost:${PORT || 3000}` fallback (wrong default port,
// divergent from resolveRedirectUri()).
describe('SA4E-446 — sso-dynamic uses shared ssoBaseUrl() for redirect_uri', () => {
  let app: Hono;
  let mockDb: any;
  const ENV_KEYS = ['SSO_BASE_URL', 'CODE_INTEL_PORT', 'PORT'] as const;

  beforeEach(() => {
    for (const key of ENV_KEYS) delete process.env[key];
    mockDb = {
      allAsync: vi.fn(),
      getAsync: vi.fn(),
      runAsync: vi.fn(),
    };
    vi.spyOn(adminDbCore, 'getDbAdapter').mockReturnValue(mockDb);
    app = new Hono();
    app.route('/auth', createSsoDynamicRoutes());
  });

  afterEach(() => {
    for (const key of ENV_KEYS) delete process.env[key];
    vi.restoreAllMocks();
  });

  it('uses SSO_BASE_URL for the derived redirect_uri when DB leaves it empty', async () => {
    process.env.SSO_BASE_URL = 'https://sso.example.com';
    mockDb.getAsync.mockResolvedValueOnce({ redirect_uri: '', name: 'GitHub' });

    const res = await app.request('/auth/github/login');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      '/auth/github/login?redirect_to=' + encodeURIComponent('https://sso.example.com/auth/github/callback')
    );
  });

  it('falls back to the canonical backend port 48721 (not the old 3000)', async () => {
    mockDb.getAsync.mockResolvedValueOnce({ redirect_uri: '', name: 'GitHub' });

    const res = await app.request('/auth/github/login');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      '/auth/github/login?redirect_to=' + encodeURIComponent('http://localhost:48721/auth/github/callback')
    );
  });

  it('honours CODE_INTEL_PORT in the derived redirect_uri', async () => {
    process.env.CODE_INTEL_PORT = '49000';
    mockDb.getAsync.mockResolvedValueOnce({ redirect_uri: '', name: 'Google' });

    const res = await app.request('/auth/google/login');
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe(
      '/auth/google/login?redirect_to=' + encodeURIComponent('http://localhost:49000/auth/google/callback')
    );
  });
});
