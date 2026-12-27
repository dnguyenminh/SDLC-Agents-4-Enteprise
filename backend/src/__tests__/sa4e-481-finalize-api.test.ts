/**
 * SA4E-481: Integration & E2E-API tests via Hono `app.request()` + `makeTempDb()`.
 * Covers active/finalize/reconcile REST routes, SEC-01/04/06/08/11, 3-tier verification,
 * RefGraceCleanupService, repo_key dedupe, and `runSnapshotRetention()` wiring.
 */
import { createHmac } from 'node:crypto';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeTempDb, silentLogger, type TempDb } from './sa4e-testkit.js';
import { countSnapshots, createV6SnapshotTables, seedRefPointer, seedSnapshot } from './helpers/v6-snapshot-fixture.js';
import { getJwtSecret } from '../admin/db/jwt.js';
import { runSnapshotRetention } from '../engine/db/snapshot-retention.js';
import { upsertKnowledgeEntry } from '../modules/memory/engine/crud-upsert.js';
import { RefFinalizeService } from '../modules/memory/refs/ref-finalize-service.js';
import { RefGraceCleanupService } from '../modules/memory/refs/ref-grace-cleanup.js';
import { ensureRefIsolationSchema } from '../modules/memory/refs/ref-isolation-schema-ensure.js';
import { MergeVerificationService, type GitRemoteVerifier } from '../modules/memory/refs/ref-merge-verifier.js';
import { createKbRefsRoutes } from '../server/routes/kb-refs-routes.js';
import { computeRepoKey } from '../shared/git-ref-normalizer.js';

let tmp: TempDb;
let app: Hono;
let remoteMerged = true;

function signJwt(payload: Record<string, unknown>): string {
  const hdr = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, ...payload })).toString('base64url');
  const sig = createHmac('sha256', getJwtSecret()).update(`${hdr}.${body}`).digest('base64url');
  return `${hdr}.${body}.${sig}`;
}

function authReq(path: string, token: string, init?: RequestInit): Promise<Response> {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) };
  return Promise.resolve(app.request(path, { ...init, headers }));
}

function postJson(path: string, token: string, body: unknown, extraHeaders?: Record<string, string>): Promise<Response> {
  return authReq(path, token, { method: 'POST', headers: extraHeaders, body: JSON.stringify(body) });
}

async function seedEntry(opts: {
  refName: string | null; scope: string; source: string | null;
  content: string; userId?: string; archived?: number; archivedAt?: string | null;
}): Promise<number> {
  const db = tmp.engine.getAdapter();
  const id = await upsertKnowledgeEntry(db, {
    project_id: 'sa4e', ref_name: opts.refName, scope: opts.scope as any, source: opts.source ?? undefined,
    content: opts.content, summary: opts.content.slice(0, 20), type: 'DECISION', user_id: opts.userId ?? 'owner-1',
  });
  if (opts.archived) {
    await db.runAsync('UPDATE knowledge_entries SET archived = 1, archived_at = ? WHERE id = ?', [opts.archivedAt ?? null, id]);
  }
  return id;
}

const ownerToken = () => signJwt({ sub: 'owner-1', pid: 'sa4e', permissions: [] });
const otherToken = () => signJwt({ sub: 'other-2', pid: 'sa4e', permissions: [] });
const adminToken = () => signJwt({ sub: 'admin-1', pid: 'sa4e', permissions: ['KB_MANAGE'] });

beforeEach(async () => {
  remoteMerged = true;
  tmp = await makeTempDb();
  const db = tmp.engine.getAdapter();
  await createV6SnapshotTables(db);
  await ensureRefIsolationSchema(db);
  const remote: GitRemoteVerifier = {
    verifyMerged: async () => (remoteMerged ? { merged: true, mergeCommitSha: 'abcdef1234567', mergedAt: '2026-12-27T00:00:00Z' } : { merged: false }),
  };
  app = new Hono();
  app.route('/api/kb/refs', createKbRefsRoutes({ db, logger: silentLogger(), finalizeService: new RefFinalizeService(db, new MergeVerificationService(remote)) }));
});

afterEach(async () => {
  delete process.env.KB_ALLOW_CLIENT_GIT_PROMOTION;
  await tmp.close();
});

describe('SA4E-481 GET /api/kb/refs/active', () => {
  it('returns 401 without bearer and includes projectEntryCount + mergeVerificationStatus', async () => {
    expect((await app.request('/api/kb/refs/active?projectId=sa4e')).status).toBe(401);
    await seedEntry({ refName: 'SA4E-481', scope: 'WORKSPACE', source: 'docs/a.md', content: 'ws' });
    await seedEntry({ refName: 'SA4E-481', scope: 'PROJECT', source: 'docs/b.md', content: 'proj' });
    await seedEntry({ refName: null, scope: 'USER', source: 'notes/p.md', content: 'personal' });
    const res = await authReq('/api/kb/refs/active?projectId=sa4e', ownerToken());
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.total).toBe(1);
    expect(body.refs[0]).toMatchObject({ refName: 'SA4E-481', workspaceEntryCount: 1, projectEntryCount: 1, mergeVerificationStatus: 'unknown' });
  });
});

describe('SA4E-481 POST /api/kb/refs/finalize', () => {
  it('dryRun is zero-write and reports obsoleteSnapshotCount + maskedOnPromoteCount', async () => {
    const db = tmp.engine.getAdapter();
    await seedEntry({ refName: 'feat-1', scope: 'WORKSPACE', source: 'docs/s.md', content: 'token sk-1234567890abcdef1234567890abcdef' });
    await seedSnapshot(db, { id: 's1', projectId: 'sa4e', status: 'READY', createdAt: '2026-12-01T00:00:00Z' });
    await seedSnapshot(db, { id: 's2', projectId: 'sa4e', status: 'READY', createdAt: '2026-12-02T00:00:00Z' });
    await seedSnapshot(db, { id: 's3', projectId: 'sa4e', status: 'READY', createdAt: '2026-12-03T00:00:00Z' });
    await seedRefPointer(db, 'sa4e', 'feat-1', 's1');
    const body = await (await postJson('/api/kb/refs/finalize', ownerToken(), { projectId: 'sa4e', refName: 'feat-1', mergedInto: 'main', dryRun: true })).json();
    expect(body).toMatchObject({ dryRun: true, promoteCount: 1, obsoleteSnapshotCount: 1, auditId: null });
    expect(body.maskedOnPromoteCount).toBeGreaterThanOrEqual(1);
    expect(await countSnapshots(db, 'sa4e')).toBe(3);
  });

  it('executes promote/supersede/archive, protects NULL notes, replays idempotently, rejects conflict', async () => {
    const db = tmp.engine.getAdapter();
    await seedEntry({ refName: null, scope: 'PROJECT', source: 'doc.md', content: 'old main doc' });
    await seedEntry({ refName: 'feat-2', scope: 'WORKSPACE', source: 'doc.md', content: 'new feat doc' });
    await seedEntry({ refName: 'feat-2', scope: 'WORKSPACE', source: null, content: 'scratch' });
    const noteId = await seedEntry({ refName: null, scope: 'USER', source: 'my-note', content: 'personal note' });
    const payload = { projectId: 'sa4e', refName: 'feat-2', mergedInto: 'main' };
    const b1 = await (await postJson('/api/kb/refs/finalize', ownerToken(), payload, { 'Idempotency-Key': 'k-1' })).json();
    expect(b1).toMatchObject({ promoteCount: 1, supersedeCount: 1, archiveCount: 1, idempotentReplay: false });
    const b2 = await (await postJson('/api/kb/refs/finalize', ownerToken(), payload, { 'Idempotency-Key': 'k-1' })).json();
    expect(b2.idempotentReplay).toBe(true);
    const r3 = await postJson('/api/kb/refs/finalize', ownerToken(), { ...payload, mergedInto: 'develop' }, { 'Idempotency-Key': 'k-1' });
    expect(r3.status).toBe(409);
    expect((await r3.json()).error.code).toBe('KB_IDEMPOTENCY_KEY_CONFLICT');
    const note = await db.getAsync<{ archived: number; scope: string }>('SELECT archived, scope FROM knowledge_entries WHERE id = ?', [noteId]);
    expect(note).toEqual({ archived: 0, scope: 'USER' });
    await expect(db.runAsync('UPDATE kb_ref_finalize_audit SET actor = ?', ['hack'])).rejects.toThrow(/append-only/);
    await expect(db.runAsync('DELETE FROM kb_ref_finalize_audit WHERE id = ?', [b1.auditId])).rejects.toThrow(/append-only/);
  });

  it('enforces SEC-01 403 for non-owner and multi-owner branches', async () => {
    await seedEntry({ refName: 'feat-own', scope: 'WORKSPACE', source: 'a.md', content: 'o1', userId: 'owner-1' });
    const body = { projectId: 'sa4e', refName: 'feat-own', mergedInto: 'main', dryRun: true };
    const noProjectToken = signJwt({ sub: 'owner-1', permissions: [] });
    expect((await postJson('/api/kb/refs/finalize', noProjectToken, body)).status).toBe(403);
    expect((await postJson('/api/kb/refs/finalize', otherToken(), body)).status).toBe(403);
    await seedEntry({ refName: 'feat-own', scope: 'WORKSPACE', source: 'b.md', content: 'o2', userId: 'other-2' });
    expect((await postJson('/api/kb/refs/finalize', ownerToken(), body)).status).toBe(403);
    expect((await postJson('/api/kb/refs/finalize', adminToken(), body)).status).toBe(200);
  });

  it('verifies 3-tier merge verification: client-git freshness and manual-override gate', async () => {
    remoteMerged = false;
    process.env.KB_ALLOW_CLIENT_GIT_PROMOTION = 'true';
    await seedEntry({ refName: 'feat-t2', scope: 'WORKSPACE', source: 't.md', content: 'x' });
    const stale = await postJson('/api/kb/refs/finalize', ownerToken(), {
      projectId: 'sa4e', refName: 'feat-t2', mergedInto: 'main',
      evidence: { mergeCheck: 'ancestor', checkedAt: '2020-01-01T00:00:00Z' },
    });
    expect(stale.status).toBe(409);
    const overrideRes = await postJson('/api/kb/refs/finalize', ownerToken(), { projectId: 'sa4e', refName: 'feat-t2', mergedInto: 'main', override: true });
    expect((await overrideRes.json()).verificationSource).toBe('manual-override');
  });
});

describe('SA4E-481 reconcile, grace cleanup, repo_key dedupe, retention', () => {
  it('reconcile returns 422 on empty activeRefs and enforces batch cap 50', async () => {
    const emptyRes = await postJson('/api/kb/refs/reconcile', ownerToken(), { projectId: 'sa4e', activeRefs: [] });
    expect(emptyRes.status).toBe(422);
    expect((await emptyRes.json()).error.code).toBe('KB_RECONCILE_EMPTY_REFS');
    for (let i = 0; i < 55; i++) await seedEntry({ refName: `b-${i}`, scope: 'WORKSPACE', source: `f-${i}.md`, content: `c-${i}` });
    const batch = await (await postJson('/api/kb/refs/reconcile', adminToken(), { projectId: 'sa4e', activeRefs: ['keep-me'], dryRun: true })).json();
    expect(batch).toMatchObject({ evaluatedRefs: 50, truncated: true, remainingCount: 5 });
  });

  it('RefGraceCleanupService deletes only expired archived WORKSPACE rows with non-NULL ref_name', async () => {
    await seedEntry({ refName: 'old-b', scope: 'WORKSPACE', source: 'old.md', content: 'old', archived: 1, archivedAt: '2026-12-01T00:00:00Z' });
    await seedEntry({ refName: 'new-b', scope: 'WORKSPACE', source: 'new.md', content: 'new', archived: 1, archivedAt: '2026-12-26T00:00:00Z' });
    await seedEntry({ refName: null, scope: 'WORKSPACE', source: 'null.md', content: 'null', archived: 1, archivedAt: '2026-12-01T00:00:00Z' });
    const res = await new RefGraceCleanupService(tmp.engine.getAdapter()).purgeExpired({ graceDays: 7, nowMs: Date.parse('2026-12-27T00:00:00Z') });
    expect(res.deletedCount).toBe(1);
  });

  it('enforces unique repo_key per project and wires runSnapshotRetention()', async () => {
    const db = tmp.engine.getAdapter();
    const rk = computeRepoKey('sa4e', 'core', 'https://github.com/org/repo.git');
    await db.runAsync('INSERT INTO repository (id, project_id, display_name, repo_key) VALUES (?, ?, ?, ?)', ['r1', 'sa4e', 'core', rk]);
    await expect(db.runAsync('INSERT INTO repository (id, project_id, display_name, repo_key) VALUES (?, ?, ?, ?)', ['r2', 'sa4e', 'wt', rk])).rejects.toThrow();
    await seedSnapshot(db, { id: 's1', projectId: 'sa4e', status: 'READY', createdAt: '2026-12-01T00:00:00Z' });
    await seedSnapshot(db, { id: 's2', projectId: 'sa4e', status: 'READY', createdAt: '2026-12-02T00:00:00Z' });
    await seedSnapshot(db, { id: 's3', projectId: 'sa4e', status: 'READY', createdAt: '2026-12-03T00:00:00Z' });
    const res = await runSnapshotRetention(db, { keepReady: 2, nowMs: Date.parse('2026-12-27T00:00:00Z') });
    expect(res.deletedSnapshots).toBe(1);
    expect(await countSnapshots(db, 'sa4e')).toBe(2);
  });
});
