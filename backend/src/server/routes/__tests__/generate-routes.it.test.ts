/**
 * SA4E-462 IT — /api/v1/generate routes + mem_generate with a fake LLM:
 * /health and /metrics are not captured by /:id, SSE framing, the async job
 * (202 → status_url → done), auth/project fail-closed and the MCP tool.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { Hono } from 'hono';
import type { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { signAccessJwt } from '../../../admin/db/jwt.js';
import { createGenerationRoutes } from '../generate-routes.js';
import { handleGenerate, setGenerateLlm } from '../../../modules/memory/dispatchers/generate.js';
import {
  PROJECT, fakeLlm, makeGenerationDb, seedEntry, segment,
} from '../../../modules/memory/generation/__tests__/gen-fixtures.js';
const QUERY = 'What is the generation cache TTL?';
function headers(role?: string): Record<string, string> {
  const token = signAccessJwt({ sub: 'u1', sid: 's1', pid: PROJECT, ...(role ? { role } : {}) } as never);
  return { Authorization: `Bearer ${token}`, 'X-Project-Id': PROJECT, 'Content-Type': 'application/json' };
}
describe('generate routes (fake LLM)', () => {
  let db: SqliteAdapter;
  let app: Hono;
  let entryId: number;
  const post = (options?: Record<string, unknown>) => app.request('/api/v1/generate', {
    method: 'POST', headers: headers(),
    body: JSON.stringify({ query: QUERY, context: [segment(entryId)], options }),
  });
  beforeEach(async () => {
    db = await makeGenerationDb();
    entryId = await seedEntry(db);
    app = new Hono();
    app.route('/api/v1', createGenerationRoutes({ db, llm: fakeLlm({ sufficient: true, entryId }) }));
  });
  it('GET /generate/health returns health, not a job lookup', async () => {
    const res = await app.request('/api/v1/generate/health');
    expect(res.status).toBe(200);
    const body = await res.json() as { status: string };
    expect(['ready', 'degraded']).toContain(body.status);
  });
  it('GET /generate/metrics needs the admin role', async () => {
    expect((await app.request('/api/v1/generate/metrics')).status).toBe(401);
    expect((await app.request('/api/v1/generate/metrics', { headers: headers() })).status).toBe(403);
    const ok = await app.request('/api/v1/generate/metrics', { headers: headers('admin') });
    expect(ok.status).toBe(200);
  });
  it('POST /generate answers synchronously with citations', async () => {
    const res = await post();
    expect(res.status).toBe(200);
    const body = await res.json() as { success: boolean; citations: unknown[] };
    expect(body.success).toBe(true);
    expect(body.citations).toHaveLength(1);
  });
  it('POST /generate rejects a missing token (401) and project (400)', async () => {
    const noAuth = await app.request('/api/v1/generate', { method: 'POST', body: '{}' });
    expect(noAuth.status).toBe(401);
    const { 'X-Project-Id': _drop, ...noProject } = headers();
    const res = await app.request('/api/v1/generate', {
      method: 'POST', headers: noProject, body: JSON.stringify({ query: QUERY }),
    });
    expect(res.status).toBe(400);
  });
  it('streams meta → delta → done frames over SSE', async () => {
    const res = await post({ stream: true });
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const text = await res.text();
    expect(text).toContain('event: meta');
    expect(text).toContain('event: delta');
    expect(text.indexOf('event: done')).toBeGreaterThan(text.indexOf('event: delta'));
  });
  it('runs an async job: 202 → GET /generate/:id reaches done', async () => {
    const accepted = await post({ async: true });
    expect(accepted.status).toBe(202);
    const { job_id, status_url } = await accepted.json() as { job_id: string; status_url: string };
    expect(status_url).toContain(job_id);
    let status = '';
    for (let i = 0; i < 50 && status !== 'done'; i++) {
      const res = await app.request(`/api/v1/generate/${job_id}`, { headers: headers() });
      status = ((await res.json()) as { status: string }).status;
      if (status !== 'done') await new Promise((r) => setTimeout(r, 20));
    }
    expect(status).toBe('done');
  });
  it('mem_generate tool answers with citations and is fail-closed without scope', async () => {
    const ctx = { dbAdapter: db, engine: null } as never;
    const args = { query: QUERY, context: [segment(entryId)], __projectId: PROJECT };
    const denied = JSON.parse(await handleGenerate(ctx, { query: QUERY }) as string);
    expect(denied.error).toBe('PROJECT_CONTEXT_REQUIRED');
    setGenerateLlm(fakeLlm({ sufficient: true, entryId }));
    try {
      const ok = JSON.parse(await handleGenerate(ctx, args) as string);
      expect(ok.success).toBe(true);
      expect(ok.citations).toHaveLength(1);
    } finally {
      setGenerateLlm(null);
    }
  });
});
