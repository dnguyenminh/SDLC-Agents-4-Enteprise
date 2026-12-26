/**
 * SA4E-481: Live TCP HTTP E2E-API suite using real `fetch()`.
 * Defaults to an ephemeral Hono + SQLite server on `127.0.0.1:0` (zero prod writes).
 * Set `E2E_BASE_URL` + `E2E_BEARER_TOKEN` to run read-only/dryRun smoke against a live server.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { signTestJwt, startEphemeralServer, type EphemeralEnv } from './sa4e-481-ephemeral-server.js';

const EXTERNAL_URL = process.env.E2E_BASE_URL || '';
const EXTERNAL_TOKEN = process.env.E2E_BEARER_TOKEN || '';
const PROJECT_ID = process.env.E2E_PROJECT_ID || 'sa4e';

let env: EphemeralEnv | null = null;
let baseUrl = '';
let adminToken = '';
let restrictedToken = '';

function authHeaders(token: string, extra?: Record<string, string>): Record<string, string> {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(extra ?? {}) };
}

function postJson(path: string, token: string, body: unknown, extra?: Record<string, string>): Promise<Response> {
  return fetch(`${baseUrl}${path}`, { method: 'POST', headers: authHeaders(token, extra), body: JSON.stringify(body) });
}

beforeAll(async () => {
  if (EXTERNAL_URL) {
    baseUrl = EXTERNAL_URL.replace(/\/$/, '');
    adminToken = EXTERNAL_TOKEN;
    restrictedToken = EXTERNAL_TOKEN;
    return;
  }
  env = await startEphemeralServer();
  baseUrl = env.baseUrl;
  adminToken = signTestJwt({ sub: 'admin-1', pid: PROJECT_ID, permissions: ['KB_MANAGE'] });
  restrictedToken = signTestJwt({ sub: 'outsider-1', project_ids: [], permissions: [] });
  await env.seedEntry({ refName: 'feat/live-1', scope: 'WORKSPACE', source: 'docs/live.md', content: 'secret sk-1234567890abcdef1234567890abcdef', userId: 'admin-1' });
  await env.seedEntry({ refName: 'feat/live-1', scope: 'WORKSPACE', source: null, content: 'scratch live', userId: 'admin-1' });
  await env.seedEntry({ refName: null, scope: 'PROJECT', source: 'docs/live.md', content: 'old main doc', userId: 'admin-1' });
  await env.seedEntry({ refName: null, scope: 'USER', source: 'notes/private.md', content: 'personal note', userId: 'admin-1' });
  await env.seedSnapshots(PROJECT_ID, 'feat/live-1');
});

afterAll(async () => {
  if (env) await env.close();
});

describe('SA4E-481 Live HTTP E2E-API', () => {
  it('GET /api/kb/refs/active returns 401 without token and 200 with bearer', async () => {
    const unauth = await fetch(`${baseUrl}/api/kb/refs/active?projectId=${PROJECT_ID}`);
    expect(unauth.status).toBe(401);
    const res = await fetch(`${baseUrl}/api/kb/refs/active?projectId=${PROJECT_ID}`, { headers: authHeaders(adminToken) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.refs)).toBe(true);
    if (!EXTERNAL_URL) {
      expect(body.total).toBe(1);
      expect(body.refs[0].refName).toBe('feat/live-1');
    }
  });

  it('POST /api/kb/refs/reconcile rejects empty activeRefs with 422', async () => {
    const res = await postJson('/api/kb/refs/reconcile', adminToken, { projectId: PROJECT_ID, activeRefs: [], dryRun: true });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error.code).toBe('KB_RECONCILE_EMPTY_REFS');
  });

  it('POST /api/kb/refs/reconcile enforces 50-ref batch cap', async () => {
    if (env) {
      for (let i = 0; i < 55; i += 1) {
        await env.seedEntry({ refName: `stale-${i}`, scope: 'WORKSPACE', source: `s-${i}.md`, content: `c-${i}`, userId: 'admin-1' });
      }
    }
    const res = await postJson('/api/kb/refs/reconcile', adminToken, { projectId: PROJECT_ID, activeRefs: ['main'], dryRun: true });
    expect(res.status).toBe(200);
    const body = await res.json();
    if (!EXTERNAL_URL) {
      expect(body.evaluatedRefs).toBeLessThanOrEqual(50);
      expect(body.truncated).toBe(true);
      expect(body.remainingCount).toBeGreaterThanOrEqual(5);
    }
  });

  it('POST /api/kb/refs/finalize dryRun:true is zero-write with obsoleteSnapshotCount', async () => {
    const res = await postJson('/api/kb/refs/finalize', adminToken, {
      projectId: PROJECT_ID, refName: 'feat/live-1', mergedInto: 'main', dryRun: true,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.dryRun).toBe(true);
    expect(body.auditId).toBeNull();
    expect(typeof body.obsoleteSnapshotCount).toBe('number');
    if (!EXTERNAL_URL) {
      expect(body.promoteCount).toBe(1);
      expect(body.supersedeCount).toBe(1);
      expect(body.archiveCount).toBe(1);
      expect(body.obsoleteSnapshotCount).toBe(1);
      expect(body.maskedOnPromoteCount).toBeGreaterThanOrEqual(1);
    }
  });

  it('NEW-01: non-admin actor with empty projectIds receives 403', async () => {
    if (EXTERNAL_URL) return;
    const rActive = await fetch(`${baseUrl}/api/kb/refs/active?projectId=${PROJECT_ID}`, { headers: authHeaders(restrictedToken) });
    expect(rActive.status).toBe(403);
    const rFin = await postJson('/api/kb/refs/finalize', restrictedToken, {
      projectId: PROJECT_ID, refName: 'feat/live-1', mergedInto: 'main', dryRun: true,
    });
    expect(rFin.status).toBe(403);
  });

  it('ephemeral-only: executes dryRun:false, replays idempotently, rejects 409 conflict', async () => {
    if (EXTERNAL_URL) return;
    const payload = { projectId: PROJECT_ID, refName: 'feat/live-1', mergedInto: 'main', dryRun: false };
    const r1 = await postJson('/api/kb/refs/finalize', adminToken, payload, { 'Idempotency-Key': 'live-idem-1' });
    expect(r1.status).toBe(200);
    const b1 = await r1.json();
    expect(b1.idempotentReplay).toBe(false);
    expect(typeof b1.auditId).toBe('number');
    expect(b1.maskedOnPromoteCount).toBeGreaterThanOrEqual(1);

    const r2 = await postJson('/api/kb/refs/finalize', adminToken, payload, { 'Idempotency-Key': 'live-idem-1' });
    expect(r2.status).toBe(200);
    expect((await r2.json()).idempotentReplay).toBe(true);

    const r3 = await postJson('/api/kb/refs/finalize', adminToken, { ...payload, mergedInto: 'develop' }, { 'Idempotency-Key': 'live-idem-1' });
    expect(r3.status).toBe(409);
    expect((await r3.json()).error.code).toBe('KB_IDEMPOTENCY_KEY_CONFLICT');
  });
});
