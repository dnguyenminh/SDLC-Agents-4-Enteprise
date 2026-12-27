/**
 * SA4E-467 — the E-1 auth guard of the KB vector endpoints.
 *
 * TDD §13.4 E-1: both endpoints MUST answer 401 when the request carries no
 * JWT. The REAL `jwtAuth` middleware is exercised here — the module-level
 * `CODE_INTEL_REQUIRE_AUTH` flag is captured at import time, therefore the
 * env vars are set BEFORE the dynamic import of the route factory.
 *
 * The suite runs in its OWN process (vitest `pool: 'forks'` + `isolate: true`)
 * ⇒ the env mutation never leaks into another test file.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { Hono } from 'hono';
import pino from 'pino';
import type { DatabaseAdapter } from '../../src/database/adapters/DatabaseAdapter.js';

const logger = pino({ level: 'silent' });

// The auth gate MUST be ON before the middleware module is evaluated.
process.env.CODE_INTEL_REQUIRE_AUTH = 'true';
process.env.KB_TOKEN_SECRET = 'sa4e-467-auth-guard-secret';

let app: Hono;
let signAccessJwt: (claims: { sub: string; sid: string; pid?: string }) => string;

beforeAll(async () => {
  const { DatabaseManager } = await import('../../src/engine/db/database-manager.js');
  const os = await import('node:os');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { TABLES } = await import('../../src/modules/memory/schema/tables.js');
  const { createKbVectorRoutes } = await import('../../src/server/routes/kb-vector-routes.js');
  const jwt = await import('../../src/admin/db/jwt.js');
  signAccessJwt = jwt.signAccessJwt as typeof signAccessJwt;

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-467-auth-'));
  const manager = new DatabaseManager(path.join(dir, 'index.db'));
  await manager.initialize();
  const db: DatabaseAdapter = manager.getAdapter();
  await db.execAsync(TABLES);

  const hono = new Hono();
  hono.route('/api/v1', createKbVectorRoutes(db, logger));
  app = hono;
});

describe('SA4E-467 E-1 — the KB vector endpoints require a JWT', () => {
  it('answers 401 on /stats without an Authorization header', async () => {
    const res = await app.request('/api/v1/kb/vector/stats');
    expect(res.status).toBe(401);
    const body = await res.json() as any;
    expect(body.data).toBeNull();
    expect(body.error.code).toBe('AUTH_REQUIRED');
  });

  it('answers 401 on /health without an Authorization header', async () => {
    const res = await app.request('/api/v1/kb/vector/health');
    expect(res.status).toBe(401);
    const body = await res.json() as any;
    expect(body.data).toBeNull();
    expect(body.error.code).toBe('AUTH_REQUIRED');
  });

  it('answers 401 for a malformed bearer token', async () => {
    const res = await app.request('/api/v1/kb/vector/stats', {
      headers: { Authorization: 'Bearer not-a-jwt' },
    });
    expect(res.status).toBe(401);
    const body = await res.json() as any;
    expect(body.error.code).toBe('TOKEN_INVALID');
  });

  it('answers 401 for a JWT signed with the wrong secret', async () => {
    const forged = signAccessJwt({ sub: 'u1', sid: 's1' })
      .replace(/\.[^.]+$/, '.forged-signature');
    const res = await app.request('/api/v1/kb/vector/stats', {
      headers: { Authorization: `Bearer ${forged}`, 'X-Project-Id': 'default' },
    });
    expect(res.status).toBe(401);
    const body = await res.json() as any;
    expect(body.error.code).toBe('TOKEN_INVALID');
  });

  it('lets a validly signed JWT through (the guard is not a blanket deny)', async () => {
    const token = signAccessJwt({ sub: 'u1', sid: 's1', pid: 'default' });
    const res = await app.request('/api/v1/kb/vector/stats', {
      headers: { Authorization: `Bearer ${token}`, 'X-Project-Id': 'default' },
    });
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.error).toBeNull();
    expect(typeof body.data.vectors.totalRows).toBe('number');
  });
});
