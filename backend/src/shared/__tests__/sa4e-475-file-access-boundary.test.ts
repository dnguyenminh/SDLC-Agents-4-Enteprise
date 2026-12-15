/**
 * SA4E-475 — the KB/memory FILE-ACCESS boundary is the REPO ROOT.
 *
 * Regression suite for the bug where `mem_ingest_file` rejected EVERY file
 * outside `<repo>/backend`: the path-security boundary was pinned to
 * `config.workspace` (cwd = `<repo>/backend`) while the engine boundary was
 * already the repo root — two different boundaries in one process.
 *
 * AC-1 absolute repo-root path (no base_dir) → ingested, exactly 1 row
 * AC-2 base_dir = repo root + relative path  → ingested
 * AC-3 legacy relative path                  → resolved against the repo root
 * AC-4 file outside the repo root            → rejected, zero rows
 * AC-5 ../ traversal, NUL byte, symlink escape → rejected, zero rows
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import pino from 'pino';
import { getFileAccessBoundaryPath } from '../../config/index.js';
import { MultiWorktreePathResolver } from '../multi-worktree-path-resolver.js';
import { WorkspaceAllowlist } from '../workspace-allowlist.js';
import { setSharedPathResolver, resetSharedPathResolver } from '../path-resolver-provider.js';
import { makeTempDb, type TempDb } from '../../__tests__/sa4e-testkit.js';
import { handleIngestFile } from '../../modules/memory/dispatchers/crud-ingest-file.js';

const logger = pino({ level: 'silent' });
const REL_DOC = path.join('documents', 'KB-RAG-PIPELINE', 'IMPLEMENTATION_PLAN.md');

interface RepoFixture {
  root: string;
  repo: string;
  backend: string;
  outside: string;
  cleanup(): void;
}

/** Write a file (creating parent dirs) under `base` and return its absolute path. */
function writeFileAt(base: string, relPath: string, content: string): string {
  const full = path.join(base, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf-8');
  return full;
}

/** A monorepo-shaped fixture: <root>/repo/backend (cwd) + <root>/repo/documents. */
function createRepoFixture(): RepoFixture {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e475-'));
  const repo = path.join(root, 'repo');
  const backend = path.join(repo, 'backend');
  fs.mkdirSync(backend, { recursive: true });
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ workspaces: ['backend'] }), 'utf-8');
  writeFileAt(repo, REL_DOC, '# REPO ROOT PLAN\n');
  writeFileAt(backend, REL_DOC, '# BACKEND PLAN\n');
  const outside = path.join(root, 'outside');
  fs.mkdirSync(outside, { recursive: true });
  writeFileAt(outside, 'evil.txt', 'evil\n');
  return { root, repo, backend, outside, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

let fx: RepoFixture;
let resolver: MultiWorktreePathResolver;

beforeAll(() => {
  fx = createRepoFixture();
  const allowlist = WorkspaceAllowlist.load(fx.repo, logger, {} as NodeJS.ProcessEnv, [fx.repo]);
  resolver = new MultiWorktreePathResolver(allowlist, fx.repo, logger);
  setSharedPathResolver(resolver);
});

afterAll(() => {
  resetSharedPathResolver();
  fx.cleanup();
});

describe('SA4E-475 — the file-access boundary root resolves to the repo root', () => {
  it('getFileAccessBoundaryPath() returns the repo root when cwd is <repo>/backend', () => {
    const prevCwd = process.cwd();
    const prevEnv = process.env['CODE_INTEL_WORKSPACE'];
    delete process.env['CODE_INTEL_WORKSPACE'];
    process.chdir(fx.backend);
    try {
      expect(path.resolve(getFileAccessBoundaryPath())).toBe(path.resolve(path.dirname(process.cwd())));
    } finally {
      process.chdir(prevCwd);
      if (prevEnv !== undefined) process.env['CODE_INTEL_WORKSPACE'] = prevEnv;
    }
  });

  it('the repo root stays allowed when MCP_WORKSPACE_ROOTS configures other roots', () => {
    const other = path.join(fx.root, 'other-root');
    fs.mkdirSync(other, { recursive: true });
    const allowlist = WorkspaceAllowlist.load(
      fx.repo, logger, { MCP_WORKSPACE_ROOTS: other } as NodeJS.ProcessEnv, [fx.repo],
    );
    expect(allowlist.contains(fx.repo)).toBe(true);
    expect(allowlist.contains(other)).toBe(true);
    expect(allowlist.isLegacyMode()).toBe(false);
  });

  it('base_dir = repo root is accepted by the resolver (AC-2 pre-condition)', () => {
    const r = resolver.resolve({ filePath: REL_DOC, baseDir: fx.repo });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.effectiveRoot).toBe(path.resolve(fx.repo));
  });
});

describe('SA4E-475 — mem_ingest_file through the real pipeline', () => {
  let ctx: TempDb;
  beforeEach(async () => { ctx = await makeTempDb(); });
  afterEach(async () => { await ctx.close(); });

  async function ingest(args: Record<string, unknown>): Promise<string> {
    return handleIngestFile(ctx.engine, undefined, fx.repo, args, undefined, undefined, false, resolver);
  }
  async function rowCount(): Promise<number> {
    const rows = await ctx.dbManager.getAdapter().allAsync('SELECT id FROM knowledge_entries', []);
    return rows.length;
  }
  async function rowsForSource(source: string) {
    return ctx.dbManager.getAdapter().allAsync('SELECT * FROM knowledge_entries WHERE source = ?', [source]);
  }

  it('AC-1: absolute repo-root path without base_dir → ingested, exactly 1 new row', async () => {
    const abs = path.join(fx.repo, REL_DOC);
    const out = await ingest({ file_path: abs });
    expect(JSON.parse(out)).toMatchObject({ status: 'ingested', entries: 1 });
    const rows = await rowsForSource(abs);
    expect(rows).toHaveLength(1);
    expect(rows[0].content).toContain('# REPO ROOT PLAN');
    expect(await rowCount()).toBe(1);
  });

  it('AC-2: base_dir = repo root + relative path → ingested', async () => {
    const out = await ingest({ file_path: REL_DOC, base_dir: fx.repo });
    expect(JSON.parse(out)).toMatchObject({ status: 'ingested', entries: 1 });
    expect(await rowCount()).toBe(1);
  });

  it('AC-3: legacy relative path resolves against the repo root (not backend/)', async () => {
    const out = await ingest({ file_path: REL_DOC });
    expect(JSON.parse(out)).toMatchObject({ status: 'ingested' });
    const rows = await rowsForSource(REL_DOC);
    expect(rows).toHaveLength(1);
    expect(rows[0].content).toContain('# REPO ROOT PLAN');
    expect(rows[0].content).not.toContain('# BACKEND PLAN');
  });

  it('AC-4: a file outside the repo root is rejected, zero rows written', async () => {
    const out = await ingest({ file_path: path.join(fx.outside, 'evil.txt') });
    expect(out).toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(await rowCount()).toBe(0);
  });

  it('AC-5a: ../ traversal is rejected, zero rows written', async () => {
    const out = await ingest({ file_path: '../outside/evil.txt' });
    expect(out).toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(await rowCount()).toBe(0);
  });

  it('AC-5b: a NUL byte in file_path is rejected, zero rows written', async () => {
    const out = await ingest({ file_path: `documents/${REL_DOC}\0.md` });
    expect(out).toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
    expect(await rowCount()).toBe(0);
  });

  it('AC-5c: a symlink escape via base_dir is rejected, zero rows written', async () => {
    if (process.platform === 'win32') return; // symlink creation needs privileges
    const link = path.join(fx.repo, 'link-out');
    fs.symlinkSync(fx.outside, link, 'dir');
    try {
      const out = await ingest({ file_path: path.join('link-out', 'evil.txt'), base_dir: fx.repo });
      expect(out).toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
      expect(await rowCount()).toBe(0);
    } finally {
      fs.rmSync(link, { force: true });
    }
  });

  it('AC-5d: a symlink escape via an absolute legacy path is rejected, zero rows written', async () => {
    if (process.platform === 'win32') return; // symlink creation needs privileges
    const link = path.join(fx.repo, 'link-out');
    fs.symlinkSync(fx.outside, link, 'dir');
    try {
      const out = await ingest({ file_path: path.join(link, 'evil.txt') });
      expect(out).toContain('PATH_REJECTED_OUTSIDE_ALLOWLIST');
      expect(await rowCount()).toBe(0);
    } finally {
      fs.rmSync(link, { force: true });
    }
  });
});
