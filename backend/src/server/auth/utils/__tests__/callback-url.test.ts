/**
 * SA4E-446 — ssoBaseUrl() is the SINGLE source of truth for the SSO callback
 * base URL. Tests cover: SSO_BASE_URL override, canonical 48721 default port,
 * port env chain (CODE_INTEL_PORT/PORT) and the production warning when the
 * deployment has no explicit SSO_BASE_URL.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ssoBaseUrl, defaultCallbackUrl, resolveRedirectUri } from '../callback-url.js';

const ENV_KEYS = ['SSO_BASE_URL', 'CODE_INTEL_PORT', 'PORT', 'NODE_ENV'] as const;

beforeEach(() => {
  for (const key of ENV_KEYS) delete process.env[key];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SA4E-446 — ssoBaseUrl()', () => {
  it('returns SSO_BASE_URL when explicitly set (trailing slash stripped)', () => {
    process.env.SSO_BASE_URL = 'https://sso.example.com/';
    expect(ssoBaseUrl()).toBe('https://sso.example.com');
  });

  it('trims whitespace around SSO_BASE_URL', () => {
    process.env.SSO_BASE_URL = '  https://sso.example.com  ';
    expect(ssoBaseUrl()).toBe('https://sso.example.com');
  });

  it('treats empty/whitespace-only SSO_BASE_URL as unset', () => {
    process.env.SSO_BASE_URL = '   ';
    expect(ssoBaseUrl()).toBe('http://localhost:48721');
  });

  it('defaults to canonical backend port 48721 when no port envs are set', () => {
    expect(ssoBaseUrl()).toBe('http://localhost:48721');
  });

  it('prefers CODE_INTEL_PORT over PORT in the fallback chain', () => {
    process.env.CODE_INTEL_PORT = '49000';
    process.env.PORT = '1234';
    expect(ssoBaseUrl()).toBe('http://localhost:49000');
  });

  it('falls back to PORT when CODE_INTEL_PORT is absent', () => {
    process.env.PORT = '8080';
    expect(ssoBaseUrl()).toBe('http://localhost:8080');
  });

  describe('production warning (NODE_ENV=production, SSO_BASE_URL unset)', () => {
    // The "warn once" guard is module-level state — reload a fresh module
    // instance per test so tests stay independent of execution order.
    let ssoBaseUrlFresh: typeof ssoBaseUrl;

    beforeEach(async () => {
      process.env.NODE_ENV = 'production';
      vi.resetModules();
      ({ ssoBaseUrl: ssoBaseUrlFresh } = await import('../callback-url.js'));
    });

    it('warns when SSO_BASE_URL is missing', () => {
      ssoBaseUrlFresh();
      expect(console.warn).toHaveBeenCalledTimes(1);
      expect(String(vi.mocked(console.warn).mock.calls[0][0])).toContain('SSO_BASE_URL');
    });

    it('warns only ONCE per process even across multiple calls', () => {
      ssoBaseUrlFresh();
      ssoBaseUrlFresh();
      ssoBaseUrlFresh();
      expect(console.warn).toHaveBeenCalledTimes(1);
    });

    it('does NOT warn when SSO_BASE_URL is set', () => {
      process.env.SSO_BASE_URL = 'https://sso.example.com';
      ssoBaseUrlFresh();
      expect(console.warn).not.toHaveBeenCalled();
    });
  });

  it('does NOT warn outside production', () => {
    process.env.NODE_ENV = 'development';
    ssoBaseUrl();
    expect(console.warn).not.toHaveBeenCalled();
  });
});

describe('SA4E-446 — derived callback helpers use the same base', () => {
  it('defaultCallbackUrl builds /auth/{provider}/callback from ssoBaseUrl()', () => {
    process.env.SSO_BASE_URL = 'https://sso.example.com';
    expect(defaultCallbackUrl('google')).toBe('https://sso.example.com/auth/google/callback');
  });

  it('resolveRedirectUri prefers the configured redirect_uri', () => {
    expect(resolveRedirectUri('entra', 'https://app.example.com/auth/entra/callback'))
      .toBe('https://app.example.com/auth/entra/callback');
  });

  it('resolveRedirectUri falls back to the derived default from ssoBaseUrl()', () => {
    process.env.SSO_BASE_URL = 'https://sso.example.com';
    expect(resolveRedirectUri('github', '  ')).toBe('https://sso.example.com/auth/github/callback');
  });
});
