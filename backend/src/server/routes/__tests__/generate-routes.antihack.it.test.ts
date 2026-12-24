/**
 * SA4E-463 AC4.9 IT — /api/v1/generate resource controls: an oversize query is
 * 413 QUERY_TOO_LONG (not the generic 400), a burst over the limit is 429.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { signAccessJwt } from '../../../admin/db/jwt.js';
import { createGenerationRoutes } from '../generate-routes.js';
import { RateLimiter } from '../../../modules/memory/security/RateLimiter.js';
import {
  PROJECT, fakeLlm, makeGenerationDb, seedEntry, segment,
} from '../../../modules/memory/generation/__tests__/gen-fixtures.js';

function headers(): Record<string, string> {
  const token = signAccessJwt({ sub: 'u1', sid: 's1', pid: PROJECT } as never);
  return { Authorization: `Bearer ${token}`, 'X-Project-Id': PROJECT, 'Content-Type': 'application/json' };
}

describe('generate routes — anti-hack resource controls', () => {
  let app: Hono;
  let entryId: number;
  const post = (query: string) => app.request('/api/v1/generate', {
    method: 'POST', headers: headers(),
    body: JSON.stringify({ query, context: [segment(entryId)] }),
  });
  beforeEach(async () => {
    const db = await makeGenerationDb();
    entryId = await seedEntry(db);
    app = new Hono();
    app.route('/api/v1', createGenerationRoutes({
      db, llm: fakeLlm({ sufficient: true, entryId }),
      rateLimiter: new RateLimiter({ capacity: 2, refillPerSecond: 0.001 }),
    }));
  });

  it('rejects a query over 2000 characters with 413 QUERY_TOO_LONG', async () => {
    const res = await post('x'.repeat(2001));
    expect(res.status).toBe(413);
    expect((await res.json() as { code: string }).code).toBe('QUERY_TOO_LONG');
  });

  it('rejects the request after the burst with 429 RATE_LIMITED', async () => {
    expect((await post('What is the cache TTL? one')).status).toBe(200);
    expect((await post('What is the cache TTL? two')).status).toBe(200);
    const res = await post('What is the cache TTL? three');
    expect(res.status).toBe(429);
    expect((await res.json() as { code: string }).code).toBe('RATE_LIMITED');
  });
});
