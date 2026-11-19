/**
 * SA4E-426 — Integration tests for dual-mode / env-enforced pinned snapshot guard
 * on legacy POST /api/v1/code/search and POST /api/v1/context/curated.
 * Uses real createConfiguredApp + SQLite V6 + AgentPersistenceService (ZERO mocked DB).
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

function authHeaders(projectId = P): Record<string, string> {
  const token = signAccessJwt({ sub: 'u-legacy', sid: 'sid-1', pid: projectId });
  return { Authorization: `Bearer ${token}`, 'X-Project-Id': projectId, 'Content-Type': 'application/json' };
}

function makeRegistryWithLegacyTools(): ModuleRegistry {
  const logger = silentLogger();
  const registry = new ModuleRegistry(logger);
  registry.register({
    name: 'legacyStub',
    status: 'ready',
    initialize: async () => {},
    shutdown: async () => {},
    getToolDefinitions: () => [],
    getToolHandlers: () => new Map([
      ['code_search', async (args: Record<string, unknown>) => ({ source: 'legacy-code-search', query: args.query })],
      ['get_curated_context', async (args: Record<string, unknown>) => ({ source: 'legacy-curated', query: args.query })],
    ]),
  });
  return registry;
}

async function postJson(app: Hono, url: string, body: Record<string, unknown>): Promise<Response> {
  return app.request(url, { method: 'POST', headers: authHeaders(), body: JSON.stringify(body) });
}

describe('SA4E-426: Dual-mode / env-enforced pinned guard on legacy /api/v1 search routes', () => {
  let db: SqliteAdapter;
  let app: Hono;
  let sessionId: string;
  let prevEnforce: string | undefined;

  beforeEach(async () => {
    prevEnforce = process.env.ENGINE_ENFORCE_PIN_LEGACY;
    delete process.env.ENGINE_ENFORCE_PIN_LEGACY;
    db = await makeRetrievalDb();
    sessionId = await new AgentPersistenceService(db as any).createSession(P, 'r1', 'c1', 'S1');
    const logger = silentLogger();
    app = createConfiguredApp({
      port: 0, host: '127.0.0.1', logger, registry: makeRegistryWithLegacyTools(), version: 'test',
      engineDeps: { db: db as any, workspace: process.cwd() },
    });
  });

  afterEach(async () => {
    if (prevEnforce === undefined) delete process.env.ENGINE_ENFORCE_PIN_LEGACY;
    else process.env.ENGINE_ENFORCE_PIN_LEGACY = prevEnforce;
    if (db.isConnected()) await db.disconnect();
  });

  it('1. serves legacy unpinned requests with 200 backward-compat when ENGINE_ENFORCE_PIN_LEGACY is off', async () => {
    const codeRes = await postJson(app, '/api/v1/code/search', { query: 'AuthService' });
    expect(codeRes.status).toBe(200);
    expect(await codeRes.json()).toEqual({ data: { source: 'legacy-code-search', query: 'AuthService' }, error: null });

    const curRes = await postJson(app, '/api/v1/context/curated', { query: 'AuthService' });
    expect(curRes.status).toBe(200);
    expect(await curRes.json()).toEqual({ data: { source: 'legacy-curated', query: 'AuthService' }, error: null });
  });

  it('2. rejects request carrying session_id without index_snapshot_id with 400 SNAPSHOT_ID_REQUIRED', async () => {
    for (const url of ['/api/v1/code/search', '/api/v1/context/curated']) {
      const res = await postJson(app, url, { session_id: sessionId, query: 'authorization' });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ data: null, error: { code: 'SNAPSHOT_ID_REQUIRED' } });
    }
  });

  it('3. rejects request with wrong index_snapshot_id with 400 SNAPSHOT_MISMATCH', async () => {
    for (const url of ['/api/v1/code/search', '/api/v1/context/curated']) {
      const res = await postJson(app, url, { session_id: sessionId, index_snapshot_id: 'S2', query: 'authorization' });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ data: null, error: { code: 'SNAPSHOT_MISMATCH' } });
    }
  });

  it('4. returns 200 with strictly snapshot-scoped results and pinned metadata on valid pin', async () => {
    for (const url of ['/api/v1/code/search', '/api/v1/context/curated']) {
      const res = await postJson(app, url, { session_id: sessionId, index_snapshot_id: 'S1', query: 'authorization', limit: 5 });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.error).toBeNull();
      expect(json.data.pinned).toEqual({ sessionId, indexSnapshotId: 'S1', commitId: 'c1' });
      expect(json.data.dsl).toContain('login');
      expect(json.data.dsl).toContain('src/auth.ts');
      // S2 has a separate 'authorization' chunk bound to AuthService (symAuth2) — must never leak into S1
      expect(json.data.dsl).not.toContain('AuthService');
    }
  });

  it('5. rejects unpinned request with 400 SESSION_ID_REQUIRED when ENGINE_ENFORCE_PIN_LEGACY=true', async () => {
    process.env.ENGINE_ENFORCE_PIN_LEGACY = 'true';
    for (const url of ['/api/v1/code/search', '/api/v1/context/curated']) {
      const res = await postJson(app, url, { query: 'authorization' });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ data: null, error: { code: 'SESSION_ID_REQUIRED' } });
    }
  });
});
