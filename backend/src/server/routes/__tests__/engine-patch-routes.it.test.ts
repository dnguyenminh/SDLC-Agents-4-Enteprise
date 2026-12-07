/**
 * SA4E-411 Wave 5 (Gap #5) — Integration tests for Safe Write Path
 * (Staged Patch + Sandbox + Durable SSE) using real createConfiguredApp,
 * real SQLite V6/V8, and a real temporary workspace on disk.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Hono } from 'hono';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { runMigrations } from '../../../engine/db/migrations.js';
import { buildSnapshotFromIndex } from '../../../engine/pipeline/snapshot-index-bridge.js';
import { makeTestEmbedder, TEST_EMBED_MODEL_KEY } from '../../../engine/chunking/__tests__/test-embedder.js';
import { sha256Hex } from '../../../engine/security/patch-protocol.js';
import { verifyEventContiguity } from '../../../engine/agent/agent-state-recovery.js';
import { ModuleRegistry } from '../../../modules/ModuleRegistry.js';
import { silentLogger } from '../../../__tests__/sa4e-testkit.js';
import { signAccessJwt } from '../../../admin/db/jwt.js';
import { createConfiguredApp } from '../../HttpRouteRegistrar.js';

const PROJECT_ID = 'wave5-proj';
const ORIG_CONTENT = 'export const version = 1;\nexport const flag = false;\n';
const NEXT_CONTENT = 'export const version = 2;\nexport const flag = false;\n';
const VALID_DIFF = [
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -1,2 +1,2 @@',
  '-export const version = 1;',
  '+export const version = 2;',
  ' export const flag = false;',
].join('\n');

function authHeaders(projectId = PROJECT_ID): Record<string, string> {
  const token = signAccessJwt({ sub: 'dev-user', sid: 's1', pid: projectId });
  return { Authorization: `Bearer ${token}`, 'X-Project-Id': projectId, 'Content-Type': 'application/json' };
}

function postJson(app: Hono, url: string, body: unknown, projectId = PROJECT_ID): Promise<Response> {
  return app.request(url, { method: 'POST', headers: authHeaders(projectId), body: JSON.stringify(body) });
}

function parseSseFrames(raw: string): Array<{ id: number; event: string; data: Record<string, unknown> }> {
  return raw.split('\n\n').filter((b) => b.trim()).map((block) => {
    const lines = block.split('\n');
    const id = Number.parseInt(lines[0].replace('id: ', ''), 10);
    const event = lines[1].replace('event: ', '');
    const data = JSON.parse(lines[2].replace('data: ', '')) as Record<string, unknown>;
    return { id, event, data };
  });
}

/**
 * Stage-H proof: the INJECTED deterministic embedder really produced the
 * persisted embedding rows (never the real ONNX model), and the embedding count
 * matches the chunk count — the very invariant Stage I validates.
 */
async function expectInjectedEmbedderRows(db: SqliteAdapter, snapshotId: string): Promise<void> {
  const chunks = Number((await db.getAsync<{ c: number }>(
    `SELECT COUNT(*) AS c FROM code_chunk WHERE snapshot_id = ?`, [snapshotId]))?.c ?? 0);
  const embeddings = Number((await db.getAsync<{ c: number }>(
    `SELECT COUNT(*) AS c FROM code_embedding e JOIN embedding_set s ON s.id = e.embedding_set_id
     WHERE s.code_index_snapshot_id = ?`, [snapshotId]))?.c ?? 0);
  const modelKeys = await db.allAsync<{ model_key: string }>(
    `SELECT model_key FROM embedding_set WHERE code_index_snapshot_id = ?`, [snapshotId]);
  expect(chunks).toBeGreaterThan(0);
  expect(embeddings).toBe(chunks);
  expect(modelKeys.map((r) => r.model_key)).toEqual([TEST_EMBED_MODEL_KEY]);
}

describe('SA4E-411 Wave 5: Safe Write Path + Sandbox + Durable SSE', () => {
  let db: SqliteAdapter;
  let workspace: string;
  let targetFile: string;
  let app: Hono;
  let runId: string;

  beforeEach(async () => {
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-wave5-'));
    fs.mkdirSync(path.join(workspace, 'src'), { recursive: true });
    targetFile = path.join(workspace, 'src', 'app.ts');
    fs.writeFileSync(targetFile, ORIG_CONTENT, 'utf8');

    db = new SqliteAdapter(':memory:');
    await db.connect();
    await runMigrations(db as any, PROJECT_ID);
    const fileRow = await db.runAsync(
      `INSERT INTO files (project_id, path, relative_path, language, content_hash, size_bytes, line_count)
       VALUES (?, ?, 'src/app.ts', 'typescript', ?, ?, 2)`,
      [PROJECT_ID, targetFile, sha256Hex(ORIG_CONTENT), Buffer.byteLength(ORIG_CONTENT, 'utf8')],
    );
    // A legacy symbol makes Stage D project it and Stage H chunk + embed it, so
    // the snapshot really owns embedding rows (proof: the injected embedder ran).
    await db.runAsync(
      `INSERT INTO symbols (project_id, file_id, name, kind, signature, start_line, end_line)
       VALUES (?, ?, 'version', 'variable', 'export const version: number', 1, 1)`,
      [PROJECT_ID, Number(fileRow.lastInsertRowid)],
    );
    const embedder = makeTestEmbedder();
    const snap = await buildSnapshotFromIndex(db as any, {
      projectId: PROJECT_ID, workspace, displayName: 'w5', embedder,
    });
    expect(snap.status).toBe('READY');
    await expectInjectedEmbedderRows(db, snap.snapshotId);

    const logger = silentLogger();
    app = createConfiguredApp({
      port: 0, host: '127.0.0.1', logger, registry: new ModuleRegistry(logger), version: 'test',
      engineDeps: { db: db as any, workspace },
    });
    const sess = await (await postJson(app, '/api/engine/sessions', {})).json();
    const run = await (await postJson(app, '/api/engine/runs', { session_id: sess.data.sessionId })).json();
    runId = run.data.runId;
  });

  afterEach(async () => {
    if (db.isConnected()) await db.disconnect();
    fs.rmSync(workspace, { recursive: true, force: true });
  });

  function stageBody() {
    return {
      workspace_id: 'ws-w5',
      base_revision: 'HEAD',
      file_path: 'src/app.ts',
      original_content_hash: sha256Hex(ORIG_CONTENT),
      diff: VALID_DIFF,
      expected_new_hash: sha256Hex(NEXT_CONTENT),
      requested_by: 'dev-agent',
    };
  }

  it('stages without modifying disk, blocks unapproved apply (403), applies atomically after approval, and replays SSE cleanly', async () => {
    const hashBefore = sha256Hex(fs.readFileSync(targetFile, 'utf8'));
    const stageRes = await postJson(app, `/api/engine/runs/${runId}/patches/stage`, stageBody());
    expect(stageRes.status).toBe(201);
    const { changeSetId, approvalId, status } = (await stageRes.json()).data;
    expect(status).toBe('OPEN');
    expect(approvalId).toBeTruthy();
    expect(sha256Hex(fs.readFileSync(targetFile, 'utf8'))).toBe(hashBefore);

    const sseAfterStage = await app.request(`/api/engine/runs/${runId}/events`, { headers: authHeaders() });
    const stageFrames = parseSseFrames(await sseAfterStage.text());
    const approvalReqFrames = stageFrames.filter((f) => f.event === 'APPROVAL_REQUESTED');
    expect(approvalReqFrames).toHaveLength(1);
    const cursorAtStage = stageFrames[stageFrames.length - 1].id;

    // Unapproved apply MUST fail 403 NOT_APPROVED, tree unchanged
    const unapproved = await postJson(app, `/api/engine/runs/${runId}/patches/${changeSetId}/apply`, { approval_id: approvalId });
    expect(unapproved.status).toBe(403);
    expect((await unapproved.json()).error.code).toBe('NOT_APPROVED');
    expect(sha256Hex(fs.readFileSync(targetFile, 'utf8'))).toBe(hashBefore);

    // Approve + apply -> atomic write to disk
    const approveRes = await postJson(app, `/api/engine/approvals/${approvalId}/decision`, { run_id: runId, decision: 'APPROVED' });
    expect(approveRes.status).toBe(200);
    const applyRes = await postJson(app, `/api/engine/runs/${runId}/patches/${changeSetId}/apply`, { approval_id: approvalId });
    expect(applyRes.status).toBe(200);
    expect((await applyRes.json()).data).toMatchObject({ status: 'APPLIED', applied: true, newHash: sha256Hex(NEXT_CONTENT) });
    expect(fs.readFileSync(targetFile, 'utf8')).toBe(NEXT_CONTENT);

    // Re-applying MUST fail 409 ALREADY_APPLIED
    const replayApply = await postJson(app, `/api/engine/runs/${runId}/patches/${changeSetId}/apply`, { approval_id: approvalId });
    expect(replayApply.status).toBe(409);

    // Durable SSE replay from Last-Event-ID: 0 gaps, 0 duplicates
    const sseReplay = await app.request(`/api/engine/runs/${runId}/events`, {
      headers: { ...authHeaders(), 'Last-Event-ID': String(cursorAtStage) },
    });
    expect(sseReplay.status).toBe(200);
    const replayFrames = parseSseFrames(await sseReplay.text());
    expect(replayFrames.map((f) => f.event)).toEqual(['APPROVAL_DECIDED', 'PATCH_APPLIED']);
    expect(replayFrames.map((f) => f.id)).toEqual([cursorAtStage + 1, cursorAtStage + 2]);
    const contiguity = await verifyEventContiguity(db as any, runId, PROJECT_ID);
    expect(contiguity.contiguous).toBe(true);
    expect(contiguity.duplicates).toEqual([]);
  });

  it('rejects stale-base drift at apply time with 409 STALE_BASE and supports discard + PATCH_DISCARDED event', async () => {
    const s1 = (await (await postJson(app, `/api/engine/runs/${runId}/patches/stage`, stageBody())).json()).data;
    await postJson(app, `/api/engine/approvals/${s1.approvalId}/decision`, { run_id: runId, decision: 'APPROVED' });
    fs.writeFileSync(targetFile, 'export const drifted = 999;\n', 'utf8');

    const staleRes = await postJson(app, `/api/engine/runs/${runId}/patches/${s1.changeSetId}/apply`, { approval_id: s1.approvalId });
    expect(staleRes.status).toBe(409);
    expect((await staleRes.json()).error.code).toBe('STALE_BASE');
    expect(fs.readFileSync(targetFile, 'utf8')).toBe('export const drifted = 999;\n');

    const discRes = await postJson(app, `/api/engine/runs/${runId}/patches/${s1.changeSetId}/discard`, { reason: 'stale rebase' });
    expect(discRes.status).toBe(200);
    expect((await discRes.json()).data).toMatchObject({ changeSetId: s1.changeSetId, status: 'DISCARDED' });
    const events = parseSseFrames(await (await app.request(`/api/engine/runs/${runId}/events`, { headers: authHeaders() })).text());
    expect(events.some((e) => e.event === 'PATCH_DISCARDED')).toBe(true);
  });

  });
