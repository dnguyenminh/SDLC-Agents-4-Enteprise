/**
 * SA4E-445 / B2 — /api/rag/* must verify the bearer JWT for real.
 *
 * A token that only starts with "Bearer " is not a credential: the signature,
 * the expiry and the mandatory claims are checked by admin/db/jwt.ts.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { signAccessJwt } from '../../admin/db/jwt.js';
import { createRagRoutes } from '../rag.js';

const SECRET = 'sa4e-445-test-jwt-secret';
let previousSecret: string | undefined;

beforeAll(() => {
  previousSecret = process.env.KB_TOKEN_SECRET;
  process.env.KB_TOKEN_SECRET = SECRET;
});

afterAll(() => {
  if (previousSecret === undefined) delete process.env.KB_TOKEN_SECRET;
  else process.env.KB_TOKEN_SECRET = previousSecret;
});

const validToken = () => signAccessJwt({ sub: 'user-1', sid: 'session-1' });

describe('B2: RAG routes reject forged bearer tokens', () => {
  it('rejects a request without an Authorization header', async () => {
    const app = createRagRoutes();
    const res = await app.request('/api/rag/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query_text: 'hello' }),
    });
    expect(res.status).toBe(401);
  });

  it('rejects "Bearer anything" (the old jwtStub accepted it)', async () => {
    const app = createRagRoutes();
    const res = await app.request('/api/rag/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer anything' },
      body: JSON.stringify({ query_text: 'hello' }),
    });
    expect(res.status).toBe(401);
  });

  it('rejects a token with a broken signature', async () => {
    const app = createRagRoutes();
    const token = validToken();
    const forged = `${token.slice(0, -2)}xx`;
    const res = await app.request('/api/rag/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${forged}` },
      body: JSON.stringify({ query_text: 'hello' }),
    });
    expect(res.status).toBe(401);
  });

  it('rejects an expired token', async () => {
    const app = createRagRoutes();
    const expired = signAccessJwt({ sub: 'user-1', sid: 'session-1' });
    // Rewrite exp to the past while keeping a valid signature.
    const parts = expired.split('.');
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    payload.exp = Math.floor(Date.now() / 1000) - 10;
    const resigned = await import('node:crypto').then(({ createHmac }) => {
      const head = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
      const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const sig = createHmac('sha256', SECRET).update(`${head}.${body}`).digest('base64url');
      return `${head}.${body}.${sig}`;
    });
    const res = await app.request('/api/rag/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${resigned}` },
      body: JSON.stringify({ query_text: 'hello' }),
    });
    expect(res.status).toBe(401);
  });

  it('accepts a valid access token', async () => {
    const app = createRagRoutes();
    const res = await app.request('/api/rag/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${validToken()}` },
      body: JSON.stringify({ query_text: 'hello' }),
    });
    expect(res.status).toBe(200);
  });

  it('guards the ingest route as well', async () => {
    const app = createRagRoutes();
    const res = await app.request('/api/rag/ingest', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer anything' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(401);
  });
});
