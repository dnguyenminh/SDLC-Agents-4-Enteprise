import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { Hono } from 'hono';
import pino from 'pino';
import { SqliteAdapter } from '../../src/database/adapters/SqliteAdapter.js';
import { FileStatusRepository } from '../../src/database/repositories/FileStatusRepository.js';
import { IndexOperationRepository } from '../../src/database/repositories/IndexOperationRepository.js';
import type { SyncCodeResult } from '../../src/modules/memory/dispatchers/sync-code.js';
import type { ModuleRegistry } from '../../src/modules/ModuleRegistry.js';
import { registerIndexRoutes, clearIndexPermissionCache } from '../../src/server/routes/api-index.js';
import {
  initAdapters, getUserByUsername, createSession, invalidateSession,
} from '../../src/admin/admin-db.js';
import {
  createFileStatusSchema, createSyncRaceApp, createSyncRaceSchema, seedSyncRaceData,
} from './sa4e-449-fixtures.js';

const PROJECT = 'sa4e-449-api-it';
const logger = pino({ level: 'silent' });
let bearerToken = '';
let authUserId = '';

beforeAll(async () => {
  await initAdapters();
  const admin = await getUserByUsername('admin');
  expect(admin).toBeDefined();
  authUserId = admin!.userId;
  const session = await createSession(authUserId, 'SA4E-449 IT');
  bearerToken = session.token;
});

afterAll(async () => {
  if (bearerToken) await invalidateSession(bearerToken);
});

describe('SA4E-449 file-status API (real Hono + SQLite + auth)', () => {
  let app: Hono;
  let adapter: SqliteAdapter;
  let repo: FileStatusRepository;

  beforeEach(async () => {
    adapter = new SqliteAdapter(':memory:');
    await adapter.connect();
    await createFileStatusSchema(adapter);
    repo = new FileStatusRepository(adapter);

    const codeIntel = {
      status: 'ready',
      getIndexer: () => ({ getAdapter: () => adapter }),
    };
    const registry = {
      getModule: (name: string) => name === 'codeIntel' ? codeIntel : undefined,
    } as unknown as ModuleRegistry;
    app = new Hono();
    registerIndexRoutes(app, registry, logger);
    clearIndexPermissionCache();
  });

  afterEach(async () => {
    await adapter.disconnect();
  });

  async function seed(id: string, status: 'INDEXED' | 'FAILED', attempts: number): Promise<void> {
    await repo.upsert({
      id,
      user_id: 'it-user',
      project_id: PROJECT,
      relative_path: `${id}.ts`,
      checksum: `checksum-${id}`,
      status,
      attempts,
      last_error: status === 'FAILED' ? `error-${id}` : null,
    });
  }

  /** Invoke mem_sync_code through the real Hono MCP route. */
  async function invokeSync(syncApp: Hono): Promise<SyncCodeResult> {
    const res = await syncApp.request('/mcp/tools/call', {
      method: 'POST',
      headers: {
        'X-API-Key': process.env.CODE_INTEL_API_KEY!,
        'Content-Type': 'application/json',
        'X-Project-Id': PROJECT,
      },
      body: JSON.stringify({ tool_name: 'mem_sync_code', arguments: {} }),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.isError).not.toBe(true);
    return JSON.parse(body.content[0].text) as SyncCodeResult;
  }

  /** Count persisted CODE_ENTITY rows to detect premature or completed sync. */
  async function countCodeEntities(): Promise<number> {
    const row = await adapter.getAsync<{ count: number }>(
      "SELECT COUNT(*) AS count FROM knowledge_entries WHERE type = 'CODE_ENTITY'",
    );
    return row?.count ?? 0;
  }

  it('TQ-001: GET /api/index/file-status filters and returns persisted status', async () => {
    await seed('failed-one', 'FAILED', 2);
    await seed('indexed-one', 'INDEXED', 0);

    const res = await app.request(`/api/index/file-status?projectId=${PROJECT}&status=FAILED`, {
      headers: { Authorization: `Bearer ${bearerToken}`, 'X-Project-Id': PROJECT },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.total).toBe(1);
    expect(body.files).toHaveLength(1);
    expect(body.files[0]).toMatchObject({
      fileId: 'failed-one',
      projectId: PROJECT,
      relativePath: 'failed-one.ts',
      status: 'FAILED',
      attempts: 2,
      lastError: 'error-failed-one',
    });
    expect(body.summary).toMatchObject({ FAILED: 1, INDEXED: 1, PENDING: 0 });
  });

  it('TQ-001: POST /api/index/retry-failed resets only eligible FAILED rows', async () => {
    await seed('retryable', 'FAILED', 2);
    await seed('exhausted', 'FAILED', 5);
    await seed('already-indexed', 'INDEXED', 0);

    const res = await app.request('/api/index/retry-failed', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        projectId: PROJECT,
        fileIds: ['retryable', 'exhausted', 'already-indexed'],
      }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      retried: 1,
      message: 'Retry triggered for 1 failed files',
    });
    expect(await repo.findByPath(PROJECT, 'retryable.ts')).toMatchObject({
      status: 'PENDING', attempts: 0, last_error: null,
    });
    expect(await repo.findByPath(PROJECT, 'exhausted.ts')).toMatchObject({
      status: 'FAILED', attempts: 5, last_error: 'error-exhausted',
    });
    expect(await repo.findByPath(PROJECT, 'already-indexed.ts')).toMatchObject({
      status: 'INDEXED', attempts: 0,
    });
  });

  it('TQ-001: mem_sync_code blocks during indexing and syncs after completion', async () => {
    await createSyncRaceSchema(adapter);
    await seedSyncRaceData(adapter, 'api-key-user', PROJECT);
    const operations = new IndexOperationRepository(adapter);
    await operations.create({
      id: 'race-op', user_id: 'api-key-user', project_id: PROJECT,
      status: 'running', current: 1, total: 3,
    });
    const syncApp = createSyncRaceApp(adapter);
    expect(await invokeSync(syncApp)).toMatchObject({ status: 'indexing', pending: 2 });
    expect(await countCodeEntities()).toBe(0);
    await operations.updateStatus('race-op', 'completed');
    expect(await invokeSync(syncApp)).toMatchObject({ status: 'completed', symbolCount: 1 });
    expect(await countCodeEntities()).toBe(1);
    expect(await repo.findByPath(PROJECT, 'src/race.ts')).toMatchObject({
      status: 'SYNCED', synced_at: expect.any(String),
    });
  });
});
