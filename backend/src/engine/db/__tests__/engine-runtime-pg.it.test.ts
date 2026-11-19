/**
 * DEFECT-LIVE-07 — Full Engine V6/V8 Runtime E2E Integration Test on Live PostgreSQL 16.13.
 *
 * Strictly isolated inside a temporary schema `sa4e_pg_rt_<uuid>` (dropped CASCADE
 * in finally — NEVER touches `public`). Auto-skips when TEST_PG_URL is unset/unreachable.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it, expect } from 'vitest';
import { ensureEngineV6Pg } from '../../../database/schema-registry/ensure-engine-v6-pg.js';
import { buildSnapshotFromIndex } from '../../pipeline/snapshot-index-bridge.js';
import { embedSnapshotChunks } from '../../chunking/embedding-pipeline.js';
import { SnapshotRetrievalService } from '../../retrieval/snapshot-retrieval.js';
import { CoreAgentTools } from '../../agent-tools/core-tools.js';
import { SseEventTransport } from '../../agent/sse-stream.js';
import { sha256Hex } from '../../security/patch-protocol.js';
import { recordEngineToolAudit } from '../../../server/routes/engine-audit-hook.js';
import {
  createTestEngineApp, makeTestEmbedder, postJson, seedLegacyWorkspace, setupIsolatedPg,
  type IsolatedPgHarness,
} from './engine-runtime-pg.helpers.js';

const PROJECT_ID = 'proj-pg-rt';

async function verifySchemaAndFts(h: IsolatedPgHarness): Promise<void> {
  await ensureEngineV6Pg(h.adapter);
  await ensureEngineV6Pg(h.adapter);
  const tbl = await h.admin.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = $1 AND table_name = 'code_chunk_fts'`,
    [h.schema],
  );
  expect(tbl.rows).toHaveLength(1);
  const idx = await h.admin.query(
    `SELECT indexname FROM pg_indexes WHERE schemaname = $1 AND indexname = 'idx_code_chunk_fts_tsv'`,
    [h.schema],
  );
  expect(idx.rows).toHaveLength(1);
}

async function verifyToolsAndRetrieval(
  h: IsolatedPgHarness,
  snap: { snapshotId: string; repositoryId: string; commitId: string },
  sessionId: string,
  embedder: ReturnType<typeof makeTestEmbedder>,
  app: ReturnType<typeof createTestEngineApp>,
): Promise<void> {
  const retrieval = new SnapshotRetrievalService(h.adapter);
  const pin = { repository_id: snap.repositoryId, commit_id: snap.commitId, index_snapshot_id: snap.snapshotId };
  const loader = async (rel: string) => fs.readFileSync(path.join(h.workspace, rel), 'utf8');
  const tools = new CoreAgentTools(h.adapter, retrieval, embedder.embedFn, loader, () => embedder.toEmbedModel());

  const exactHits = await tools.searchSymbols(pin, { query: 'calculateTax', limit: 5 });
  expect(exactHits.data.some((s) => s.name === 'calculateTax')).toBe(true);
  const subHits = await tools.searchSymbols(pin, { query: 'Invoice', limit: 5 });
  expect(subHits.data.some((s) => s.name === 'computeInvoice')).toBe(true);
  expect((await tools.getFileSkeleton(pin, 'src/service.ts')).data.map((s) => s.name)).toContain('computeInvoice');
  expect((await tools.readCodeBlock(pin, 'src/service.ts', 1, 4)).data.content).toContain('computeInvoice');
  const svcSym = await h.adapter.getAsync<{ id: string }>(
    `SELECT id FROM code_symbol WHERE snapshot_id = ? AND name = 'computeInvoice'`, [snap.snapshotId]);
  expect((await tools.queryCallGraph(pin, svcSym!.id, 'CALLEES')).data.map((n) => n.name)).toContain('calculateTax');
  const taxSym = await h.adapter.getAsync<{ id: string }>(
    `SELECT id FROM code_symbol WHERE snapshot_id = ? AND name = 'calculateTax'`, [snap.snapshotId]);
  expect((await tools.queryCallGraph(pin, taxSym!.id, 'CALLERS')).data.map((n) => n.name)).toContain('computeInvoice');
  expect((await retrieval.discoverCategory(snap.snapshotId, 'build')).map((f) => f.relativePath)).toContain('package.json');
  const mapRes = await postJson(app, '/api/engine/repo-map', {
    session_id: sessionId, index_snapshot_id: snap.snapshotId, query: 'computeInvoice',
  });
  expect(mapRes.status).toBe(200);
  expect(mapRes.json.data.map).toContain('[REPOSITORY_MAP');
  expect(mapRes.json.data.map).toContain('src/service.ts');
}

async function verifyAgentPatchAndSse(
  h: IsolatedPgHarness,
  app: ReturnType<typeof createTestEngineApp>,
  sessionId: string,
  snapshotId: string,
  mathContent: string,
): Promise<void> {
  // Run + Plan + Steps (nested PG tx + SAVEPOINT + CURRENT_TIMESTAMP + JSONB dependency_ids)
  const runRes = await postJson(app, '/api/engine/runs', { session_id: sessionId });
  expect(runRes.status).toBe(201);
  const runId: string = runRes.json.data.runId;

  const planRes = await postJson(app, `/api/engine/runs/${runId}/plans`, { objective: 'Update tax rate' });
  expect(planRes.status).toBe(201);
  const planId: string = planRes.json.data.planId;
  const patchPlan = await app.request(`/api/engine/runs/${runId}/plans/${planId}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'APPROVED' }),
  });
  expect(patchPlan.status).toBe(200);

  const s0 = await postJson(app, `/api/engine/runs/${runId}/steps`, { plan_id: planId, step_index: 0 });
  const s1 = await postJson(app, `/api/engine/runs/${runId}/steps`, {
    plan_id: planId, step_index: 1, dependency_ids: [s0.json.data.stepId],
  });
  expect([s0.status, s1.status]).toEqual([201, 201]);
  await app.request(`/api/engine/runs/${runId}/steps/${s0.json.data.stepId}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'RUNNING' }),
  });
  const doneStep = await app.request(`/api/engine/runs/${runId}/steps/${s0.json.data.stepId}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'DONE' }),
  });
  expect(doneStep.status).toBe(200);

  // Audit hook (resolveActiveRun without rowid)
  await recordEngineToolAudit(h.adapter, {
    sessionId, snapshotId, projectId: PROJECT_ID, toolName: 'search_symbols',
    argsRef: { query: 'calculateTax' }, query: 'calculateTax', evidenceIds: ['ev-1'],
  });

  // Resume (7 loadRunState queries without rowid + PG JSONB dependency_ids parsing)
  const resumeRes = await app.request(`/api/engine/runs/${runId}/resume`);
  expect(resumeRes.status).toBe(200);
  const resumeJson = (await resumeRes.json()) as { data: { state: any; summary: any } };
  expect(resumeJson.data.summary.stepsDone).toBe(1);
  expect(resumeJson.data.summary.nextStepIndex).toBe(1);
  expect(resumeJson.data.state.toolExecutions.length).toBeGreaterThanOrEqual(1);

  // Staged Patch workflow: stage → approve → apply (lookupApplyIds without rowid)
  const updatedMath = `export function calculateTax(amount: number): number {\n  return amount * 0.12;\n}\n`;
  const diff = `--- a/src/math.ts\n+++ b/src/math.ts\n@@ -1,3 +1,3 @@\n export function calculateTax(amount: number): number {\n-  return amount * 0.1;\n+  return amount * 0.12;\n }\n`;
  const stageRes = await postJson(app, `/api/engine/runs/${runId}/patches/stage`, {
    file_path: 'src/math.ts',
    original_content_hash: sha256Hex(mathContent),
    expected_new_hash: sha256Hex(updatedMath),
    diff,
  });
  expect(stageRes.status).toBe(201);
  const { changeSetId, approvalId } = stageRes.json.data;
  const approveRes = await postJson(app, `/api/engine/approvals/${approvalId}/decision`, { decision: 'APPROVED' });
  expect(approveRes.status).toBe(200);
  const applyRes = await postJson(app, `/api/engine/runs/${runId}/patches/${changeSetId}/apply`, {});
  expect(applyRes.status).toBe(200);
  expect(applyRes.json.data.applied).toBe(true);
  expect(fs.readFileSync(path.join(h.workspace, 'src/math.ts'), 'utf8')).toBe(updatedMath);

  // SSE publish + Last-Event-ID replay
  const sse = new SseEventTransport(h.adapter);
  const cursorBefore = await sse.cursor(runId, PROJECT_ID);
  expect(cursorBefore).toBeGreaterThan(0);
  const publishedFrame = await sse.publish(runId, PROJECT_ID, 'PG_RUNTIME_CHECK', { ok: true });
  expect(publishedFrame).toContain('event: PG_RUNTIME_CHECK');
  const sseHttp = await app.request(`/api/engine/runs/${runId}/events`, {
    headers: { 'Last-Event-ID': String(cursorBefore) },
  });
  expect(sseHttp.status).toBe(200);
  expect(await sseHttp.text()).toContain('event: PG_RUNTIME_CHECK');

  // Finish run (CURRENT_TIMESTAMP + nested SAVEPOINT)
  const finRes = await postJson(app, `/api/engine/runs/${runId}/finish`, { status: 'COMPLETED' });
  expect(finRes.status).toBe(200);
}

describe('DEFECT-LIVE-07: Live PostgreSQL 16.13 Engine V6/V8 Full Runtime E2E', () => {
  it('runs schema, pipeline, sessions, repo-map, tools, persistence, staged patch, and SSE on live PG', async (ctx) => {
    const h = await setupIsolatedPg();
    if ('skipReason' in h) {
      ctx.skip(h.skipReason);
      return;
    }
    try {
      await verifySchemaAndFts(h);
      const { mathContent } = await seedLegacyWorkspace(h.adapter, h.workspace, PROJECT_ID);
      const embedder = makeTestEmbedder();
      const snap = await buildSnapshotFromIndex(h.adapter, {
        projectId: PROJECT_ID, workspace: h.workspace, displayName: 'pg-rt-repo', embedder,
      });
      expect(snap.status).toBe('READY');
      // Re-embed must reuse existing embedding_set (COUNT(*) string->number parity on PG)
      const reEmbed = await embedSnapshotChunks(
        h.adapter, snap.snapshotId, PROJECT_ID, await embedder.probeModelConfig(), embedder.embedFn,
      );
      expect(reEmbed.reused).toBe(true);

      const app = createTestEngineApp(h.adapter, h.workspace, PROJECT_ID, embedder);
      // Session via findRefReadySnapshot
      const sRef = await postJson(app, '/api/engine/sessions', {});
      expect(sRef.status).toBe(201);
      // Session via findFallbackReadySnapshot (0 rowid crash!)
      await h.adapter.runAsync(`DELETE FROM repository_ref_index_state WHERE repository_id = ?`, [snap.repositoryId]);
      const sFallback = await postJson(app, '/api/engine/sessions', {});
      expect(sFallback.status).toBe(201);
      const sessionId: string = sFallback.json.data.sessionId;

      await verifyToolsAndRetrieval(h, snap, sessionId, embedder, app);
      await verifyAgentPatchAndSse(h, app, sessionId, snap.snapshotId, mathContent);
    } finally {
      await h.cleanup();
    }
  }, 60_000);
});
