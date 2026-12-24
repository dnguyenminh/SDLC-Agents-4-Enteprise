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

/** Connect the admin client; returns null (and closes it) when PG is unreachable. */
async function connectAdmin(url: string): Promise<{ client: pg.Client } | { error: string }> {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 3000, query_timeout: 15_000 });
  try {
    await client.connect();
    return { client };
  } catch (err) {
    await client.end().catch(() => undefined);
    return { error: (err as Error).message };
  }
}

/** Teardown: drop the isolated schema, close the adapter + admin client, remove the workspace. */
function makeCleanup(adapter: PostgresAdapter, admin: pg.Client, schema: string, workspace: string) {
  return async () => {
    await adapter.disconnect().catch(() => undefined);
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => undefined);
    await admin.end().catch(() => undefined);
    fs.rmSync(workspace, { recursive: true, force: true });
  };
}

/** Connect to TEST_PG_URL and allocate an isolated schema; returns skipReason if unavailable. */
export async function setupIsolatedPg(): Promise<IsolatedPgHarness | { skipReason: string }> {
  const url = process.env.TEST_PG_URL?.trim();
  if (!url) return { skipReason: 'TEST_PG_URL not set' };
  const admin = await connectAdmin(url);
  if ('error' in admin) return { skipReason: `PostgreSQL unreachable: ${admin.error}` };
  const client = admin.client;
  const schema = `sa4e_pg_rt_${randomUUID().replace(/-/g, '')}`;
  await client.query(`CREATE SCHEMA "${schema}"`);
  const adapter = new PostgresAdapter({ ...parsePgUrl(url), searchPath: `${schema},public`, pool: { min: 1, max: 4 } });
  await adapter.connect();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-pg-rt-'));
  return { schema, adapter, admin: client, workspace, cleanup: makeCleanup(adapter, client, schema, workspace) };
}

/**
 * Deterministic 4-dim float32 embedder (zero external network/model dependency).
 * Shared single source of truth — also used by the SQLite integration suites,
 * which must never pull the PostgreSQL stack into their import graph.
 */
export { makeTestEmbedder } from '../../chunking/__tests__/test-embedder.js';

/** Minimal legacy F2 (files/modules/symbols/relationships) DDL for the PG fixture. */
const LEGACY_F2_DDL = `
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
  `;

/** The real TS fixture files written into the temp workspace. */
function writeFixtureFiles(workspace: string): { srcDir: string; mathContent: string; svcContent: string; cfgContent: string } {
  const srcDir = path.join(workspace, 'src');
  fs.mkdirSync(srcDir, { recursive: true });
  const mathContent = `export function calculateTax(amount: number): number {\n  return amount * 0.1;\n}\n`;
  const svcContent = `import { calculateTax } from './math.js';\nexport function computeInvoice(subtotal: number): number {\n  return subtotal + calculateTax(subtotal);\n}\n`;
  const cfgContent = `{"name":"pg-rt-fixture"}\n`;
  fs.writeFileSync(path.join(srcDir, 'math.ts'), mathContent, 'utf8');
  fs.writeFileSync(path.join(srcDir, 'service.ts'), svcContent, 'utf8');
  fs.writeFileSync(path.join(workspace, 'package.json'), cfgContent, 'utf8');
  return { srcDir, mathContent, svcContent, cfgContent };
}

/** Insert the three F2 file rows and return the two TS file ids. */
async function insertFixtureFiles(
  adapter: PostgresAdapter, projectId: string, workspace: string, srcDir: string,
  mathContent: string, svcContent: string, cfgContent: string,
): Promise<{ mathId: number; serviceId: number }> {
  const insert = (rel: string, abs: string, lang: string, hash: string, size: number, lines: number) =>
    adapter.runAsync(
      `INSERT INTO files (project_id, path, relative_path, language, module, content_hash, size_bytes, line_count) VALUES (?, ?, ?, ?, 'core', ?, ?, ?)`,
      [projectId, abs, rel, lang, hash, size, lines],
    );
  const f1 = await insert('src/math.ts', path.join(srcDir, 'math.ts'), 'typescript', 'h-math', mathContent.length, 3);
  const f2 = await insert('src/service.ts', path.join(srcDir, 'service.ts'), 'typescript', 'h-svc', svcContent.length, 4);
  await insert('package.json', path.join(workspace, 'package.json'), 'json', 'h-pkg', cfgContent.length, 1);
  return { mathId: Number(f1.lastInsertRowid), serviceId: Number(f2.lastInsertRowid) };
}

/** Insert the two F2 symbol rows and the calls relationship between them. */
async function insertFixtureSymbols(
  adapter: PostgresAdapter, projectId: string, mathId: number, serviceId: number,
): Promise<void> {
  const s1 = await adapter.runAsync(
    `INSERT INTO symbols (project_id, file_id, name, kind, signature, start_line, end_line, doc_comment) VALUES (?, ?, 'calculateTax', 'function', 'export function calculateTax(amount: number): number', 1, 3, 'Compute VAT tax')`,
    [projectId, mathId],
  );
  const s2 = await adapter.runAsync(
    `INSERT INTO symbols (project_id, file_id, name, kind, signature, start_line, end_line, doc_comment) VALUES (?, ?, 'computeInvoice', 'function', 'export function computeInvoice(subtotal: number): number', 2, 4, 'Build invoice total')`,
    [projectId, serviceId],
  );
  await adapter.runAsync(
    `INSERT INTO relationships (project_id, source_symbol_id, target_symbol, target_symbol_id, kind, file_path, line) VALUES (?, ?, 'calculateTax', ?, 'calls', 'src/service.ts', 3)`,
    [projectId, Number(s2.lastInsertRowid), Number(s1.lastInsertRowid)],
  );
}

/** Seed minimal legacy F2 tables + real TS files in temp workspace for buildSnapshotFromIndex. */
export async function seedLegacyWorkspace(
  adapter: PostgresAdapter, workspace: string, projectId: string,
): Promise<{ mathFile: string; mathContent: string }> {
  await adapter.execAsync(LEGACY_F2_DDL);
  const { srcDir, mathContent, svcContent, cfgContent } = writeFixtureFiles(workspace);
  await adapter.runAsync(
    `INSERT INTO modules (project_id, name, root_path, language, description) VALUES (?, 'core', 'src', 'typescript', 'Core')`,
    [projectId],
  );
  const { mathId, serviceId } = await insertFixtureFiles(
    adapter, projectId, workspace, srcDir, mathContent, svcContent, cfgContent,
  );
  await insertFixtureSymbols(adapter, projectId, mathId, serviceId);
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
