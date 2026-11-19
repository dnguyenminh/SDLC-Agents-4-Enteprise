/**
 * SA4E-411 Wave 1 (Gap #1) — True End-to-End Integration Test (ZERO raw SQL seeding).
 *
 * Real temp Git repo → IndexingEngine.runFullIndex() → SnapshotIndexPipeline (A..J)
 * → READY snapshot + AST chunks + EmbeddingService vectors + repository_ref_index_state
 * → CoreAgentTools (real hybrid search, skeleton, read_code_block, call_graph)
 * → RepositoryMapService + HTTP POST /api/engine/repo-map + MCP get_repo_map.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { SqliteAdapter } from '../../../database/adapters/SqliteAdapter.js';
import { runMigrations } from '../../db/migrations.js';
import { loadConfig } from '../../config.js';
import { IndexingEngine } from '../../indexer/indexing-engine.js';
import { SnapshotRetrievalService } from '../../retrieval/snapshot-retrieval.js';
import { CoreAgentTools, vectorFailureLogger } from '../../agent-tools/core-tools.js';
import { createWorkspaceSourceLoader } from '../../agent-tools/workspace-source-loader.js';
import { createCoreAgentToolHandlers } from '../../agent-tools/mcp-tool-handlers.js';
import { createEngineEmbedder } from '../../chunking/async-embedder.js';
import { RepositoryMapService } from '../../map/repo-map-service.js';
import { AgentPersistenceService } from '../../agent/agent-persistence.js';
import { createConfiguredApp } from '../../../server/HttpRouteRegistrar.js';
import { ModuleRegistry } from '../../../modules/ModuleRegistry.js';
import { signAccessJwt } from '../../../admin/db/jwt.js';
import { silentLogger } from '../../../__tests__/sa4e-testkit.js';

const PROJECT_ID = 'wave1-e2e-proj';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function createTempGitRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e-wave1-repo-'));
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'wave1-sample', dependencies: { pino: '^9.0.0' } }), 'utf8');
  fs.writeFileSync(path.join(dir, 'src', 'validator.ts'), [
    '/** Validates bearer tokens for authentication. */',
    'export class TokenValidator {',
    '  validateToken(raw: string): boolean {',
    '    return raw.startsWith("tok_") && raw.length > 8;',
    '  }',
    '}',
  ].join('\n'), 'utf8');
  fs.writeFileSync(path.join(dir, 'src', 'auth.ts'), [
    'import { TokenValidator } from "./validator.js";',
    '/** Handles user authentication and authorization checks. */',
    'export class AuthService {',
    '  private validator = new TokenValidator();',
    '  authenticate(token: string): boolean {',
    '    return this.validator.validateToken(token);',
    '  }',
    '}',
  ].join('\n'), 'utf8');
  fs.writeFileSync(path.join(dir, 'src', 'controller.ts'), [
    'import { AuthService } from "./auth.js";',
    '/** Entry point for login requests. */',
    'export function handleLoginRequest(token: string): string {',
    '  const auth = new AuthService();',
    '  return auth.authenticate(token) ? "OK" : "DENIED";',
    '}',
  ].join('\n'), 'utf8');
  git(dir, ['init']);
  git(dir, ['config', 'user.email', 'dev@sa4e.test']);
  git(dir, ['config', 'user.name', 'SA4E Dev']);
  git(dir, ['add', '.']);
  git(dir, ['commit', '-m', 'initial wave1 commit']);
  return dir;
}

async function countRows(db: SqliteAdapter, table: string): Promise<number> {
  const row = await db.getAsync<{ c: number }>(`SELECT COUNT(*) AS c FROM ${table}`);
  return row?.c ?? 0;
}

describe('SA4E-411 Wave 1: Real IndexingEngine → READY Snapshot → Hybrid Search + RepoMap', () => {
  let repoDir: string;
  let db: SqliteAdapter;
  let engine: IndexingEngine;

  beforeEach(async () => {
    repoDir = createTempGitRepo();
    db = new SqliteAdapter(':memory:');
    await db.connect();
    await runMigrations(db as any, PROJECT_ID);
    const cfg = { ...loadConfig(), workspace: repoDir, projectId: PROJECT_ID, watchEnabled: false };
    engine = new IndexingEngine(db as any, cfg);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    if (db.isConnected()) await db.disconnect();
    fs.rmSync(repoDir, { recursive: true, force: true });
  });

  it('populates all V6 snapshot tables from runFullIndex(), serves hybrid search/tools/repo-map, and is idempotent', async () => {
    await engine.runFullIndex({ projectId: PROJECT_ID, workspace: repoDir, displayName: 'wave1-repo' });

    const snap = await db.getAsync<{ id: string; repository_id: string; commit_id: string; status: string }>(
      `SELECT id, repository_id, commit_id, status FROM code_index_snapshot WHERE project_id = ?`,
      [PROJECT_ID],
    );
    expect(snap?.status).toBe('READY');

    for (const table of [
      'repository', 'git_commit', 'git_ref', 'source_file_revision', 'code_module',
      'code_symbol', 'symbol_occurrence', 'symbol_relationship', 'relationship_evidence',
      'dependency_resolution_snapshot', 'code_chunk', 'code_chunk_fts',
      'embedding_set', 'code_embedding', 'repository_ref_index_state',
    ]) {
      expect(await countRows(db, table), `${table} must be populated`).toBeGreaterThan(0);
    }

    const pin = { repository_id: snap!.repository_id, commit_id: snap!.commit_id, index_snapshot_id: snap!.id };
    const retrieval = new SnapshotRetrievalService(db as any);
    const embedder = createEngineEmbedder();
    const tools = new CoreAgentTools(
      db as any, retrieval, embedder.embedFn, createWorkspaceSourceLoader(repoDir), () => embedder.toEmbedModel(),
    );

    const warnSpy = vi.spyOn(vectorFailureLogger, 'warn');
    const search = await tools.searchSymbols(pin, { query: 'AuthService authenticate', limit: 5 });
    expect(warnSpy).not.toHaveBeenCalled();
    expect(search.data.length).toBeGreaterThan(0);
    expect(search.dsl).toContain('AuthService');

    const skeleton = await tools.getFileSkeleton(pin, 'src/auth.ts');
    expect(skeleton.dsl).toContain('AuthService');
    expect(skeleton.dsl).toContain('authenticate');

    const block = await tools.readCodeBlock(pin, 'src/auth.ts', 1, 6);
    expect(block.data.content).toContain('class AuthService');

    const firstSym = await db.getAsync<{ id: string }>(
      `SELECT id FROM code_symbol WHERE snapshot_id = ? AND name = 'handleLoginRequest'`, [snap!.id],
    );
    const graph = await tools.queryCallGraph(pin, firstSym!.id, 'CALLEES');
    expect(graph.dsl).toMatch(/\[FOUND \d+ CALLEES NODES/);

    const repoMap = await new RepositoryMapService(db as any).generate(snap!.id, { query: 'authentication', tokenBudget: 1500 });
    expect(repoMap.dsl).toContain('[REPOSITORY_MAP');
    expect(repoMap.dsl).toContain('src/auth.ts');
    expect(repoMap.filesRanked.length).toBeGreaterThan(0);

    // Live HTTP POST /api/engine/repo-map + MCP get_repo_map over the real pinned session
    const sessionId = await new AgentPersistenceService(db as any).createSession(PROJECT_ID, snap!.repository_id, snap!.commit_id, snap!.id);
    const logger = silentLogger();
    const app = createConfiguredApp({
      port: 0, host: '127.0.0.1', logger, registry: new ModuleRegistry(logger), version: 'test',
      engineDeps: { db: db as any, workspace: repoDir },
    });
    const token = signAccessJwt({ sub: 'u1', sid: 's1', pid: PROJECT_ID });
    const httpRes = await app.request('/api/engine/repo-map', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'X-Project-Id': PROJECT_ID, 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: sessionId, index_snapshot_id: snap!.id, query: 'auth', token_budget: 1500 }),
    });
    expect(httpRes.status).toBe(200);
    const httpJson = await httpRes.json();
    expect(httpJson.error).toBeNull();
    expect(httpJson.data.map).toContain('src/auth.ts');
    expect(httpJson.data.fileCount).toBeGreaterThan(0);
    expect(httpJson.data.tokenCount).toBeGreaterThan(0);

    const mcpHandlers = createCoreAgentToolHandlers(db as any, retrieval, tools);
    const mcpRes = await mcpHandlers.get('get_repo_map')!({ session_id: sessionId, index_snapshot_id: snap!.id, query: 'auth' });
    expect(mcpRes.isError).toBe(false);
    expect((mcpRes.content[0] as { text: string }).text).toContain('src/auth.ts');

    // Second runFullIndex on the SAME commit: idempotent, does not crash or corrupt snapshot #1
    await engine.runFullIndex({ projectId: PROJECT_ID, workspace: repoDir, displayName: 'wave1-repo' });
    expect(await countRows(db, 'code_index_snapshot')).toBe(1);
    const snapAfter = await db.getAsync<{ status: string }>(`SELECT status FROM code_index_snapshot WHERE id = ?`, [snap!.id]);
    expect(snapAfter?.status).toBe('READY');
  }, 60_000);

  it('publishes a new READY snapshot and increments ref generation on a new commit without mutating the previous snapshot', async () => {
    await engine.runFullIndex({ projectId: PROJECT_ID, workspace: repoDir, displayName: 'wave1-repo' });
    const s1 = await db.getAsync<{ id: string }>(`SELECT id FROM code_index_snapshot WHERE project_id = ?`, [PROJECT_ID]);

    fs.writeFileSync(path.join(repoDir, 'src', 'audit.ts'), 'export function recordAuditEvent(msg: string): string { return msg; }\n', 'utf8');
    git(repoDir, ['add', '.']);
    git(repoDir, ['commit', '-m', 'add audit logger']);

    await engine.runFullIndex({ projectId: PROJECT_ID, workspace: repoDir, displayName: 'wave1-repo' });
    expect(await countRows(db, 'code_index_snapshot')).toBe(2);
    const refState = await db.getAsync<{ active_code_index_snapshot_id: string; generation: number }>(
      `SELECT active_code_index_snapshot_id, generation FROM repository_ref_index_state`,
    );
    expect(refState?.generation).toBe(2);
    expect(refState?.active_code_index_snapshot_id).not.toBe(s1!.id);
    const s1After = await db.getAsync<{ status: string }>(`SELECT status FROM code_index_snapshot WHERE id = ?`, [s1!.id]);
    expect(s1After?.status).toBe('READY');
  }, 60_000);
});
