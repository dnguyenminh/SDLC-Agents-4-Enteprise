/**
 * SA4E-414 — Integration test for incremental V6 snapshot minting via
 * POST /api/index/file-events (real Hono app + real SQLite + real Git repo).
 * Proves: runFullIndex() → Snapshot #1 (gen=1) → uncommitted add/change/delete
 * via /api/index/file-events → Snapshot #2 READY (gen=2), Snapshot #1 immutable,
 * Snapshot #2 reflects new/modified/deleted symbols.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Hono } from 'hono';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { runMigrations } from '../../../engine/db/migrations.js';
import { loadConfig } from '../../../engine/config.js';
import { IndexingEngine } from '../../../engine/indexer/indexing-engine.js';
import { ModuleRegistry } from '../../../modules/ModuleRegistry.js';
import { jwtAuth } from '../../middleware/jwt-auth.js';
import { handleFileEvents } from '../api-index-file-events.js';
import { signAccessJwt } from '../../../admin/db/jwt.js';
import { silentLogger } from '../../../__tests__/sa4e-testkit.js';

const PROJECT_ID = 'sa4e414-inc-proj';
const USER_ID = 'u-inc';
const REPO_NAME = 'inc-repo';

interface SnapRow { id: string; commit_id: string; config_fingerprint: string; status: string; }

function git(cwd: string, args: string[]): void {
  execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
}

function writeFile(dir: string, rel: string, content: string): void {
  const full = path.join(dir, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

function createTempWorkspaceRepo(tempRoot: string): string {
  const repoDir = path.join(tempRoot, USER_ID, PROJECT_ID);
  writeFile(repoDir, 'package.json', JSON.stringify({ name: REPO_NAME }));
  writeFile(repoDir, 'src/auth.ts', 'export class AuthService {\n  verifyV1(tok: string): boolean { return tok.length > 0; }\n}\n');
  writeFile(repoDir, 'src/obsolete.ts', 'export class ObsoleteHelper {\n  oldMethod(): string { return "old"; }\n}\n');
  git(repoDir, ['init']);
  git(repoDir, ['config', 'user.email', 'dev@sa4e.test']);
  git(repoDir, ['config', 'user.name', 'SA4E Dev']);
  git(repoDir, ['add', '-A']);
  git(repoDir, ['commit', '-m', 'initial commit']);
  return repoDir;
}

function makeRegistryWithIndexer(engine: IndexingEngine): ModuleRegistry {
  const logger = silentLogger();
  const registry = new ModuleRegistry(logger);
  registry.register({
    name: 'codeIntel',
    status: 'ready',
    initialize: async () => {},
    shutdown: async () => {},
    getToolHandlers: () => new Map(),
    getToolDefinitions: () => [],
    getIndexer: () => engine,
  } as any);
  return registry;
}

function makeFileEventsApp(engine: IndexingEngine): Hono {
  const logger = silentLogger();
  const registry = makeRegistryWithIndexer(engine);
  const app = new Hono();
  app.use('/api/index/*', jwtAuth);
  app.post('/api/index/file-events', (c) => handleFileEvents(c, registry, logger));
  return app;
}

function authHeaders(): Record<string, string> {
  const token = signAccessJwt({ sub: USER_ID, sid: 'sid-inc', pid: PROJECT_ID });
  return {
    Authorization: `Bearer ${token}`,
    'X-Project-Id': PROJECT_ID,
    'X-Workspace-Root': `/workspaces/${REPO_NAME}`,
    'Content-Type': 'application/json',
  };
}

async function listSnapshotSymbols(db: SqliteAdapter, snapshotId: string): Promise<string[]> {
  const rows = await db.allAsync<{ name: string }>(
    `SELECT name FROM code_symbol WHERE snapshot_id = ? ORDER BY name`, [snapshotId],
  );
  return rows.map((r) => r.name);
}

describe('SA4E-414: Incremental Snapshot Mint on POST /api/index/file-events', () => {
  let prevTempDir: string | undefined;
  let tempRoot: string;
  let repoDir: string;
  let db: SqliteAdapter;
  let engine: IndexingEngine;
  let app: Hono;

  beforeEach(async () => {
    prevTempDir = process.env.CODE_INTEL_INDEX_TEMP_DIR;
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e414-root-'));
    process.env.CODE_INTEL_INDEX_TEMP_DIR = tempRoot;
    repoDir = createTempWorkspaceRepo(tempRoot);
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await runMigrations(db as any, PROJECT_ID);
    const cfg = { ...loadConfig(), workspace: repoDir, projectId: PROJECT_ID, watchEnabled: false };
    engine = new IndexingEngine(db as any, cfg);
    app = makeFileEventsApp(engine);
  });

  afterEach(async () => {
    if (prevTempDir === undefined) delete process.env.CODE_INTEL_INDEX_TEMP_DIR;
    else process.env.CODE_INTEL_INDEX_TEMP_DIR = prevTempDir;
    if (db.isConnected()) await db.disconnect();
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('mints Snapshot #2 READY (gen=2) on uncommitted add/change/delete while keeping Snapshot #1 immutable', async () => {
    await engine.runFullIndex({ projectId: PROJECT_ID, workspace: repoDir, displayName: REPO_NAME });
    const snap1 = await db.getAsync<SnapRow>(
      `SELECT id, commit_id, config_fingerprint, status FROM code_index_snapshot WHERE project_id = ?`, [PROJECT_ID],
    );
    expect(snap1?.status).toBe('READY');
    const ref1 = await db.getAsync<{ generation: number; active_code_index_snapshot_id: string }>(
      `SELECT generation, active_code_index_snapshot_id FROM repository_ref_index_state WHERE project_id = ?`, [PROJECT_ID],
    );
    expect(ref1?.generation).toBe(1);
    expect(ref1?.active_code_index_snapshot_id).toBe(snap1!.id);

    // Uncommitted modify + add + delete via POST /api/index/file-events (same git HEAD!)
    const res = await app.request('/api/index/file-events', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        events: [
          { type: 'change', path: 'src/auth.ts', content: 'export class AuthService {\n  verifyV2(tok: string): boolean { return tok.startsWith("v2_"); }\n}\n' },
          { type: 'add', path: 'src/billing.ts', content: 'export class BillingEngine {\n  chargeInvoice(amount: number): number { return amount; }\n}\n' },
          { type: 'delete', path: 'src/obsolete.ts' },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const payload = await res.json();
    expect(payload).toMatchObject({ indexed: 1, updated: 1, removed: 1, snapshotStatus: 'READY' });

    const snaps = await db.allAsync<SnapRow>(
      `SELECT id, commit_id, config_fingerprint, status FROM code_index_snapshot WHERE project_id = ? ORDER BY rowid ASC`, [PROJECT_ID],
    );
    expect(snaps).toHaveLength(2);
    const [s1, s2] = snaps;
    expect(s1.status).toBe('READY');
    expect(s2.status).toBe('READY');
    expect(s2.commit_id).toBe(s1.commit_id);
    expect(s2.config_fingerprint).not.toBe(s1.config_fingerprint);
    expect(payload.snapshotId).toBe(s2.id);

    const ref2 = await db.getAsync<{ generation: number; active_code_index_snapshot_id: string }>(
      `SELECT generation, active_code_index_snapshot_id FROM repository_ref_index_state WHERE project_id = ?`, [PROJECT_ID],
    );
    expect(ref2).toEqual({ generation: 2, active_code_index_snapshot_id: s2.id });

    // Snapshot #1 remains 100% immutable
    const syms1 = await listSnapshotSymbols(db, s1.id);
    expect(syms1).toContain('ObsoleteHelper');
    expect(syms1).toContain('verifyV1');
    expect(syms1).not.toContain('BillingEngine');

    // Snapshot #2 reflects exact incremental changes (added + modified + deleted pruned)
    const syms2 = await listSnapshotSymbols(db, s2.id);
    expect(syms2).toContain('BillingEngine');
    expect(syms2).toContain('verifyV2');
    expect(syms2).not.toContain('ObsoleteHelper');
  }, 60_000);
});
