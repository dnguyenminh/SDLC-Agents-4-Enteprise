/**
 * SA4E-411 (DEFECT-02) — Integration tests for live /api/engine/* HTTP routes.
 *
 * Uses the REAL createConfiguredApp (HttpRouteRegistrar middleware + jwtAuthStrict
 * + pinnedSnapshotGuard + CoreAgentTools + SseEventTransport) against a real
 * in-memory V6+V8 SQLite DB.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { Hono } from 'hono';
import type { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { ModuleRegistry } from '../../../modules/ModuleRegistry.js';
import { silentLogger } from '../../../__tests__/sa4e-testkit.js';
import { signAccessJwt } from '../../../admin/db/jwt.js';
import { createConfiguredApp } from '../../HttpRouteRegistrar.js';
import { makeRetrievalDb, P } from '../../../engine/retrieval/__tests__/retrieval-fixtures.js';
import { AgentPersistenceService } from '../../../engine/agent/agent-persistence.js';
import { pruneEventLog, SseEventTransport } from '../../../engine/agent/sse-stream.js';

function authHeaders(projectId: string = P): Record<string, string> {
  const token = signAccessJwt({ sub: 'u1', sid: 's1', pid: projectId });
  return {
    Authorization: `Bearer ${token}`,
    'X-Project-Id': projectId,
    'Content-Type': 'application/json',
  };
}

function parseSseIds(body: string): number[] {
  return body
    .split('\n\n')
    .filter((f) => f.trim().length > 0)
    .map((f) => Number.parseInt(f.split('\n')[0].replace('id: ', ''), 10));
}

describe('DEFECT-02: Live /api/engine/* routes (SA4E-425 + SA4E-426)', () => {
  let db: SqliteAdapter;
  let app: Hono;
  let sessionId: string;
  let runId: string;
  let transport: SseEventTransport;

  beforeEach(async () => {
    db = await makeRetrievalDb();
    const persistence = new AgentPersistenceService(db as any);
    sessionId = await persistence.createSession(P, 'r1', 'c1', 'S1');
    runId = await persistence.createRun(sessionId, P);
    transport = new SseEventTransport(db as any);

    const logger = silentLogger();
    app = createConfiguredApp({
      port: 0,
      host: '127.0.0.1',
      logger,
      registry: new ModuleRegistry(logger),
      version: 'test',
      engineDeps: {
        db: db as any,
        sourceLoader: async () => 'line1\nline2\nline3\nline4',
      },
    });
  });

  afterEach(async () => {
    if (db.isConnected()) await db.disconnect();
  });

  it('rejects unauthenticated requests with 401 (SEC-12)', async () => {
    const searchRes = await app.request('/api/engine/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: sessionId, index_snapshot_id: 'S1', query: 'auth' }),
    });
    expect(searchRes.status).toBe(401);

    const sseRes = await app.request(`/api/engine/runs/${runId}/events`);
    expect(sseRes.status).toBe(401);
  });

  it('POST /api/engine/search returns 400 with exact pin error codes on missing/mismatch/not-ready', async () => {
    const post = (body: unknown) =>
      app.request('/api/engine/search', { method: 'POST', headers: authHeaders(), body: JSON.stringify(body) });

    const noSession = await post({ index_snapshot_id: 'S1', query: 'auth' });
    expect(noSession.status).toBe(400);
    expect(await noSession.json()).toMatchObject({ data: null, error: { code: 'SESSION_ID_REQUIRED' } });

    const noSnap = await post({ session_id: sessionId, query: 'auth' });
    expect(noSnap.status).toBe(400);
    expect(await noSnap.json()).toMatchObject({ data: null, error: { code: 'SNAPSHOT_ID_REQUIRED' } });

    const mismatch = await post({ session_id: sessionId, index_snapshot_id: 'S2', query: 'auth' });
    expect(mismatch.status).toBe(400);
    expect(await mismatch.json()).toMatchObject({ data: null, error: { code: 'SNAPSHOT_MISMATCH' } });

    db.exec(`INSERT INTO chat_session (id, project_id, repository_id, commit_id, pinned_code_index_snapshot_id)
             VALUES ('cs-failed', '${P}', 'r1', 'c1', 'S3')`);
    const notReady = await post({ session_id: 'cs-failed', index_snapshot_id: 'S3', query: 'auth' });
    expect(notReady.status).toBe(400);
    expect(await notReady.json()).toMatchObject({ data: null, error: { code: 'SNAPSHOT_NOT_READY' } });
  });

  it('POST /api/engine/search returns 200 with pinned snapshot results', async () => {
    const res = await app.request('/api/engine/search', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ session_id: sessionId, index_snapshot_id: 'S1', query: 'authorization', limit: 5 }),
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.error).toBeNull();
    expect(json.data.pinned.indexSnapshotId).toBe('S1');
    expect(json.data.result.dsl).toMatch(/\[FOUND \d+ SYMBOLS/);
  });

  it('POST /api/engine/skeleton and /read-block enforce pin + path/line guards', async () => {
    const skel = await app.request('/api/engine/skeleton', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ session_id: sessionId, index_snapshot_id: 'S1', file_path: 'src/auth.ts' }),
    });
    expect(skel.status).toBe(200);
    expect((await skel.json()).data.result.dsl).toContain('AuthService');

    const traversal = await app.request('/api/engine/read-block', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ session_id: sessionId, index_snapshot_id: 'S1', file_path: '../../../etc/passwd', start_line: 1, end_line: 2 }),
    });
    expect(traversal.status).toBe(400);
    expect((await traversal.json()).error.code).toBe('INVALID_ARGS');

    const okBlock = await app.request('/api/engine/read-block', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ session_id: sessionId, index_snapshot_id: 'S1', file_path: 'src/auth.ts', start_line: 1, end_line: 2 }),
    });
    expect(okBlock.status).toBe(200);
    expect((await okBlock.json()).data.result.data.content).toBe('line1\nline2');
  });

  it('GET /api/engine/runs/:runId/events replays ordered SSE frames using Last-Event-ID (0 dup, 0 missing)', async () => {
    for (let i = 0; i < 4; i++) {
      await transport.publish(runId, P, 'STEP_STATUS', { step: i });
    }
    // Seeded: 1 (STATE_TRANSITION), 2 (RUN_STARTED); published: 3, 4, 5, 6
    const res = await app.request(`/api/engine/runs/${runId}/events`, {
      headers: { ...authHeaders(), 'Last-Event-ID': '2' },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const body = await res.text();
    const ids = parseSseIds(body);
    expect(ids).toEqual([3, 4, 5, 6]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('GET /api/engine/runs/:runId/events fails loud (410 SSE_GAP) when Last-Event-ID cursor was pruned', async () => {
    for (let i = 0; i < 6; i++) {
      await transport.publish(runId, P, 'STEP_STATUS', { step: i });
    }
    await pruneEventLog(db as any, { enabled: true, maxEventsPerRun: 3 });

    const res = await app.request(`/api/engine/runs/${runId}/events`, {
      headers: { ...authHeaders(), 'Last-Event-ID': '1' },
    });
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({
      data: null,
      error: { code: 'SSE_GAP', reason: 'CURSOR_PRUNED' },
    });
  });

  it('GET /api/engine/runs/:runId/events returns 404 for another tenant project (SEC-10)', async () => {
    const res = await app.request(`/api/engine/runs/${runId}/events`, {
      headers: authHeaders('other-project'),
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ data: null, error: { code: 'SSE_RUN_NOT_FOUND' } });
  });
});
