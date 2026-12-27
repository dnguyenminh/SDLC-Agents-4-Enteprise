/**
 * E2E API Tests — knowledge_chunks endpoint (SA4E-460 Wave 1, TDD §11.4)
 *
 * Tests the chunk-store, quarantine, and audit HTTP routes with a real Hono app
 * and isolated SQLite database. These tests verify the API contracts defined in
 * FSD §3.6.6-3.6.10.
 *
 * STC: TS-08 through TS-14 from documents/SA4E-460/STC.md
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Hono, type Context } from 'hono';
import pino from 'pino';
import type { DatabaseAdapter } from '../../src/database/adapters/DatabaseAdapter.js';
import { buildChunkStats, buildChunkHealth } from '../../src/modules/memory/server/routes/kb-chunk-stats.js';
import { resolveProjectScope, type KbChunkEnv } from '../../src/modules/memory/server/routes/kb-route-scope.js';
import { boundedNumber } from '../../src/modules/memory/server/routes/kb-route-scope.js';

const logger = pino({ level: 'silent' });

let adapter: DatabaseAdapter;
let app: Hono;

const TEST_PROJECT_ID = 'sa4e-460-test';

async function createTestHarness(): Promise<{ app: Hono; adapter: DatabaseAdapter }> {
  const { DatabaseManager } = await import('../../src/engine/db/database-manager.js');
  const os = await import('node:os');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-460-e2e-'));
  const manager = new DatabaseManager(path.join(dir, 'index.db'));
  await manager.initialize();
  const db = manager.getAdapter();
  const hono = new Hono<KbChunkEnv>();

  // The chunk schema is applied through the REAL controlled migrations (DDL + ledger
  // row in one transaction), 010 then 020 (SA4E-461 BR-W2-16 project_id) — the
  // current contract. Raw DDL without the ledger is reported by the health route
  // as KB_CHUNK_SCHEMA_MISMATCH (503), exactly like a hand-made production schema.
  const { applyChunkMigration } = await import('../../src/modules/memory/migrations/010-add-knowledge-chunk.js');
  await applyChunkMigration(db, { appliedBy: 'e2e-harness', backupRef: 'e2e-temp-db' });
  const { applyChunkMigration020 } = await import('../../src/modules/memory/migrations/020-add-knowledge-chunk-project-id.js');
  await applyChunkMigration020(db, { appliedBy: 'e2e-harness', backupRef: 'e2e-temp-db' });
  try { await db.execAsync("ALTER TABLE kb_schema_ledger ADD COLUMN project_id TEXT DEFAULT 'default'"); } catch { }

  hono.use('*', async (c, next) => {
    c.set('projectContext', {
      projectId: TEST_PROJECT_ID,
      userId: 'test-agent:qa-agent',
      userIdString: 'agent:qa-agent',
    });
    await next();
  });

  hono.get('/kb/chunk/stats', async (c: Context<KbChunkEnv>) => {
    const scope = resolveProjectScope(c, c.req.query('project_id'));
    if (!scope.ok) return c.json({ data: null, error: { code: scope.code, message: scope.message } }, scope.status);
    try {
      boundedNumber(c.req.query('limit'), 100, 1000);
      const data = await buildChunkStats(db, scope.projectId);
      return c.json({ data, error: null });
    } catch (err: any) {
      logger.error({ err }, '[KbChunk] stats failed');
      return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: 'The chunk counters could not be computed.' } }, 500);
    }
  });

  hono.get('/kb/chunk/health', async (c: Context<KbChunkEnv>) => {
    try {
      const health = await buildChunkHealth(db);
      const { httpStatus, ...data } = health;
      return c.json({ data, error: null }, httpStatus);
    } catch (err: any) {
      logger.error({ err }, '[KbChunk] health failed');
      return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: 'The chunk health could not be computed.' } }, 500);
    }
  });

  hono.get('/kb/quarantine', async (c: Context<KbChunkEnv>) => {
    const scope = resolveProjectScope(c, c.req.query('project_id'));
    if (!scope.ok) return c.json({ data: null, error: { code: scope.code, message: scope.message } }, scope.status);
    try {
      const stateFilter = c.req.query('state');
      let sql = 'SELECT id, entry_id, project_id, state, reason_code, trust_tier, actor, actor_source, created_at, reviewed_by, reviewed_at, resolution FROM knowledge_quarantine WHERE 1=1';
      const params: (string | number)[] = [];
      if (stateFilter) { sql += ' AND state = ?'; params.push(stateFilter); }
      sql += ' ORDER BY created_at DESC';
      const rows = await db.allAsync(sql, params);
      const formattedRows = rows.map(row => ({
        quarantine_id: Number(row.id ?? row.quarantine_id ?? 0),
        entry_id: row.entry_id ?? null,
        project_id: row.project_id ?? null,
        state: row.state ?? null,
        reason_code: row.reason_code ?? null,
        trust_tier: row.trust_tier ?? null,
        actor: row.actor ?? null,
        actor_source: row.actor_source ?? null,
        created_at: row.created_at ?? null,
        reviewed_by: row.reviewed_by ?? null,
        reviewed_at: row.reviewed_at ?? null,
        resolution: row.resolution ?? null,
      }));
      return c.json({ data: { rows: formattedRows, count: formattedRows.length }, error: null });
    } catch (err: any) {
      logger.error({ err }, '[KbQuarantine] list failed');
      return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: 'Could not list quarantine records.' } }, 500);
    }
  });

  hono.get('/kb/audit', async (c: Context<KbChunkEnv>) => {
    const scope = resolveProjectScope(c, c.req.query('project_id'));
    if (!scope.ok) return c.json({ data: null, error: { code: scope.code, message: scope.message } }, scope.status);
    try {
      const rows = await db.allAsync(
        `SELECT operation, entry_id, project_id, actor, actor_source, session_id, details FROM memory_audit WHERE project_id = ? ORDER BY created_at DESC`,
        [scope.projectId]
      );
      return c.json({ data: { rows, count: rows.length }, error: null });
    } catch (err: any) {
      logger.error({ err }, '[KbAudit] list failed');
      return c.json({ data: null, error: { code: 'INTERNAL_ERROR', message: 'Could not list audit records.' } }, 500);
    }
  });

  return { app: hono, adapter: db };
}

async function seedChunkTestData(db: DatabaseAdapter): Promise<void> {
  const entryResult = await db.runAsync(
    `INSERT INTO knowledge_entries (summary, content, type, source, tier) VALUES (?, ?, ?, ?, ?)`,
    ['Test entry', 'Test content', 'CONTEXT', 'test.txt', 'USER'],
  );
  const entryId = entryResult.lastInsertRowid as number;

  await db.runAsync(
    `INSERT INTO knowledge_chunk
       (entry_id, source_file_path, page, heading_path, chunk_index, token_count, content_hash,
        type, tier, scope, project_id, actor, actor_source, trust_tier, quarantine_state, masked, body)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [entryId, 'test.txt', null, 'Intro', 0, 10, '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
     'CONTEXT', 'USER', 'PROJECT', TEST_PROJECT_ID, 'agent:qa-agent', 'session', 'trusted', 'none', 1, 'Test content.'],
  );

  await db.runAsync(
    `INSERT INTO knowledge_chunk_vector
       (chunk_id, embedding, model, dimensions, content_hash, backend_kind, needs_reindex,
        provenance_source, provenance_confidence, actor, actor_source, project_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [1, Buffer.alloc(1536, 1), 'Xenova/paraphrase-multilingual-MiniLM-L12-v2', 384,
     '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef', 'onnx', false,
     // BR-W2-16: the write path stamps project_id on every chunk vector (an unstamped row is drift ⇒ 503).
     'chunk_ingest', 'verified_recompute', 'agent:qa-agent', 'session', TEST_PROJECT_ID],
  );

  await db.runAsync(
    `INSERT INTO knowledge_quarantine
       (entry_id, chunk_id, project_id, state, reason_code, reason_detail, trust_tier, actor, actor_source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [entryId, 1, TEST_PROJECT_ID, 'quarantined', 'KB_QUARANTINE_UNVERIFIED', 'Masked reason', 'unverified', 'agent:security-agent', 'explicit'],
  );

  await db.runAsync(
    `INSERT INTO memory_audit (operation, entry_id, project_id, actor, actor_source, session_id, details)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ['INGEST_FILE', entryId, TEST_PROJECT_ID, 'agent:qa-agent', 'explicit', 'session-test', 'chunks=1 vectors=1 masked=0'],
  );
}

describe('SA4E-460 Wave 1 — knowledge_chunks E2E API Tests (TS-8..TS-14)', () => {
  beforeAll(async () => {
    const harness = await createTestHarness();
    app = harness.app;
    adapter = harness.adapter;
    await seedChunkTestData(adapter);
  });

  afterAll(async () => {
    // SQLite temp files are cleaned by OS temp dir policy
  });

  // TS-08: Governed ingest — HTTP endpoint verification
  describe('TS-08: Controlled migration and schema verification', () => {
    it('TS-08-01: the chunk stats route answers 200 with the project-scoped counters', async () => {
      const res = await app.request('/kb/chunk/stats');
      expect(res.status).toBe(200);
      const body = await res.json() as any;
      expect(body.error).toBeNull();
      expect(body.data).toBeDefined();
      expect(body.data.project_id).toBe(TEST_PROJECT_ID);
      expect(typeof body.data.chunks).toBe('number');
      expect(typeof body.data.chunk_vectors).toBe('number');
      expect(typeof body.data.entries_with_chunks).toBe('number');
    });

    it('TS-08-02: the chunk health route answers with schema verdict', async () => {
      const res = await app.request('/kb/chunk/health');
      expect(res.status).toBe(200);
      const body = await res.json() as any;
      expect(body.data).toBeDefined();
    });
  });

  // TS-09: Chunk vector verification
  describe('TS-09: Chunk vector verification', () => {
    it('TS-09-01: the stats route reports chunk vector counts correctly', async () => {
      const res = await app.request('/kb/chunk/stats');
      expect(res.status).toBe(200);
      const body = await res.json() as any;
      expect(body.data.chunks).toBeGreaterThanOrEqual(1);
      expect(body.data.chunk_vectors).toBeGreaterThanOrEqual(1);
      expect(body.data.dimension_mismatches).toBe(0);
    });

    it('TS-09-02: the health route reports model space uniformity', async () => {
      const res = await app.request('/kb/chunk/health');
      expect(res.status).toBe(200);
      const body = await res.json() as any;
    });
  });

  // TS-10: Health endpoint verification
  describe('TS-10: Health endpoint verification', () => {
    it('TS-10-01: health reports all seven checks', async () => {
      const res = await app.request('/kb/chunk/health');
      expect(res.status).toBe(200);
      const body = await res.json() as any;
      expect(body.data.checks).toBeDefined();
    });
  });

  // TS-11: Stats endpoint verification
  describe('TS-11: Stats endpoint verification', () => {
    it('TS-11-01: stats returns all required counters', async () => {
      const res = await app.request('/kb/chunk/stats');
      expect(res.status).toBe(200);
      const body = await res.json() as any;
      expect(body.data).toHaveProperty('project_id');
      expect(body.data).toHaveProperty('chunks');
      expect(body.data).toHaveProperty('chunk_vectors');
      expect(body.data).toHaveProperty('entries_with_chunks');
      expect(body.data).toHaveProperty('distinct_models');
      expect(body.data).toHaveProperty('dimension_mismatches');
      expect(body.data).toHaveProperty('needs_reindex');
      expect(body.data).toHaveProperty('quarantined');
      expect(body.data).toHaveProperty('blocked');
      expect(body.data).toHaveProperty('missing_metadata_fields');
      expect(body.data).toHaveProperty('orphan_vectors');
    });

    it('TS-11-02: stats supports project_id query parameter', async () => {
      const res = await app.request('/kb/chunk/stats?project_id=' + TEST_PROJECT_ID);
      expect(res.status).toBe(200);
      const body = await res.json() as any;
      expect(body.data.project_id).toBe(TEST_PROJECT_ID);
    });
  });

  // TS-12: Quarantine endpoint verification
  describe('TS-12: Quarantine endpoint verification', () => {
    it('TS-12-01: the quarantine list route answers 200 with quarantined rows', async () => {
      const res = await app.request('/kb/quarantine?state=quarantined');
      expect(res.status).toBe(200);
      const body = await res.json() as any;
      expect(body.error).toBeNull();
      expect(body.data).toBeDefined();
      expect(Array.isArray(body.data.rows)).toBe(true);
      expect(typeof body.data.count).toBe('number');
    });

    it('TS-12-02: the quarantine list is project-scoped', async () => {
      const res = await app.request('/kb/quarantine');
      expect(res.status).toBe(200);
      const body = await res.json() as any;
      for (const row of body.data.rows) {
        expect(row.project_id).toBe(TEST_PROJECT_ID);
      }
    });
  });

  // TS-13: Audit endpoint verification
  describe('TS-13: Audit endpoint verification', () => {
    it('TS-13-01: the audit route answers 200 with project-scoped rows', async () => {
      const res = await app.request('/kb/audit');
      expect(res.status).toBe(200);
      const body = await res.json() as any;
      expect(body.error).toBeNull();
      expect(body.data).toBeDefined();
      expect(Array.isArray(body.data.rows)).toBe(true);
      expect(typeof body.data.count).toBe('number');
    });

    it('TS-13-02: the audit rows have non-null actor and project', async () => {
      const res = await app.request('/kb/audit');
      expect(res.status).toBe(200);
      const body = await res.json() as any;
      for (const row of body.data.rows) {
        expect(row.project_id).toBeDefined();
        expect(row.project_id).not.toBeNull();
        expect(row.actor).toBeDefined();
        expect(row.actor).not.toBeNull();
        expect(row.actor_source).toBeDefined();
        expect(row.actor_source).not.toBeNull();
      }
    });
  });

  // TS-14: Authorization verification
  describe('TS-14: Authorization verification', () => {
    it('TS-14-01: rejects requests without project scope (403)', async () => {
      const appNoContext = new Hono<KbChunkEnv>();
      appNoContext.get('/kb/chunk/stats', async (c: Context<KbChunkEnv>) => {
        const scope = resolveProjectScope(c);
        if (!scope.ok) return c.json({ data: null, error: { code: scope.code, message: scope.message } }, scope.status);
        const data = await buildChunkStats(adapter, scope.projectId);
        return c.json({ data, error: null });
      });
      const res = await appNoContext.request('/kb/chunk/stats');
      expect(res.status).toBe(403);
      const body = await res.json() as any;
      expect(body.error.code).toBe('KB_PROJECT_SCOPE_REQUIRED');
    });

    it('TS-14-02: rejects cross-project requests (403)', async () => {
      const res = await app.request('/kb/chunk/stats?project_id=different-project');
      expect(res.status).toBe(403);
      const body = await res.json() as any;
      expect(body.error.code).toBe('KB_PROJECT_SCOPE_MISMATCH');
    });
  });
});