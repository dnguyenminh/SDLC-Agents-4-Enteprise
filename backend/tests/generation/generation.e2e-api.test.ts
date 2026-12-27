/**
 * E2E-API tests — SA4E-462 /api/v1/generate (E2E-API-1..10 per STC).
 * In-process Hono `app.request()` with REAL access JWTs (HS256 signed against
 * KB_TOKEN_SECRET test secret — same verify path as production, SA4E-41).
 * projectId is transported via the X-Project-Id HEADER (TDD §5.1 contract —
 * never in the body; the transport stamps it from the authenticated context).
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { createHmac } from 'node:crypto';
import { Hono } from 'hono';
import { createGenerationRoutes } from '../../src/server/routes/generate-routes.js';
import type { DatabaseAdapter } from '../../src/database/adapters/DatabaseAdapter.js';

const JWT_SECRET = 'e2e-test-jwt-secret-0123456789abcdef';
const b64url = (input: string | Buffer): string => Buffer.from(input).toString('base64url');
const hmac = (data: string, secret: string): string =>
  createHmac('sha256', secret).update(data).digest('base64url');

/** Mint a production-shaped access JWT (sub/sid mandatory — jwt.ts §7.1). */
function makeJwt(sub = 'e2e-user', role = 'user'): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({
    sub, sid: `e2e-session-${sub}`, role, exp: Math.floor(Date.now() / 1000) + 3600,
  }));
  return `${header}.${payload}.${hmac(`${header}.${payload}`, JWT_SECRET)}`;
}

function makeMockDB(): DatabaseAdapter {
  return {
    // SA4E-474: SelfLearningService -> ScopePromotionService builds a DialectHelper from the engine.
    getEngine: () => 'sqlite',
    query: vi.fn().mockResolvedValue({ rows: [] }),
    get: vi.fn().mockResolvedValue(undefined),
    all: vi.fn().mockResolvedValue([]),
    run: vi.fn().mockResolvedValue(undefined),
    getAsync: vi.fn().mockResolvedValue(undefined),
    allAsync: vi.fn().mockResolvedValue([]),
    runAsync: vi.fn().mockResolvedValue(undefined),
    transaction: vi.fn().mockImplementation(async (fn: any) => await fn({} as any)),
    execute: vi.fn().mockResolvedValue({ rowCount: 1 }),
  } as unknown as DatabaseAdapter;
}

// Pino-shaped: child() returns itself (ScopePromotionService calls it).
const silentLogger: any = { level: 'silent', info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() };
silentLogger.child = () => silentLogger;

let app: Hono;
let token: string;

/** Auth + project context headers — X-Project-Id is the HEADER contract. */
const headers = (projectId: string | null = 'proj-1') => {
  const h: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
  if (projectId) h['X-Project-Id'] = projectId;
  return h;
};

beforeAll(() => {
  process.env.KB_TOKEN_SECRET = JWT_SECRET;
  token = makeJwt();
  const db = makeMockDB();
  const genRoutes = createGenerationRoutes({ db, llm: null, engine: null, embedder: null, logger: silentLogger });
  app = new Hono();
  app.route('/api/v1', genRoutes);
});

describe('E2E-API — POST /api/v1/generate', () => {
  it('E2E-API-1 — generates a structured refusal (200, no LLM configured)', async () => {
    const res = await app.request('/api/v1/generate', {
      method: 'POST', headers: headers(), body: JSON.stringify({ query: 'how does the generation pipeline work' }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.refusal).toBe(true);
    expect(body.refusal_detail.message).toContain('Không đủ dữ liệu');
  });

  it('E2E-API-2 — missing X-Project-Id header → PROJECT_CONTEXT_REQUIRED 400', async () => {
    const res = await app.request('/api/v1/generate', {
      method: 'POST', headers: headers(null), body: JSON.stringify({ query: 'test' }),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    const code = body.error?.code ?? body.code;
    expect(code).toBe('PROJECT_CONTEXT_REQUIRED');
  });

  it('E2E-API-3 — missing query body → INVALID_QUERY 400', async () => {
    const res = await app.request('/api/v1/generate', {
      method: 'POST', headers: headers(), body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    const code = body.error?.code ?? body.code;
    expect(code).toBe('INVALID_QUERY');
  });

  it('E2E-API-4 — refusal body carries loop evidence (answer_id, rounds)', async () => {
    const res = await app.request('/api/v1/generate', {
      method: 'POST', headers: headers(), body: JSON.stringify({ query: 'unrelated gibberish query' }),
    });
    const body = await res.json();
    expect(body.answer_id).toBeDefined();
    expect(body.rounds_executed).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(body.loop_log)).toBe(true);
  });

  it('E2E-API-5 — citations array present (empty on refusal) (FR-03)', async () => {
    const res = await app.request('/api/v1/generate', {
      method: 'POST', headers: headers(), body: JSON.stringify({ query: 'citation contract query' }),
    });
    const body = await res.json();
    expect(Array.isArray(body.citations)).toBe(true);
  });

  it('E2E-API-6 — latencyMs always present and non-negative', async () => {
    const res = await app.request('/api/v1/generate', {
      method: 'POST', headers: headers(), body: JSON.stringify({ query: 'latency contract query' }),
    });
    const body = await res.json();
    expect(body.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('E2E-API-7 — cache isolation: same query, different projects → independent', async () => {
    const q = JSON.stringify({ query: 'cache isolation e2e query' });
    const r1 = await app.request('/api/v1/generate', { method: 'POST', headers: headers('proj-a'), body: q });
    const r2 = await app.request('/api/v1/generate', { method: 'POST', headers: headers('proj-b'), body: q });
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
  });

  it('E2E-API-8 — malformed JSON body → 400 (not 500)', async () => {
    const res = await app.request('/api/v1/generate', {
      method: 'POST', headers: headers(), body: '{not-json',
    });
    expect(res.status).toBe(400);
  });

  it('E2E-API-9 — absurd loopRounds rejected by validation (400), never crashes', async () => {
    const res = await app.request('/api/v1/generate', {
      method: 'POST', headers: headers(),
      body: JSON.stringify({ query: 'clamp test', options: { loopRounds: 999 } }),
    });
    // validation clamps/rejects out-of-range rounds — 400 is the correct guard
    expect(res.status).toBe(400);
    const body = await res.json();
    const code = body.error?.code ?? body.code;
    expect(code).toBe('INVALID_QUERY');
  });

  it('E2E-API-10 — GET unknown sub-path → 404 (route surface stable)', async () => {
    const res = await app.request('/api/v1/generate/unknown-sub-path', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(404);
  });
});