/**
 * SA4E-411 Wave 2 (Gap #2) — Integration tests for /api/engine agent persistence
 * and state recovery routes using real createConfiguredApp + SQLite V6/V8 +
 * buildSnapshotFromIndex (ZERO mocked DB / ZERO mocked Hono).
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Hono } from 'hono';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { runMigrations } from '../../../engine/db/migrations.js';
import { buildSnapshotFromIndex } from '../../../engine/pipeline/snapshot-index-bridge.js';
import { verifyEventContiguity } from '../../../engine/agent/agent-state-recovery.js';
import { ModuleRegistry } from '../../../modules/ModuleRegistry.js';
import { silentLogger } from '../../../__tests__/sa4e-testkit.js';
import { signAccessJwt } from '../../../admin/db/jwt.js';
import { createConfiguredApp } from '../../HttpRouteRegistrar.js';

const PROJECT_ID = 'wave2-proj';
const OTHER_PROJECT = 'wave2-other';

function makeApp(db: SqliteAdapter, workspace: string): Hono {
  const logger = silentLogger();
  return createConfiguredApp({
    port: 0, host: '127.0.0.1', logger, registry: new ModuleRegistry(logger), version: 'test',
    engineDeps: { db: db as any, workspace },
  });
}

function authHeaders(projectId: string = PROJECT_ID): Record<string, string> {
  const token = signAccessJwt({ sub: 'dev-user', sid: 's1', pid: projectId });
  return { Authorization: `Bearer ${token}`, 'X-Project-Id': projectId, 'Content-Type': 'application/json' };
}

async function postJson(app: Hono, url: string, body: unknown, projectId = PROJECT_ID): Promise<Response> {
  return app.request(url, { method: 'POST', headers: authHeaders(projectId), body: JSON.stringify(body) });
}

async function patchJson(app: Hono, url: string, body: unknown, projectId = PROJECT_ID): Promise<Response> {
  return app.request(url, { method: 'PATCH', headers: authHeaders(projectId), body: JSON.stringify(body) });
}

function createTempWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-wave2-'));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src', 'app.ts'), 'export function runApp(): number { return 42; }\n', 'utf8');
  return dir;
}

async function seedMinimalFileAndBuildSnapshot(db: SqliteAdapter, workspace: string): Promise<string> {
  await db.runAsync(
    `INSERT INTO files (project_id, path, relative_path, language, content_hash, size_bytes, line_count)
     VALUES (?, ?, 'src/app.ts', 'typescript', 'hash-app-1', 48, 1)`,
    [PROJECT_ID, path.join(workspace, 'src', 'app.ts')],
  );
  const res = await buildSnapshotFromIndex(db as any, { projectId: PROJECT_ID, workspace, displayName: 'wave2-repo' });
  expect(res.status).toBe('READY');
  return res.snapshotId;
}

describe('SA4E-411 Wave 2: /api/engine agent persistence & state recovery', () => {
  let db: SqliteAdapter;
  let workspace: string;
  let app: Hono;

  beforeEach(async () => {
    workspace = createTempWorkspace();
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await runMigrations(db as any, PROJECT_ID);
    app = makeApp(db, workspace);
  });

  afterEach(async () => {
    if (db.isConnected()) await db.disconnect();
    fs.rmSync(workspace, { recursive: true, force: true });
  });

  it('rejects unauthenticated requests with 401 and returns 404 NO_READY_SNAPSHOT before indexing', async () => {
    const unauth = await app.request('/api/engine/sessions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    expect(unauth.status).toBe(401);

    const noSnap = await postJson(app, '/api/engine/sessions', {});
    expect(noSnap.status).toBe(404);
    expect(await noSnap.json()).toMatchObject({ data: null, error: { code: 'NO_READY_SNAPSHOT' } });
  });

  it('auto-resolves READY snapshot, persists run/plan/steps/approvals, resumes on a fresh app with 0 duplicate events', async () => {
    const readySnapId = await seedMinimalFileAndBuildSnapshot(db, workspace);

    // 1. Auto-resolve READY snapshot on POST /sessions
    const sessRes = await postJson(app, '/api/engine/sessions', { model_config_snapshot: { model: 'qwen-16k' } });
    expect(sessRes.status).toBe(201);
    const sessJson = await sessRes.json();
    expect(sessJson.error).toBeNull();
    expect(sessJson.data.indexSnapshotId).toBe(readySnapId);
    const { sessionId } = sessJson.data;

    // 2. Create run
    const runRes = await postJson(app, '/api/engine/runs', { session_id: sessionId });
    expect(runRes.status).toBe(201);
    const { runId } = (await runRes.json()).data;

    // 3. Save plan + approve
    const planRes = await postJson(app, `/api/engine/runs/${runId}/plans`, {
      objective: 'Wire Wave 2 persistence', acceptance_criteria: 'Resume works', version: 1,
    });
    expect(planRes.status).toBe(201);
    const { planId } = (await planRes.json()).data;
    expect((await patchJson(app, `/api/engine/runs/${runId}/plans/${planId}`, { status: 'APPROVED' })).status).toBe(200);

    // 4. Add steps + mark step 0 DONE
    const s0Res = await postJson(app, `/api/engine/runs/${runId}/steps`, { plan_id: planId, step_index: 0, input_ref: 'ref:0' });
    expect(s0Res.status).toBe(201);
    const step0Id = (await s0Res.json()).data.stepId;
    const s1Res = await postJson(app, `/api/engine/runs/${runId}/steps`, {
      plan_id: planId, step_index: 1, dependency_ids: [step0Id],
    });
    expect(s1Res.status).toBe(201);
    const step1Id = (await s1Res.json()).data.stepId;
    expect((await patchJson(app, `/api/engine/runs/${runId}/steps/${step0Id}`, { status: 'DONE' })).status).toBe(200);

    // 5. Request approval + decide + verify replay conflict (409)
    const apprRes = await postJson(app, `/api/engine/runs/${runId}/approvals`, { action: 'APPLY_PATCH', scope: 'src/app.ts' });
    expect(apprRes.status).toBe(201);
    const { approvalId } = (await apprRes.json()).data;
    const decRes = await postJson(app, `/api/engine/approvals/${approvalId}/decision`, { decision: 'APPROVED', decided_by: 'alice' });
    expect(decRes.status).toBe(200);
    const replay = await postJson(app, `/api/engine/approvals/${approvalId}/decision`, { decision: 'REJECTED' });
    expect(replay.status).toBe(409);
    expect((await replay.json()).error.code).toBe('APPROVAL_ALREADY_DECIDED');

    // 6. Restart simulation: BRAND-NEW app instance over the SAME DB calls GET /resume
    const restartedApp = makeApp(db, workspace);
    const resumeRes = await restartedApp.request(`/api/engine/runs/${runId}/resume`, { headers: authHeaders() });
    expect(resumeRes.status).toBe(200);
    const { data } = await resumeRes.json();
    expect(data.state.session.pinned_code_index_snapshot_id).toBe(readySnapId);
    expect(data.summary).toMatchObject({
      objective: 'Wire Wave 2 persistence', runStatus: 'RUNNING', planStatus: 'APPROVED',
      stepsTotal: 2, stepsDone: 1, lastDoneStepIndex: 0, nextStepIndex: 1, nextStepId: step1Id, pendingApprovalIds: [],
    });

    // 7. Verify NO duplicate agent_event rows (exact 1:1 with mutations + contiguous run_seq)
    const contiguity = await verifyEventContiguity(db as any, runId, PROJECT_ID);
    expect(contiguity.contiguous).toBe(true);
    expect(contiguity.duplicates).toEqual([]);
    const types = data.state.events.map((e: { type: string }) => e.type);
    expect(types).toEqual([
      'STATE_TRANSITION', 'RUN_STARTED', 'PLAN_CREATED', 'PLAN_STATUS',
      'STEP_ADDED', 'STEP_ADDED', 'STEP_STATUS', 'APPROVAL_REQUESTED', 'APPROVAL_DECIDED',
    ]);

    // 8. Finish run
    const finRes = await postJson(restartedApp, `/api/engine/runs/${runId}/finish`, { status: 'COMPLETED', reason: 'done' });
    expect(finRes.status).toBe(200);
    const afterFin = await (await restartedApp.request(`/api/engine/runs/${runId}/resume`, { headers: authHeaders() })).json();
    expect(afterFin.data.summary.runStatus).toBe('COMPLETED');
  });

  it('enforces tenant isolation on /resume and /approvals/:id/decision (404 for foreign JWT)', async () => {
    await seedMinimalFileAndBuildSnapshot(db, workspace);
    const { sessionId } = (await (await postJson(app, '/api/engine/sessions', {})).json()).data;
    const { runId } = (await (await postJson(app, '/api/engine/runs', { session_id: sessionId })).json()).data;
    const { approvalId } = (await (await postJson(app, `/api/engine/runs/${runId}/approvals`, {
      action: 'WRITE', scope: 'src/app.ts',
    })).json()).data;

    const foreignResume = await app.request(`/api/engine/runs/${runId}/resume`, { headers: authHeaders(OTHER_PROJECT) });
    expect(foreignResume.status).toBe(404);
    expect((await foreignResume.json()).error.code).toBe('RUN_NOT_FOUND');

    const foreignDecide = await postJson(app, `/api/engine/approvals/${approvalId}/decision`, { decision: 'APPROVED' }, OTHER_PROJECT);
    expect(foreignDecide.status).toBe(404);
    expect((await foreignDecide.json()).error.code).toBe('APPROVAL_NOT_FOUND');
  });
});
