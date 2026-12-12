/**
 * SA4E-411 DEV-FIX-2 — SEC-11 (SA4E-429 scope): EntraConfig endpoint constraints.
 * Reproduces: an https jwksUri/authority on an attacker host was accepted, so
 * tokens signed by the attacker's keys would verify. Also locks the regression
 * df1a4f12 behaviour (blank optional vars) and http/https rules.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { parseSurface } from '../env-parse.js';
import { EntraConfigError } from '../secret-redaction.js';

const TENANT = '00000000-0000-0000-0000-000000000001';
const OTHER_TENANT = '00000000-0000-0000-0000-0000000000ff';
const BASE = `https://login.microsoftonline.com/${TENANT}`;

const env = (extra: Record<string, string> = {}): NodeJS.ProcessEnv => ({
  SSO_ENABLED: 'true',
  ENTRA_TENANT_ID: TENANT,
  ENTRA_CLIENT_ID: '11111111-1111-1111-1111-111111111111',
  ENTRA_CLIENT_SECRET: 'secret12345',
  ENTRA_REDIRECT_URI: 'https://app.example.com/auth/entra/callback',
  ...extra,
});

const rejects = (extra: Record<string, string>, pattern: RegExp) => {
  expect(() => parseSurface(env(extra))).toThrow(EntraConfigError);
  expect(() => parseSurface(env(extra))).toThrow(pattern);
};

describe('SEC-11 EntraConfig endpoint hosts', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  it('defaults are derived from the tenant on login.microsoftonline.com', () => {
    const cfg = parseSurface(env()).config!;
    expect(cfg.authority).toBe(BASE);
    expect(cfg.issuer).toBe(`${BASE}/v2.0`);
    expect(cfg.jwksUri).toBe(`${BASE}/discovery/v2.0/keys`);
  });

  it('REPRO: https jwksUri on another host is rejected (was accepted)', () => {
    rejects({ ENTRA_JWKS_URI: 'https://evil.example/keys' }, /ENTRA_JWKS_URI.*host must be login\.microsoftonline\.com/);
  });

  it('REPRO: https authority on another host is rejected (was accepted)', () => {
    rejects({ ENTRA_AUTHORITY: `https://evil.example/${TENANT}` }, /ENTRA_AUTHORITY.*host must be/);
  });

  it('look-alike hosts are rejected (suffix/prefix/userinfo tricks)', () => {
    for (const host of [
      `https://login.microsoftonline.com.evil.example/${TENANT}/discovery/v2.0/keys`,
      `https://evil-login.microsoftonline.com/${TENANT}/discovery/v2.0/keys`,
      `https://login.microsoftonline.com@evil.example/${TENANT}/discovery/v2.0/keys`,
    ]) rejects({ ENTRA_JWKS_URI: host }, /ENTRA_JWKS_URI/);
  });

  it('jwksUri must be on the SAME host as the effective authority and bound to the tenant', () => {
    rejects({ ENTRA_JWKS_URI: `https://login.microsoftonline.com/${OTHER_TENANT}/discovery/v2.0/keys` }, /jwksUri path must be the configured tenant/);
    rejects({ ENTRA_AUTHORITY: BASE, ENTRA_JWKS_URI: 'https://login.microsoftonline.com.evil.example/x' }, /ENTRA_JWKS_URI/);
  });

  it('authority / issuer of ANOTHER tenant are rejected (BR-04)', () => {
    rejects({ ENTRA_AUTHORITY: `https://login.microsoftonline.com/${OTHER_TENANT}` }, /authority path must be the configured tenant/);
    rejects({ ENTRA_ISSUER: `https://login.microsoftonline.com/${OTHER_TENANT}/v2.0` }, /ENTRA_ISSUER/);
    rejects({ ENTRA_ISSUER: `https://evil.example/${TENANT}/v2.0` }, /ENTRA_ISSUER/);
  });

  it('http:// endpoints are rejected (https only for authority / issuer / jwksUri)', () => {
    rejects({ ENTRA_AUTHORITY: `http://login.microsoftonline.com/${TENANT}` }, /ENTRA_AUTHORITY/);
    rejects({ ENTRA_JWKS_URI: `http://login.microsoftonline.com/${TENANT}/discovery/v2.0/keys` }, /ENTRA_JWKS_URI/);
  });

  it('blank/whitespace optional vars derive from the tenant instead of overriding with an empty string', () => {
    const cfg = parseSurface(env({ ENTRA_AUTHORITY: '   ', ENTRA_ISSUER: '', ENTRA_JWKS_URI: ' ' })).config!;
    expect(cfg.authority).toBe(BASE);
    expect(cfg.issuer).toBe(`${BASE}/v2.0`);
    expect(cfg.jwksUri).toBe(`${BASE}/discovery/v2.0/keys`);
  });

  it('explicit, correct values are accepted unchanged', () => {
    const cfg = parseSurface(env({
      ENTRA_AUTHORITY: BASE, ENTRA_ISSUER: `${BASE}/v2.0`, ENTRA_JWKS_URI: `${BASE}/discovery/v2.0/keys`,
    })).config!;
    expect(cfg.jwksUri).toBe(`${BASE}/discovery/v2.0/keys`);
  });

  it('multi-tenant ids (common) keep host rules but are not tenant-path bound', () => {
    const cfg = parseSurface(env({
      ENTRA_TENANT_ID: 'common', ENTRA_AUTHORITY: 'https://login.microsoftonline.com/common',
      ENTRA_JWKS_URI: 'https://login.microsoftonline.com/common/discovery/v2.0/keys',
    })).config!;
    expect(cfg.authority).toBe('https://login.microsoftonline.com/common');
    expect(() => parseSurface(env({ ENTRA_TENANT_ID: 'common', ENTRA_JWKS_URI: 'https://evil.example/keys' }))).toThrow(EntraConfigError);
  });

  it('loopback IdP stub: allowed outside production, rejected in production', () => {
    const stub = { ENTRA_AUTHORITY: `http://localhost:9000/${TENANT}`, ENTRA_JWKS_URI: `http://localhost:9000/${TENANT}/keys` };
    process.env.NODE_ENV = 'development';
    expect(parseSurface(env(stub)).config!.jwksUri).toBe(stub.ENTRA_JWKS_URI);
    process.env.NODE_ENV = 'production';
    expect(() => parseSurface(env(stub))).toThrow(EntraConfigError);
  });

  it('redirectUri: http only for loopback (unchanged rule)', () => {
    expect(() => parseSurface(env({ ENTRA_REDIRECT_URI: 'http://app.example.com/cb' }))).toThrow(EntraConfigError);
    process.env.NODE_ENV = 'development';
    expect(parseSurface(env({ ENTRA_REDIRECT_URI: 'http://localhost:3000/cb' })).config!.redirectUri).toBe('http://localhost:3000/cb');
  });
  it('redirectUri: http://localhost is allowed only in development/test, rejected in production (SEC-11)', () => {
    const redirect = { ENTRA_REDIRECT_URI: 'http://localhost:3000/cb' };
    process.env.NODE_ENV = 'test';
    expect(parseSurface(env(redirect)).config!.redirectUri).toBe(redirect.ENTRA_REDIRECT_URI);
    process.env.NODE_ENV = 'production';
    rejects(redirect, /ENTRA_REDIRECT_URI/);
    rejects({ ENTRA_REDIRECT_URI: 'http://127.0.0.1:3000/cb' }, /ENTRA_REDIRECT_URI/);
    expect(parseSurface(env()).config!.redirectUri).toBe('https://app.example.com/auth/entra/callback');
  });
});
