/**
 * SA4E-475 — multi-root allowlist keeps the REPO ROOT always allowed.
 *
 * Companion of `sa4e-475-file-access-boundary.test.ts` (AC-1..AC-5):
 * `MCP_WORKSPACE_ROOTS` / `MCP_WORKSPACE_ROOTS_FILE` must keep working, AND the
 * repo root must stay registered even when the operator configures OTHER roots
 * (the repo root is registered EXPLICITLY, not only through legacy mode).
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import pino from 'pino';
import { WorkspaceAllowlist } from '../workspace-allowlist.js';
import { MultiWorktreePathResolver } from '../multi-worktree-path-resolver.js';

const logger = pino({ level: 'silent' });
const REL_DOC = path.join('documents', 'KB-RAG-PIPELINE', 'IMPLEMENTATION_PLAN.md');

let root: string;
let repo: string;
let other: string;
let rootsFile: string;

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sa4e475-mr-'));
  repo = path.join(root, 'repo');
  other = path.join(root, 'other-root');
  fs.mkdirSync(path.join(repo, 'backend'), { recursive: true });
  fs.mkdirSync(other, { recursive: true });
  fs.mkdirSync(path.dirname(path.join(repo, REL_DOC)), { recursive: true });
  fs.writeFileSync(path.join(repo, REL_DOC), '# REPO ROOT PLAN\n', 'utf-8');
  rootsFile = path.join(root, 'roots.txt');
  fs.writeFileSync(rootsFile, `${other}\n`, 'utf-8');
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('SA4E-475 — multi-root allowlist (MCP_WORKSPACE_ROOTS / _FILE)', () => {
  it('MCP_WORKSPACE_ROOTS: other roots are added and the repo root stays allowed', () => {
    const allowlist = WorkspaceAllowlist.load(
      repo, logger, { MCP_WORKSPACE_ROOTS: other } as NodeJS.ProcessEnv, [repo],
    );
    expect(allowlist.isLegacyMode()).toBe(false);
    expect(allowlist.contains(other)).toBe(true);
    expect(allowlist.contains(repo)).toBe(true);
  });

  it('MCP_WORKSPACE_ROOTS_FILE: other roots are added and the repo root stays allowed', () => {
    const allowlist = WorkspaceAllowlist.load(
      repo, logger, { MCP_WORKSPACE_ROOTS_FILE: rootsFile } as NodeJS.ProcessEnv, [repo],
    );
    expect(allowlist.isLegacyMode()).toBe(false);
    expect(allowlist.contains(other)).toBe(true);
    expect(allowlist.contains(repo)).toBe(true);
  });

  it('the resolver accepts base_dir = repo root in multi-root mode', () => {
    const allowlist = WorkspaceAllowlist.load(
      repo, logger, { MCP_WORKSPACE_ROOTS: other } as NodeJS.ProcessEnv, [repo],
    );
    const resolver = new MultiWorktreePathResolver(allowlist, repo, logger);
    const resolved = resolver.resolve({ filePath: REL_DOC, baseDir: repo });
    expect(resolved.ok).toBe(true);
    if (resolved.ok) expect(path.resolve(resolved.effectiveRoot)).toBe(path.resolve(repo));
  });

  it('a root that is neither the repo root nor configured stays rejected', () => {
    const allowlist = WorkspaceAllowlist.load(
      repo, logger, { MCP_WORKSPACE_ROOTS: other } as NodeJS.ProcessEnv, [repo],
    );
    const resolver = new MultiWorktreePathResolver(allowlist, repo, logger);
    const stranger = path.join(root, 'stranger');
    fs.mkdirSync(stranger, { recursive: true });
    const resolved = resolver.resolve({ filePath: REL_DOC, baseDir: stranger });
    expect(resolved.ok).toBe(false);
    if (!resolved.ok) expect(resolved.code).toBe('PATH_REJECTED_OUTSIDE_ALLOWLIST');
  });
});
