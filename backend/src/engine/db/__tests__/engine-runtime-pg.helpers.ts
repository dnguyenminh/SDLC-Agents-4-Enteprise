/**
 * Isolated PostgreSQL test harness & fixtures for engine-runtime-pg.it.test.ts.
 * Creates a dedicated schema `sa4e_pg_rt_<uuid>` (never touches `public`), wires a
 * real PostgresAdapter with `searchPath`, and drops the schema CASCADE on teardown.
 */
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import pg from 'pg';
import pino from 'pino';
import { Hono } from 'hono';
import { PostgresAdapter } from '../../../database/adapters/PostgresAdapter.js';
import type { EngineEmbedder } from '../../chunking/async-embedder.js';
import { createEngineRoutes } from '../../../server/routes/engine-routes.js';

export interface IsolatedPgHarness {
  schema: string;
  adapter: PostgresAdapter;
  admin: pg.Client;
  workspace: string;
  cleanup: () => Promise<void>;
}

function parsePgUrl(urlStr: string) {
  const u = new URL(urlStr);
  return {
    host: u.hostname,
    port: Number(u.port || 5432),
    username: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database: u.pathname.replace(/^\//, ''),
    ssl: u.searchParams.get('sslmode') === 'require',
  };
}

/** Connect to TEST_PG_URL and allocate an isolated schema; returns skipReason if unavailable. */
export async function setupIsolatedPg(): Promise<IsolatedPgHarness | { skipReason: string }> {
  const url = process.env.TEST_PG_URL?.trim();
  if (!url) return { skipReason: 'TEST_PG_URL not set' };
  const admin = new pg.Client({ connectionString: url, connectionTimeoutMillis: 3000, query_timeout: 15_000 });
  try {
    await admin.connect();
  } catch (err) {
    await admin.end().catch(() => undefined);
    return { skipReason: `PostgreSQL unreachable: ${(err as Error).message}` };
  }
  const schema = `sa4e_pg_rt_${randomUUID().replace(/-/g, '')}`;
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const adapter = new PostgresAdapter({ ...parsePgUrl(url), searchPath: schema, pool: { min: 1, max: 4 } });
  await adapter.connect();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-pg-rt-'));
  const cleanup = async () => {
    await adapter.disconnect().catch(() => undefined);
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await admin.end().catch(() => undefined);
    fs.rmSync(workspace, { recursive: true, force: true });
  };
  return { schema, adapter, admin, workspace, cleanup };
}

/** Deterministic 4-dim float32 embedder (zero external network/model dependency). */
export function makeTestEmbedder(): EngineEmbedder {
  const embedFn = (text: string): Buffer => {
    const vec = new Float32Array(4);
    const lower = text.toLowerCase();
    vec[0] = lower.includes('tax') ? 0.9 : 0.1;
    vec[1] = lower.includes('invoice') ? 0.9 : 0.1;
    vec[2] = lower.includes('config') ? 0.9 : 0.1;
    vec[3] = 0.2;
    return Buffer.from(vec.buffer);
  };
  return {
    embedFn,
    probeModelConfig: async () => ({
      modelKey: 'pg-test-embed', modelVersion: '1.0', dimensions: 4,
      preprocessingVersion: '1', tokenizerVersion: '1', chunkerVersion: '1',
    }),
    toEmbedModel: () => ({ key: 'pg-test-embed', version: '1.0' }),
  };
}

/** Seed minimal legacy F2 tables + real TS files in temp workspace for buildSnapshotFromIndex. */
export async function seedLegacyWorkspace(
  adapter: PostgresAdapter, workspace: string, projectId: string,
): Promise<{ mathFile: string; mathContent: string }> {
  await adapter.execAsync(`
    CREATE TABLE IF NOT EXISTS files (
      id SERIAL PRIMARY KEY, project_id TEXT NOT NULL, path TEXT NOT NULL,
      relative_path TEXT NOT NULL, language TEXT NOT NULL, module TEXT,
      content_hash TEXT NOT NULL, size_bytes INTEGER NOT NULL DEFAULT 0, line_count INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS modules (
      id SERIAL PRIMARY KEY, project_id TEXT NOT NULL, name TEXT NOT NULL,
      root_path TEXT NOT NULL, language TEXT, description TEXT
    );
    CREATE TABLE IF NOT EXISTS symbols (
      id SERIAL PRIMARY KEY, project_id TEXT NOT NULL, file_id INTEGER NOT NULL,
      name TEXT NOT NULL, kind TEXT NOT NULL, signature TEXT,
      start_line INTEGER NOT NULL, end_line INTEGER NOT NULL, parent_symbol TEXT, doc_comment TEXT
    );
    CREATE TABLE IF NOT EXISTS relationships (
      id SERIAL PRIMARY KEY, project_id TEXT NOT NULL, source_symbol_id INTEGER NOT NULL,
      target_symbol TEXT NOT NULL, target_symbol_id INTEGER, kind TEXT NOT NULL,
      file_path TEXT NOT NULL, line INTEGER NOT NULL
    );
  `);
  const srcDir = path.join(workspace, 'src');
  fs.mkdirSync(srcDir, { recursive: true });
  const mathContent = `export function calculateTax(amount: number): number {\n  return amount * 0.1;\n}\n`;
  const svcContent = `import { calculateTax } from './math.js';\nexport function computeInvoice(subtotal: number): number {\n  return subtotal + calculateTax(subtotal);\n}\n`;
  const cfgContent = `{"name":"pg-rt-fixture"}\n`;
  fs.writeFileSync(path.join(srcDir, 'math.ts'), mathContent, 'utf8');
  fs.writeFileSync(path.join(srcDir, 'service.ts'), svcContent, 'utf8');
  fs.writeFileSync(path.join(workspace, 'package.json'), cfgContent, 'utf8');

  await adapter.runAsync(
    `INSERT INTO modules (project_id, name, root_path, language, description) VALUES (?, 'core', 'src', 'typescript', 'Core')`,
    [projectId],
  );
  const f1 = await adapter.runAsync(
    `INSERT INTO files (project_id, path, relative_path, language, module, content_hash, size_bytes, line_count) VALUES (?, ?, 'src/math.ts', 'typescript', 'core', 'h-math', ?, 3)`,
    [projectId, path.join(srcDir, 'math.ts'), mathContent.length],
  );
  const f2 = await adapter.runAsync(
    `INSERT INTO files (project_id, path, relative_path, language, module, content_hash, size_bytes, line_count) VALUES (?, ?, 'src/service.ts', 'typescript', 'core', 'h-svc', ?, 4)`,
    [projectId, path.join(srcDir, 'service.ts'), svcContent.length],
  );
  await adapter.runAsync(
    `INSERT INTO files (project_id, path, relative_path, language, module, content_hash, size_bytes, line_count) VALUES (?, ?, 'package.json', 'json', 'core', 'h-pkg', ?, 1)`,
    [projectId, path.join(workspace, 'package.json'), cfgContent.length],
  );
  const s1 = await adapter.runAsync(
    `INSERT INTO symbols (project_id, file_id, name, kind, signature, start_line, end_line, doc_comment) VALUES (?, ?, 'calculateTax', 'function', 'export function calculateTax(amount: number): number', 1, 3, 'Compute VAT tax')`,
    [projectId, Number(f1.lastInsertRowid)],
  );
  const s2 = await adapter.runAsync(
    `INSERT INTO symbols (project_id, file_id, name, kind, signature, start_line, end_line, doc_comment) VALUES (?, ?, 'computeInvoice', 'function', 'export function computeInvoice(subtotal: number): number', 2, 4, 'Build invoice total')`,
    [projectId, Number(f2.lastInsertRowid)],
  );
  await adapter.runAsync(
    `INSERT INTO relationships (project_id, source_symbol_id, target_symbol, target_symbol_id, kind, file_path, line) VALUES (?, ?, 'calculateTax', ?, 'calls', 'src/service.ts', 3)`,
    [projectId, Number(s2.lastInsertRowid), Number(s1.lastInsertRowid)],
  );
  return { mathFile: 'src/math.ts', mathContent };
}

/** Build a Hono app mounting /api/engine with stubbed projectContext + JWT payload. */
export function createTestEngineApp(
  adapter: PostgresAdapter, workspace: string, projectId: string, embedder: EngineEmbedder,
): Hono {
  const app = new Hono();
  app.use('/api/engine/*', async (c, next) => {
    c.set('projectContext' as never, { projectId } as never);
    c.set('jwtPayload' as never, { sub: 'pg-test-user' } as never);
    await next();
  });
  app.route('/api/engine', createEngineRoutes(pino({ level: 'silent' }), {
    db: adapter, workspace, embedFn: embedder.embedFn,
  }));
  return app;
}

export async function postJson(app: Hono, url: string, body: Record<string, unknown>) {
  const res = await app.request(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as { data: any; error: any } };
}
