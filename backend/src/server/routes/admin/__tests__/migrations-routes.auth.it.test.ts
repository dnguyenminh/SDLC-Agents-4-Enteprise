/**
 * SA4E-479 FEAT-003 — auth, CSRF, impersonation, rate limit and error-contract tests of the
 * Migrations routes (TDD 4 checks 1-4, 11; FSD section 6). Every client error carries the
 * `{error, message, details}` body; every response carries `Cache-Control: no-store`.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Harness } from './migrations-test-harness.js';
import { buildHarness, json, req } from './migrations-test-harness.js';

const BASE = '/api/admin/migrations';
let h: Harness;

beforeEach(async () => { h = await buildHarness(); });
afterEach(async () => { await h.cleanup(); });

describe('auth (checks 1-2)', () => {
  it('GET / without a session is 401 UNAUTHENTICATED with the FSD error body', async () => {
    const anon = await buildHarness({ auth: 'none' });
    try {
      const res = await req(anon.app, 'GET', BASE, undefined, {});
      expect(res.status).toBe(401);
      expect(await json(res)).toMatchObject({ error: 'UNAUTHENTICATED' });
    } finally { await anon.cleanup(); }
  });

  it('a non-admin (no RBAC_MANAGE) is 403 FORBIDDEN', async () => {
    const other = await buildHarness({ auth: 'non-admin' });
    try {
      const res = await req(other.app, 'GET', BASE);
      expect(res.status).toBe(403);
      expect(await json(res)).toMatchObject({ error: 'FORBIDDEN' });
    } finally { await other.cleanup(); }
  });

  it('an authenticated admin reads the list (8 rows, SQLite target)', async () => {
    const res = await req(h.app, 'GET', BASE);
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.migrations).toHaveLength(8);
    expect(body.target).toMatchObject({ database: 'sqlite', engine: 'sqlite', isProduction: false });
  });
});

describe('CSRF + impersonation on mutating routes (check 3, D10)', () => {
  it('a mutating POST without the action header is 403 CSRF_CHECK_FAILED', async () => {
    const res = await req(h.app, 'POST', `${BASE}/m009-backlog-schema/plan`, {}, {
      Authorization: 'Bearer t', 'Content-Type': 'application/json',
    });
    expect(res.status).toBe(403);
    expect(await json(res)).toMatchObject({ error: 'CSRF_CHECK_FAILED' });
  });

  it('an impersonating admin is refused on mutating routes but may read', async () => {
    const imp = await buildHarness({ auth: 'impersonating' });
    try {
      const read = await req(imp.app, 'GET', BASE);
      expect(read.status).toBe(200);
      const write = await req(imp.app, 'POST', `${BASE}/m009-backlog-schema/plan`, {});
      expect(write.status).toBe(403);
      expect(await json(write)).toMatchObject({ error: 'IMPERSONATION_NOT_ALLOWED' });
    } finally { await imp.cleanup(); }
  });
});

describe('rate limit (check 4, NFR-04)', () => {
  it('the 31st mutating request of a user in a minute is 429 RATE_LIMITED', async () => {
    for (let i = 0; i < 30; i += 1) {
      const ok = await req(h.app, 'POST', `${BASE}/m009-backlog-schema/plan`, {});
      expect(ok.status, `request ${i + 1}`).toBe(200);
    }
    const over = await req(h.app, 'POST', `${BASE}/m009-backlog-schema/plan`, {});
    expect(over.status).toBe(429);
    expect(await json(over)).toMatchObject({ error: 'RATE_LIMITED' });
    expect(over.headers.get('Retry-After')).toBeTruthy();
  });
});

describe('error contract + no-store (TDD 6.3, 11, 12)', () => {
  it('an unknown migration id is 400 UNKNOWN_MIGRATION', async () => {
    const res = await req(h.app, 'POST', `${BASE}/not-a-migration/plan`, {});
    expect(res.status).toBe(400);
    expect(await json(res)).toMatchObject({ error: 'UNKNOWN_MIGRATION' });
  });

  it('a body with extra fields fails the strict schema (VALIDATION_FAILED)', async () => {
    const res = await req(h.app, 'POST', `${BASE}/m009-backlog-schema/plan`, { surprise: 1 });
    expect(res.status).toBe(400);
    expect((await json(res)).error).toBe('VALIDATION_FAILED');
  });

  it('every response carries Cache-Control: no-store (success and error)', async () => {
    const ok = await req(h.app, 'GET', BASE);
    expect(ok.headers.get('Cache-Control')).toBe('no-store');
    const bad = await req(h.app, 'GET', `${BASE}/jobs/missing`);
    expect(bad.headers.get('Cache-Control')).toBe('no-store');
    expect(bad.status).toBe(404);
  });
});