/**
 * SA4E-411 Wave 6B — Real integration tests for:
 *  1. SA4E-425 Persistent SSE push stream (?follow=1) + clean AbortSignal teardown (0 leak).
 *  2. SA4E-416 Non-fatal audit writers (agent_tool_execution + retrieval_evidence) on tool calls.
 */

import { describe, it, expect, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Hono } from 'hono';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { runMigrations } from '../../../engine/db/migrations.js';
import { buildSnapshotFromIndex } from '../../../engine/pipeline/snapshot-index-bridge.js';
import { sha256Hex } from '../../../engine/security/patch-protocol.js';
import { getActiveRunSubscriberCount } from '../../../engine/agent/sse-live-hub.js';
import { AgentPersistenceService } from '../../../engine/agent/agent-persistence.js';
import { makeRetrievalDb, P as RETRIEVAL_PROJ } from '../../../engine/retrieval/__tests__/retrieval-fixtures.js';
import { ModuleRegistry } from '../../../modules/ModuleRegistry.js';
import { silentLogger } from '../../../__tests__/sa4e-testkit.js';
import { signAccessJwt } from '../../../admin/db/jwt.js';
import { createConfiguredApp } from '../../HttpRouteRegistrar.js';

const PROJ = 'wave6b-proj';
const ORIG = 'export const a = 1;\n';
const NEXT = 'export const a = 2;\n';
const DIFF = '--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1 @@\n-export const a = 1;\n+export const a = 2;';

const authHeaders = (projectId = PROJ): Record<string, string> => ({
  Authorization: `Bearer ${signAccessJwt({ sub: 'dev-6b', sid: 's6b', pid: projectId })}`,
  'X-Project-Id': projectId, 'Content-Type': 'application/json',
});

function makeApp(db: SqliteAdapter, workspace?: string): Hono {
  const logger = silentLogger();
  return createConfiguredApp({
    port: 0, host: '127.0.0.1', logger, registry: new ModuleRegistry(logger), version: 'test',
    engineDeps: { db: db as any, workspace, sseHeartbeatMs: 60 },
  });
}

async function readUntil(reader: ReadableStreamDefaultReader<Uint8Array>, predicate: (buf: string) => boolean, timeoutMs = 3000): Promise<string> {
  const dec = new TextDecoder();
  let buf = '';
  const deadline = Date.now() + timeoutMs;
  while (!predicate(buf)) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error(`SSE_TIMEOUT: buffer=${JSON.stringify(buf)}`);
    const chunk = await Promise.race([
      reader.read(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error('SSE_READ_TIMEOUT')), remaining)),
    ]);
    if (chunk.done) break;
    buf += dec.decode(chunk.value, { stream: true });
  }
  return buf;
}

const parseEvents = (raw: string) => raw.split('\n\n').filter((b) => b.trim().startsWith('id: ')).map((b) => {
  const [l0, l1] = b.split('\n');
  return { id: Number.parseInt(l0.replace('id: ', ''), 10), event: l1.replace('event: ', '') };
});

describe('SA4E-411 Wave 6B: Live SSE Push + Audit Writers', () => {
  const cleanups: Array<() => Promise<void> | void> = [];
  afterEach(async () => { while (cleanups.length) await cleanups.pop()!(); });

  it('SA4E-425: GET /events?follow=1 stays open, pushes live plan/patch events + keepalive, cleans up on abort', async () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-w6b-'));
    fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
    const fp = path.join(ws, 'src', 'a.ts');
    fs.writeFileSync(fp, ORIG, 'utf8');
    const db = new SqliteAdapter(':memory:');
    await db.connect();
    cleanups.push(async () => { if (db.isConnected()) await db.disconnect(); fs.rmSync(ws, { recursive: true, force: true }); });
    await runMigrations(db as any, PROJ);
    await db.runAsync(
      `INSERT INTO files (project_id, path, relative_path, language, content_hash, size_bytes, line_count) VALUES (?, ?, 'src/a.ts', 'typescript', ?, ?, 1)`,
      [PROJ, fp, sha256Hex(ORIG), Buffer.byteLength(ORIG, 'utf8')],
    );
    await buildSnapshotFromIndex(db as any, { projectId: PROJ, workspace: ws, displayName: 'w6b' });
    const app = makeApp(db, ws);
    const post = (u: string, b: unknown) => app.request(u, { method: 'POST', headers: authHeaders(), body: JSON.stringify(b) });
    const { sessionId } = (await (await post('/api/engine/sessions', {})).json()).data;
    const { runId } = (await (await post('/api/engine/runs', { session_id: sessionId })).json()).data;

    const ac = new AbortController();
    const res = await app.request(`/api/engine/runs/${runId}/events?follow=1`, { headers: authHeaders(), signal: ac.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(getActiveRunSubscriberCount(runId)).toBe(1);

    const reader = res.body!.getReader();
    const initial = await readUntil(reader, (s) => s.includes('event: RUN_STARTED'));
    expect(parseEvents(initial).map((e) => e.event)).toEqual(['STATE_TRANSITION', 'RUN_STARTED']);

    const [planRes, stageRes] = await Promise.all([
      post(`/api/engine/runs/${runId}/plans`, { objective: 'Live SSE test', version: 1 }),
      post(`/api/engine/runs/${runId}/patches/stage`, {
        workspace_id: 'ws-6b', base_revision: 'HEAD', file_path: 'src/a.ts',
        original_content_hash: sha256Hex(ORIG), diff: DIFF, expected_new_hash: sha256Hex(NEXT),
      }),
    ]);
    expect(planRes.status).toBe(201);
    expect(stageRes.status).toBe(201);

    const liveChunk = await readUntil(reader, (s) => s.includes('PLAN_CREATED') && s.includes('APPROVAL_REQUESTED') && s.includes(': keepalive'));
    const allEvents = parseEvents(initial + liveChunk);
    expect(allEvents.map((e) => e.event)).toEqual(expect.arrayContaining(['PLAN_CREATED', 'APPROVAL_REQUESTED']));
    const ids = allEvents.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(ids.map((_, i) => i + 1));

    ac.abort();
    await reader.cancel().catch(() => {});
    expect(getActiveRunSubscriberCount(runId)).toBe(0);
  });

  it('SA4E-416: POST /api/engine/search writes real agent_tool_execution & retrieval_evidence rows and stays non-fatal without active run', async () => {
    const db = await makeRetrievalDb();
    cleanups.push(async () => { if (db.isConnected()) await db.disconnect(); });
    const persistence = new AgentPersistenceService(db as any);
    const sessionId = await persistence.createSession(RETRIEVAL_PROJ, 'r1', 'c1', 'S1');
    const runId = await persistence.createRun(sessionId, RETRIEVAL_PROJ);
    const app = makeApp(db);

    const search = () => app.request('/api/engine/search', {
      method: 'POST', headers: authHeaders(RETRIEVAL_PROJ),
      body: JSON.stringify({ session_id: sessionId, index_snapshot_id: 'S1', query: 'authorization', limit: 5 }),
    });
    expect((await search()).status).toBe(200);

    const execRows = await db.allAsync<{ tool_name: string; status: string }>(
      `SELECT tool_name, status FROM agent_tool_execution WHERE agent_run_id = ?`, [runId],
    );
    expect(execRows.length).toBeGreaterThan(0);
    expect(execRows[0]).toEqual({ tool_name: 'search_symbols', status: 'OK' });

    const evRows = await db.allAsync<{ snapshot_id: string; result_refs: string }>(
      `SELECT snapshot_id, result_refs FROM retrieval_evidence WHERE agent_run_id = ?`, [runId],
    );
    expect(evRows.length).toBeGreaterThan(0);
    expect(evRows[0].snapshot_id).toBe('S1');
    expect(JSON.parse(evRows[0].result_refs).length).toBeGreaterThan(0);

    await persistence.finishRun(runId, RETRIEVAL_PROJ, 'COMPLETED');
    expect((await search()).status).toBe(200);
    expect((await db.allAsync(`SELECT id FROM agent_tool_execution WHERE agent_run_id = ?`, [runId])).length).toBe(execRows.length);
  });
});
