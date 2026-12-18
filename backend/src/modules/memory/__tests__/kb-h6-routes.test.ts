/**
 * SA4E-460 / H6 — the unit tests of the chunk / quarantine / audit routes.
 *
 * The routes are READ ONLY, PROJECT-SCOPED and they never reach the vector
 * read path. These tests pin the scope, the payloads and the SQL binding down.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';
import pino from 'pino/pino.js';

const state = vi.hoisted(() => ({ projectId: 'project-a' as string | null, permissions: ['KB_PROMOTE'] }));

vi.mock('../../../server/middleware/jwt-auth.js', () => ({
  jwtAuth: async (c: any, next: any) => {
    c.set('projectContext', { projectId: state.projectId, userId: 'user-a' });
    await next();
  },
}));

vi.mock('../../../admin/db/groups.js', () => ({
  getUserPermissions: async () => state.permissions.map((permissionId) => ({ permissionId })),
}));

import { buildChunkStats, buildChunkHealth } from '../server/routes/kb-chunk-stats.js';
import { createKbChunkRoutes } from '../server/routes/kb-chunk-routes.js';
import { createKbQuarantineRoutes } from '../server/routes/kb-quarantine-routes.js';
import { createKbAuditRoutes } from '../server/routes/kb-audit-routes.js';

const logger = pino({ name: 'kb-h6-test' });

/** One captured SQL statement. */
interface Captured { sql: string; params: unknown[]; }

/** The fake database adapter — it records every statement. */
function createFakeDb(options: { tables?: string[]; rows?: unknown[] } = {}) {
  const queries: Captured[] = [];
  const tables = new Set(options.tables ?? []);
  const db = {
    getEngine: () => 'sqlite',
    getAsync: async (sql: string, params: unknown[] = []) => {
      queries.push({ sql, params });
      if (sql.includes('kb_schema_ledger')) return null;
      return {};
    },
    allAsync: async (sql: string, params: unknown[] = []) => {
      queries.push({ sql, params });
      return fakeRows(sql, options);
    },
    runAsync: async () => ({ changes: 0, lastInsertRowid: 0 }),
  };
  return { db: db as never, queries };
}

/** The rows of a statement — keyed by the shape of the query. */
function fakeRows(sql: string, options: { tables?: string[]; rows?: unknown[] }): unknown[] {
  const table = /name='([^']+)'/.exec(sql);
  if (table) return options.tables?.includes(table[1]) ? [{ name: table[1] }] : [];
  if (sql.includes('pragma_table_info') || sql.includes('information_schema.columns')) {
    return [{ column_name: 'project_id' }, { column_name: 'actor' }, { column_name: 'actor_source' }];
  }
  if (sql.includes('knowledge_quarantine')) {
    return options.rows ?? [{ id: 7, entry_id: 42, project_id: 'project-a', state: 'quarantined', reason_code: 'PII' }];
  }
  if (sql.includes('memory_audit')) return [];
  return [];
}

/** The Hono app of one route group (mounted as in production). */
function buildApp(db: unknown): Hono {
  const app = new Hono();
  app.route('/api/v1', createKbChunkRoutes(db as never, logger));
  app.route('/api/v1', createKbQuarantineRoutes(db as never, logger));
  app.route('/api/v1', createKbAuditRoutes(db as never, logger));
  return app;
}

describe('SA4E-460 H6 — the chunk / quarantine / audit routes', () => {
  beforeEach(() => {
    state.projectId = 'project-a';
    state.permissions = ['KB_PROMOTE'];
  });

  it('H6-UT-01: the chunk counters bind one project parameter per placeholder', async () => {
    const { db, queries } = createFakeDb();
    await buildChunkStats(db, 'project-a');
    const stats = queries.find((query) => query.sql.includes('FROM knowledge_chunk WHERE project_id'));
    expect(stats).toBeDefined();
    const placeholders = (stats!.sql.match(/\?/g) ?? []).length;
    expect(stats!.params).toHaveLength(placeholders);
    expect(stats!.params.every((param) => param === 'project-a')).toBe(true);
  });

  it('H6-UT-02: the chunk health reports the verdict, the seven checks and the embedding backend', async () => {
    const { db } = createFakeDb({ tables: [] });
    const health = await buildChunkHealth(db);
    expect(health.schema.verdict).toBe('ABSENT');
    expect(health.httpStatus).toBe(503);
    expect(health.status).toBe('unhealthy');
    expect(Object.keys(health.checks)).toHaveLength(7);
    expect(health.embedding.llm_independent).toBe(true);
  });

  it('H6-UT-03: the chunk stats route answers 200 with the scoped counters', async () => {
    const { db } = createFakeDb({ tables: ['knowledge_chunk'] });
    const response = await buildApp(db).request('/api/v1/kb/chunk/stats');
    expect(response.status).toBe(200);
    const body = await response.json() as any;
    expect(body.error).toBeNull();
    expect(body.data.project_id).toBe('project-a');
  });

  it('H6-UT-04: the chunk stats route fails closed without a project scope', async () => {
    state.projectId = null;
    const { db } = createFakeDb();
    const response = await buildApp(db).request('/api/v1/kb/chunk/stats');
    expect(response.status).toBe(403);
    const body = await response.json() as any;
    expect(body.error.code).toBe('KB_PROJECT_SCOPE_REQUIRED');
  });

  it('H6-UT-05: a conflicting project_id is refused (no cross-project leak)', async () => {
    const { db } = createFakeDb();
    const response = await buildApp(db).request('/api/v1/kb/chunk/stats?project_id=project-b');
    expect(response.status).toBe(403);
    const body = await response.json() as any;
    expect(body.error.code).toBe('KB_PROJECT_SCOPE_MISMATCH');
  });

  it('H6-UT-06: the quarantine list is project-scoped', async () => {
    const { db, queries } = createFakeDb();
    const response = await buildApp(db).request('/api/v1/kb/quarantine');
    expect(response.status).toBe(200);
    const list = queries.find((query) => query.sql.includes('FROM knowledge_quarantine'));
    expect(list!.params[0]).toBe('project-a');
  });

  it('H6-UT-07: the review without the KB_PROMOTE permission is refused', async () => {
    state.permissions = [];
    const { db } = createFakeDb();
    const response = await buildApp(db).request('/api/v1/kb/quarantine/7/review', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resolution: 'dismissed' }),
    });
    expect(response.status).toBe(403);
    const body = await response.json() as any;
    expect(body.error.code).toBe('KB_FORBIDDEN');
  });

  it('H6-UT-08: the audit route always filters on the authenticated project', async () => {
    const { db, queries } = createFakeDb();
    const response = await buildApp(db).request('/api/v1/kb/audit');
    expect(response.status).toBe(200);
    const audit = queries.find((query) => query.sql.includes('FROM memory_audit'));
    expect(audit!.sql).toContain('project_id = ?');
    expect(audit!.params[0]).toBe('project-a');
  });
});
