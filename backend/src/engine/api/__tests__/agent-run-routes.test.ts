/**
 * SA4E-411 (12-Factor P0-3) — external agent-run trigger + event ingress.
 *
 * The routes used to answer 202 with a randomUUID that existed nowhere
 * (review defect P0-B). These tests pin the honest contract:
 *   - wired db  → a REAL agent_run row is created (session ownership checked);
 *   - no db     → 503 NOT_WIRED (fail loudly, never lie);
 *   - events    → durable agent_event rows, ownership-checked, best-effort.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Hono } from 'hono';
import { createAgentRunTriggerRoutes } from '../agent-run-trigger.js';
import { createAgentRunEventRoutes } from '../agent-run-events.js';
import { AgentStateError } from '../../agent/agent-state-guard.js';

const PROJECT = 'proj-1';

/** Minimal projectContext so extractProjectId() resolves. */
function withProject(app: Hono): Hono {
  app.use('*', async (c, next) => {
    c.set('projectContext' as never, { projectId: PROJECT, userId: 'u1' } as never);
    await next();
  });
  return app;
}

function makeDb(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    // sqlite engine → withTransaction uses execAsync (BEGIN/COMMIT), no client pool.
    getEngine: () => 'sqlite',
    getAsync: vi.fn(async () => ({ id: 'sess-1' })), // assertSessionOwned / assertRunOwned
    runAsync: vi.fn(async () => ({ changes: 1 })),
    allAsync: vi.fn(async () => []),
    execAsync: vi.fn(async () => undefined),
    exec: vi.fn(async () => undefined),
    ...overrides,
  } as never;
}

function triggerApp(deps: Parameters<typeof createAgentRunTriggerRoutes>[0]): Hono {
  return withProject(new Hono()).route('/api/agent-runs', createAgentRunTriggerRoutes(deps));
}

function eventsApp(deps: Parameters<typeof createAgentRunEventRoutes>[0]): Hono {
  return withProject(new Hono()).route('/api/agent-runs', createAgentRunEventRoutes(deps));
}

describe('POST /api/agent-runs (trigger)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('persists a REAL run when wired (session ownership checked, runId returned)', async () => {
    const runAsync = vi.fn(async () => ({ changes: 1 }));
    const getAsync = vi.fn(async () => ({ id: 'sess-1' }));
    const res = await triggerApp({ db: makeDb({ runAsync, getAsync }) }).request('/api/agent-runs', {
      method: 'POST',
      body: JSON.stringify({ ticketKey: 'SA4E-445', message: 'ci failed', channel: 'ci', sessionId: 'sess-1' }),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(202);
    const body = await res.json();
    expect(body.runId).toMatch(/^[0-9a-f-]{36}$/);
    // The run row + its state transition + RUN_STARTED event were written.
    expect(runAsync.mock.calls.length).toBeGreaterThanOrEqual(2);
    const inserts = runAsync.mock.calls.map((c) => String(c[0]));
    expect(inserts.some((s) => s.includes('INSERT INTO agent_run'))).toBe(true);
  });

  it('is idempotent by (ticketKey, sessionId) — the same key returns the SAME runId', async () => {
    const app = triggerApp({ db: makeDb() });
    const body = JSON.stringify({ ticketKey: 'K1', message: 'm', sessionId: 'sess-1' });
    const r1 = await app.request('/api/agent-runs', { method: 'POST', body, headers: { 'content-type': 'application/json' } });
    const r2 = await app.request('/api/agent-runs', { method: 'POST', body, headers: { 'content-type': 'application/json' } });
    expect((await r1.json()).runId).toBe((await r2.json()).runId);
  });

  it('fails LOUDLY (503) when persistence is not wired — never returns a fake runId', async () => {
    const res = await triggerApp({}).request('/api/agent-runs', {
      method: 'POST', body: JSON.stringify({ ticketKey: 'K', message: 'm' }), headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe('NOT_WIRED');
  });

  it('requires sessionId for a real run (400 INVALID_ARGS, not a silent stub)', async () => {
    const res = await triggerApp({ db: makeDb() }).request('/api/agent-runs', {
      method: 'POST', body: JSON.stringify({ ticketKey: 'K', message: 'm' }), headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('INVALID_ARGS');
  });

  it('maps a missing session to 404 SESSION_NOT_FOUND', async () => {
    const getAsync = vi.fn(async () => undefined); // assertSessionOwned finds nothing
    const res = await triggerApp({ db: makeDb({ getAsync }) }).request('/api/agent-runs', {
      method: 'POST',
      body: JSON.stringify({ ticketKey: 'K', message: 'm', sessionId: 'ghost' }),
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('SESSION_NOT_FOUND');
  });

  it('validates the body (400) and honours the createRun override', async () => {
    const bad = await triggerApp({ db: makeDb() }).request('/api/agent-runs', {
      method: 'POST', body: JSON.stringify({ message: 'no ticket' }), headers: { 'content-type': 'application/json' },
    });
    expect(bad.status).toBe(400);

    const createRun = vi.fn(async () => 'run-override');
    const ok = await triggerApp({ createRun }).request('/api/agent-runs', {
      method: 'POST',
      body: JSON.stringify({ ticketKey: 'K', message: 'm' }),
      headers: { 'content-type': 'application/json' },
    });
    expect(ok.status).toBe(202);
    expect((await ok.json()).runId).toBe('run-override');
    // The override receives the AUTHENTICATED project id, not a body field.
    expect(createRun.mock.calls[0][1]).toBe(PROJECT);
  });
});

describe('POST /api/agent-runs/:id/events', () => {
  beforeEach(() => vi.clearAllMocks());

  it('appends a durable agent_event row (ownership-checked)', async () => {
    const runAsync = vi.fn(async () => ({ changes: 1 }));
    const res = await eventsApp({ db: makeDb({ runAsync }) }).request('/api/agent-runs/run-1/events', {
      method: 'POST', body: JSON.stringify({ type: 'ci_failed', job: 'build' }), headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(202);
    expect((await res.json()).accepted).toBe(true);
    const sqls = runAsync.mock.calls.map((c) => String(c[0]));
    expect(sqls.some((s) => s.includes('INSERT INTO agent_event'))).toBe(true);
  });

  it('404s an event for another tenant’s run (no cross-tenant write)', async () => {
    const getAsync = vi.fn(async () => undefined); // assertRunOwned finds nothing
    const res = await eventsApp({ db: makeDb({ getAsync }) }).request('/api/agent-runs/ghost/events', {
      method: 'POST', body: JSON.stringify({ type: 'x' }), headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('RUN_NOT_FOUND');
  });

  it('stays best-effort: a storage failure is still acknowledged 202', async () => {
    const onEvent = vi.fn(async () => { throw new Error('disk full'); });
    const res = await eventsApp({ onEvent }).request('/api/agent-runs/run-1/events', {
      method: 'POST', body: JSON.stringify({ type: 'x' }), headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(202);
    expect((await res.json()).accepted).toBe(true);
  });

  it('acknowledges (202) even when nothing durable is wired', async () => {
    const res = await eventsApp({}).request('/api/agent-runs/run-1/events', {
      method: 'POST', body: JSON.stringify({ type: 'x' }), headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(202);
  });

  it('maps AgentStateError to its HTTP code instead of swallowing it', async () => {
    const onEvent = vi.fn(async () => { throw new AgentStateError('RUN_NOT_FOUND', 'agent_run nope'); });
    const res = await eventsApp({ onEvent }).request('/api/agent-runs/nope/events', {
      method: 'POST', body: JSON.stringify({ type: 'x' }), headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(404);
  });
});
