/**
 * SA4E-467 — the KB vector store integration tests.
 *
 * REAL components only: a REAL SQLite database (the parity engine of §4.4),
 * the REAL route stack (Hono `app.request()`) and the REAL schema DDL of
 * `modules/memory/schema/tables.ts`.
 *
 * The SQLite engine has NO `embedding` column (TDD §4.4 D-3) ⇒ the endpoints
 * must degrade to `exact_scan_fallback` and still answer `200` (§6.2).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Hono } from 'hono';
import pino from 'pino';
import type { DatabaseAdapter } from '../../src/database/adapters/DatabaseAdapter.js';
import { createKbVectorRoutes } from '../../src/server/routes/kb-vector-routes.js';
import { TABLES } from '../../src/modules/memory/schema/tables.js';

const logger = pino({ level: 'silent' });

/** The real SQLite adapter of the test workspace (the engine DB). */
let adapter: DatabaseAdapter;

/** The REAL Hono app with the REAL route stack. */
let app: Hono;

/** The vectors the fixture inserts (the 2,010 + 581 shape, scaled down). */
const ONNX_ROWS = 3;
const HASH_ROWS = 2;

/** Build the app over a real in-memory SQLite database. */
async function createHarness(): Promise<{ app: Hono; adapter: DatabaseAdapter }> {
  const { DatabaseManager } = await import('../../src/engine/db/database-manager.js');
  const os = await import('node:os');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-467-it-'));
  const manager = new DatabaseManager(path.join(dir, 'index.db'));
  await manager.initialize();
  const db = manager.getAdapter();
  // The REAL memory schema (the 467 parity columns included).
  await db.execAsync(TABLES);
  const hono = new Hono();
  hono.route('/api/v1', createKbVectorRoutes(db, logger));
  return { app: hono, adapter: db };
}

describe('SA4E-467 the KB vector routes (real SQLite + real Hono)', () => {
  beforeAll(async () => {
    const harness = await createHarness();
    app = harness.app;
    adapter = harness.adapter;
    await seedFixture(adapter);
  });

  afterAll(async () => {
    // The temp workspace is cleaned by the OS temp dir policy of the suite.
  });

  it('answers the stats endpoint with the { data, error } envelope', async () => {
    const res = await app.request('/api/v1/kb/vector/stats');
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.error).toBeNull();
    expect(body.data).toBeDefined();
    expect(typeof body.data.engine).toBe('string');
    expect(typeof body.data.vectors.totalRows).toBe('number');
  });

  it('reports the provenance counters of the corpus', async () => {
    const res = await app.request('/api/v1/kb/vector/stats');
    const body = await res.json() as any;
    expect(body.data.vectors.totalRows).toBe(ONNX_ROWS + HASH_ROWS);
    expect(body.data.vectors.withBytea).toBe(ONNX_ROWS + HASH_ROWS);
    expect(body.data.vectors.staleNeedsReindex).toBe(HASH_ROWS);
    expect(body.data.vectors.byBackendKind.onnx).toBe(ONNX_ROWS);
    expect(body.data.vectors.byBackendKind.hash).toBe(HASH_ROWS);
    expect(body.data.legacyPool.skipped).toBe(HASH_ROWS);
    expect(body.data.hashRowsInOnnxColumn).toBe(0);
  });

  it('never presents an unmeasured drift metric as a number', async () => {
    const res = await app.request('/api/v1/kb/vector/stats');
    const body = await res.json() as any;
    const drift = body.data.legacyTextDrift;
    // The invariant: a metric is either measured (⇒ numbers) or absent
    // (⇒ null). An unmeasured metric is NEVER presented as a number.
    if (drift.measured) {
      expect(typeof drift.drifted).toBe('number');
      expect(typeof drift.driftedRate).toBe('number');
      expect(drift.population).toBeGreaterThan(0);
    } else {
      expect(drift.drifted).toBeNull();
      expect(drift.driftedRate).toBeNull();
    }
  });

  it('degrades the health endpoint on SQLite (the exact-scan fallback)', async () => {
    const res = await app.request('/api/v1/kb/vector/health');
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.error).toBeNull();
    expect(body.data.annAvailable).toBe(false);
    expect(body.data.mode).toBe('exact_scan_fallback');
    expect(Array.isArray(body.data.notes)).toBe(true);
    expect(body.data.notes.length).toBeGreaterThan(0);
  });

  it('mounts both endpoints under /api/v1/kb/vector', async () => {
    expect((await app.request('/api/v1/kb/vector/stats')).status).toBe(200);
    expect((await app.request('/api/v1/kb/vector/health')).status).toBe(200);
  });
});

/** Insert the fixture rows (the ONNX group + the quarantined hash group). */
async function seedFixture(db: DatabaseAdapter): Promise<void> {
  for (let i = 0; i < ONNX_ROWS + HASH_ROWS; i++) {
    const isHash = i >= ONNX_ROWS;
    await db.runAsync(
      `INSERT INTO knowledge_entries (summary, content, type, source) VALUES (?, ?, ?, ?)`,
      [`summary ${i}`, `content ${i}`, 'CONTEXT', 'documents/SA4E-467'],
    );
    const entry = await db.getAsync<{ id: number }>(
      'SELECT MAX(id) AS id FROM knowledge_entries');
    await db.runAsync(
      `INSERT INTO knowledge_vectors
         (entry_id, vector, model, dimensions, content_hash, source, backend_kind,
          needs_reindex, provenance_source, provenance_confidence)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [entry?.id ?? i + 1, Buffer.alloc(1536, i + 1),
        isHash ? 'sin-hash-fallback' : 'Xenova/paraphrase-multilingual-MiniLM-L12-v2',
        384, `hash-${i}`, 'documents/SA4E-467',
        isHash ? 'hash' : 'onnx',
        isHash ? 1 : 0,
        isHash ? 'legacy_bytea_hash_space' : 'legacy_bytea_converted',
        'measured'],
    );
  }
}
