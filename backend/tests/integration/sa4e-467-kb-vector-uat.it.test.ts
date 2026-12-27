/**
 * SA4E-467 — the KB vector API against the REAL UAT PostgreSQL.
 *
 * TDD §6.1 / §6.2 + §13.4 E-2 … E-4, E-9. The suite mounts the REAL route
 * factory (`createKbVectorRoutes`) over a REAL adapter connected to the REAL
 * UAT database (`sa4e_db_uat`, the migrated state) and issues REAL requests
 * through the REAL Hono stack with a REAL signed JWT.
 *
 * SAFETY: the suite only ever READS. It refuses to run against any database
 * other than `sa4e_db_uat` (prod `sa4e_db` is never touched) and skips itself
 * when no UAT PostgreSQL is reachable.
 *
 * The captured request/response pairs are written to
 * `documents/SA4E-467/evidence/kb-vector-api-evidence.json` — the User Guide
 * evidence of the API deliverable.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Client } from 'pg';
import { Hono } from 'hono';
import pino from 'pino';
import fs from 'node:fs';
import path from 'node:path';
import { pgAdapter } from '../../src/modules/memory/vector/__tests__/pg-fixture.js';
import { NO_PG_REASON, requireDependency } from '../../src/modules/memory/vector/__tests__/skip-guard.js';

const logger = pino({ level: 'silent' });
const UAT_DATABASE = 'sa4e_db_uat';
const EVIDENCE_FILE = path.resolve(
  __dirname, '..', '..', '..', 'documents', 'SA4E-467', 'evidence', 'kb-vector-api-evidence.json',
);

// The auth gate is ON before the middleware module is evaluated.
process.env.CODE_INTEL_REQUIRE_AUTH = 'true';
process.env.KB_TOKEN_SECRET = 'sa4e-467-uat-evidence-secret';

let client: Client | null = null;
let app: Hono;
let token = '';
let database = '';

/** Connect to the UAT database (read-only usage). */
async function connectUat(): Promise<Client | null> {
  const { readUatConnection } = await import('../../scripts/db/uat-db-lib.mjs');
  let stored: { host: string; port: number; username: string; password: string };
  try {
    stored = readUatConnection();
  } catch {
    return null; // no credential store — nothing to connect to
  }
  const pg = new Client({
    host: stored.host, port: stored.port, user: stored.username,
    password: stored.password, database: UAT_DATABASE,
  });
  try {
    await pg.connect();
  } catch {
    return null; // the UAT is not reachable here — the suite skips itself
  }
  const row = await pg.query('SELECT current_database() AS db');
  if (row.rows[0].db !== UAT_DATABASE) {
    await pg.end().catch(() => undefined);
    return null;
  }
  return pg;
}

beforeAll(async () => {
  client = await connectUat();
  if (!client) return;
  const { createKbVectorRoutes } = await import('../../src/server/routes/kb-vector-routes.js');
  const { signAccessJwt } = await import('../../src/admin/db/jwt.js');
  const hono = new Hono();
  hono.route('/api/v1', createKbVectorRoutes(pgAdapter(client), logger));
  app = hono;
  token = signAccessJwt({ sub: 'sa4e-467-evidence', sid: 'sa4e-467-evidence', pid: 'default' });
  database = UAT_DATABASE;
}, 60_000);

afterAll(async () => {
  await client?.end().catch(() => undefined);
  client = null;
});

describe('SA4E-467 the KB vector API against the live UAT PostgreSQL', () => {
  it('E-2 — GET /stats answers 200 with the real UAT counters', async (ctx) => {
    requireDependency(ctx, client, NO_PG_REASON);
    const res = await app.request('/api/v1/kb/vector/stats', {
      headers: { Authorization: `Bearer ${token}`, 'X-Project-Id': 'default' },
    });
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.error).toBeNull();
    expect(body.data.engine).toBe('postgresql');
    expect(body.data.pgvector.installed).toBe(true);
    expect(body.data.vectors.totalRows).toBeGreaterThan(0);
    expect(body.data.vectors.withEmbedding).toBeGreaterThan(0);
    expect(body.data.distinctModels).toBe(1);
    expect(body.data.hashRowsInOnnxColumn).toBe(0);
    expect(body.data.legacyTextDrift.measured).toBe(true);
    expect(typeof body.data.legacyTextDrift.driftedRate).toBe('number');
  });

  it('E-3 — GET /health reports the ANN path as available on the UAT', async (ctx) => {
    requireDependency(ctx, client, NO_PG_REASON);
    const res = await app.request('/api/v1/kb/vector/health', {
      headers: { Authorization: `Bearer ${token}`, 'X-Project-Id': 'default' },
    });
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.error).toBeNull();
    expect(body.data.annAvailable).toBe(true);
    expect(body.data.mode).toBe('ann');
    expect(typeof body.data.probeLatencyMs).toBe('number');
  });

  it('captures the real request/response evidence for the User Guide', async (ctx) => {
    requireDependency(ctx, client, NO_PG_REASON);
    const captured: any = {
      capturedAt: new Date().toISOString(),
      database,
      note: 'Real request/response of the shipped route stack (createKbVectorRoutes + jwtAuth) '
        + 'against the live UAT PostgreSQL sa4e_db_uat.',
      requests: [],
    };
    for (const route of ['/api/v1/kb/vector/stats', '/api/v1/kb/vector/health']) {
      const res = await app.request(route, {
        headers: { Authorization: `Bearer ${token}`, 'X-Project-Id': 'default' },
      });
      captured.requests.push({
        request: { method: 'GET', url: route, headers: { Authorization: 'Bearer <JWT>', 'X-Project-Id': 'default' } },
        response: { status: res.status, body: await res.json() },
      });
    }
    const denied = await app.request('/api/v1/kb/vector/stats');
    captured.requests.push({
      request: { method: 'GET', url: '/api/v1/kb/vector/stats', headers: {} },
      response: { status: denied.status, body: await denied.json() },
    });
    fs.mkdirSync(path.dirname(EVIDENCE_FILE), { recursive: true });
    fs.writeFileSync(EVIDENCE_FILE, `${JSON.stringify(captured, null, 2)}\n`, 'utf8');
    expect(fs.existsSync(EVIDENCE_FILE)).toBe(true);
    expect(captured.requests.length).toBe(3);
  });
});
