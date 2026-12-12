/**
 * SA4E-411 DEFECT-UAT-01 — Integration Test (AC-03 + AC-04 + AC-05).
 * Real Git repo (ZERO raw SQL seeding) → Commit #1 → runFullIndex() → Commit #2
 * (delete/rename src/legacy-helper.ts → src/modern-helper.ts + add src/report-service.ts)
 * → verify Snapshot #2 READY (gen=2), pruned F2/V6 deleted symbols, Snapshot #1
 * immutability, and pinned CoreAgentTools.searchSymbols isolation.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { runMigrations } from '../../db/migrations.js';
import { loadConfig } from '../../config.js';
import { IndexingEngine } from '../../indexer/indexing-engine.js';
import { SnapshotRetrievalService } from '../../retrieval/snapshot-retrieval.js';
import { CoreAgentTools } from '../../agent-tools/core-tools.js';
import { createWorkspaceSourceLoader } from '../../agent-tools/workspace-source-loader.js';
import { createEngineEmbedder } from '../../chunking/async-embedder.js';

const PROJECT_ID = 'uat-rename-delete-proj';
interface SnapRow { id: string; repository_id: string; commit_id: string; status: string; }

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function writeSrc(root: string, rel: string, code: string): void {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, `${code}\n`, 'utf8');
}

function gitCommitAll(dir: string, message: string): void {
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-m', message]);
}

function createCommit1Repo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-uat-rename-'));
  writeSrc(dir, 'package.json', JSON.stringify({ name: 'uat-rename-sample', version: '1.0.0' }));
  writeSrc(dir, 'src/calculator.ts', 'export class Calculator {\n  add(a: number, b: number): number { return a + b; }\n}');
  writeSrc(dir, 'src/legacy-helper.ts', 'export class LegacyHelper {\n  formatLegacyCode(code: string): string { return `LEG_${code}`; }\n}');
  writeSrc(dir, 'src/service.ts',
    'import { Calculator } from "./calculator.js";\nimport { LegacyHelper } from "./legacy-helper.js";\n' +
    'export class BillingService {\n  private calc = new Calculator();\n  private helper = new LegacyHelper();\n' +
    '  compute(a: number, b: number): string { return this.helper.formatLegacyCode(String(this.calc.add(a, b))); }\n}');
  git(dir, ['init']);
  git(dir, ['config', 'user.email', 'dev@sa4e.test']);
  git(dir, ['config', 'user.name', 'SA4E Dev']);
  gitCommitAll(dir, 'commit 1: initial with legacy helper');
  return dir;
}

function applyCommit2RenameDelete(dir: string): void {
  fs.unlinkSync(path.join(dir, 'src', 'legacy-helper.ts'));
  writeSrc(dir, 'src/modern-helper.ts', 'export class ModernHelper {\n  formatModernCode(code: string): string { return `MOD_${code}`; }\n}');
  writeSrc(dir, 'src/report-service.ts',
    'import { ModernHelper } from "./modern-helper.js";\nexport class ReportService {\n' +
    '  private helper = new ModernHelper();\n  buildSummary(id: string): string { return this.helper.formatModernCode(id); }\n}');
  writeSrc(dir, 'src/service.ts',
    'import { Calculator } from "./calculator.js";\nimport { ModernHelper } from "./modern-helper.js";\n' +
    'export class BillingService {\n  private calc = new Calculator();\n  private helper = new ModernHelper();\n' +
    '  compute(a: number, b: number): string { return this.helper.formatModernCode(String(this.calc.add(a, b))); }\n}');
  gitCommitAll(dir, 'commit 2: rename legacy-helper to modern-helper and add report-service');
}

async function listFiles(db: SqliteAdapter, commitId: string): Promise<string[]> {
  const rows = await db.allAsync<{ relative_path: string }>(
    `SELECT relative_path FROM source_file_revision WHERE commit_id = ? ORDER BY relative_path`, [commitId],
  );
  return rows.map((r) => r.relative_path);
}

async function listSymbols(db: SqliteAdapter, snapshotId: string): Promise<string[]> {
  const rows = await db.allAsync<{ name: string }>(
    `SELECT name FROM code_symbol WHERE snapshot_id = ? ORDER BY name`, [snapshotId],
  );
  return rows.map((r) => r.name);
}

async function getRefState(db: SqliteAdapter) {
  return db.getAsync<{ generation: number; active_code_index_snapshot_id: string }>(
    `SELECT generation, active_code_index_snapshot_id FROM repository_ref_index_state WHERE project_id = ?`, [PROJECT_ID],
  );
}

function pinOf(snap: SnapRow) {
  return { repository_id: snap.repository_id, commit_id: snap.commit_id, index_snapshot_id: snap.id };
}

async function assertPinnedSearch(db: SqliteAdapter, repoDir: string, snap1: SnapRow, snap2: SnapRow): Promise<void> {
  const embedder = createEngineEmbedder();
  const tools = new CoreAgentTools(
    db as any, new SnapshotRetrievalService(db as any), embedder.embedFn,
    createWorkspaceSourceLoader(repoDir), () => embedder.toEmbedModel(),
  );
  expect((await tools.searchSymbols(pinOf(snap1), { query: 'LegacyHelper', limit: 10 })).dsl).toContain('LegacyHelper');
  expect((await tools.searchSymbols(pinOf(snap1), { query: 'ReportService', limit: 10 })).dsl).not.toContain('ReportService');
  expect((await tools.searchSymbols(pinOf(snap2), { query: 'ModernHelper', limit: 10 })).dsl).toContain('ModernHelper');
  expect((await tools.searchSymbols(pinOf(snap2), { query: 'ReportService', limit: 10 })).dsl).toContain('ReportService');
  expect((await tools.searchSymbols(pinOf(snap2), { query: 'LegacyHelper', limit: 10 })).dsl).not.toContain('LegacyHelper');
}

describe('DEFECT-UAT-01: Rename/Delete file across commits', () => {
  let repoDir: string;
  let db: SqliteAdapter;
  let engine: IndexingEngine;

  beforeEach(async () => {
    repoDir = createCommit1Repo();
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await runMigrations(db as any, PROJECT_ID);
    const cfg = { ...loadConfig(), workspace: repoDir, projectId: PROJECT_ID, watchEnabled: false };
    engine = new IndexingEngine(db as any, cfg);
  });

  afterEach(async () => {
    if (db.isConnected()) await db.disconnect();
    fs.rmSync(repoDir, { recursive: true, force: true });
  });

  it('prunes deleted files on Commit #2, publishes READY Snapshot #2 (gen=2), and keeps Snapshot #1 immutable', async () => {
    await engine.runFullIndex({ projectId: PROJECT_ID, workspace: repoDir, displayName: 'uat-rename' });
    const snap1 = await db.getAsync<SnapRow>(
      `SELECT id, repository_id, commit_id, status FROM code_index_snapshot WHERE project_id = ?`, [PROJECT_ID],
    );
    expect(snap1?.status).toBe('READY');
    expect((await getRefState(db))?.generation).toBe(1);

    applyCommit2RenameDelete(repoDir);
    await engine.runFullIndex({ projectId: PROJECT_ID, workspace: repoDir, displayName: 'uat-rename' });

    const snaps = await db.allAsync<SnapRow>(
      `SELECT id, repository_id, commit_id, status FROM code_index_snapshot WHERE project_id = ? ORDER BY rowid ASC`, [PROJECT_ID],
    );
    expect(snaps).toHaveLength(2);
    const snap2 = snaps[1];
    expect(snap2.status).toBe('READY');
    const ref2 = await getRefState(db);
    expect(ref2?.generation).toBe(2);
    expect(ref2?.active_code_index_snapshot_id).toBe(snap2.id);

    // AC-04 & AC-05: Snapshot #2 + F2 tables pruned deleted legacy-helper
    const s2Files = await listFiles(db, snap2.commit_id);
    expect(s2Files).not.toContain('src/legacy-helper.ts');
    expect(s2Files).toEqual(expect.arrayContaining(['src/modern-helper.ts', 'src/report-service.ts']));
    const s2Syms = await listSymbols(db, snap2.id);
    expect(s2Syms).not.toContain('LegacyHelper');
    expect(s2Syms).toEqual(expect.arrayContaining(['ModernHelper', 'ReportService']));

    // AC-03: Snapshot #1 remains immutable
    expect(await listFiles(db, snap1!.commit_id)).toContain('src/legacy-helper.ts');
    expect(await listSymbols(db, snap1!.id)).toContain('LegacyHelper');
    expect(await listSymbols(db, snap1!.id)).not.toContain('ReportService');

    await assertPinnedSearch(db, repoDir, snap1!, snap2);
  }, 60_000);
});
