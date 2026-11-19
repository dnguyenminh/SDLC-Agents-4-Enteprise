/**
 * Unit tests for Stage H safeWorkspaceLoader (DEFECT-UAT-01 Root Cause #2).
 * Verifies genuinely absent files inside workspace return '' without crashing,
 * while SEC-01/SEC-06 violations (traversal, absolute, escaping/dangling links)
 * continue to fail closed.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { safeWorkspaceLoader } from '../snapshot-workspace-loader.js';

function tryJunction(target: string, link: string): boolean {
  try {
    fs.symlinkSync(target, link, 'junction');
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EPERM' || code === 'EACCES') return false;
    throw err;
  }
}

function tryDanglingJunction(target: string, link: string): boolean {
  fs.mkdirSync(target, { recursive: true });
  const ok = tryJunction(target, link);
  fs.rmSync(target, { recursive: true, force: true });
  return ok;
}

describe('safeWorkspaceLoader (Stage H missing-file safety + SEC-01/SEC-06 fail-closed)', () => {
  let ws: string;
  let outside: string;

  beforeEach(() => {
    ws = fs.mkdtempSync(path.join(os.tmpdir(), 'stageh-ws-'));
    outside = fs.mkdtempSync(path.join(os.tmpdir(), 'stageh-out-'));
    fs.mkdirSync(path.join(ws, 'src'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'src', 'live.ts'), 'export const live = 1;', 'utf8');
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'TOP-SECRET', 'utf8');
  });

  afterEach(() => {
    fs.rmSync(ws, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });

  it('reads an existing regular file inside workspace', async () => {
    expect(await safeWorkspaceLoader(ws)('src/live.ts')).toBe('export const live = 1;');
  });

  it('returns empty string for a genuinely absent file inside workspace', async () => {
    const load = safeWorkspaceLoader(ws);
    expect(await load('src/deleted.ts')).toBe('');
    expect(await load('root-missing.ts')).toBe('');
    expect(await load('absent-dir/nested/missing.ts')).toBe('');
  });

  it('rejects path traversal, absolute paths, and NUL bytes (fail-closed)', async () => {
    const load = safeWorkspaceLoader(ws);
    await expect(load('../secret.txt')).rejects.toThrow(/PATH_OUTSIDE_WORKSPACE/);
    await expect(load('src/../../secret.txt')).rejects.toThrow(/PATH_OUTSIDE_WORKSPACE/);
    await expect(load(path.join(outside, 'secret.txt'))).rejects.toThrow(/PATH_OUTSIDE_WORKSPACE/);
    await expect(load('src/bad\0.ts')).rejects.toThrow(/PATH_OUTSIDE_WORKSPACE/);
  });

  it('rejects existing or missing files through an escaping junction/symlink (SEC-06)', async (ctx) => {
    if (!tryJunction(outside, path.join(ws, 'escape-dir'))) ctx.skip();
    const load = safeWorkspaceLoader(ws);
    await expect(load('escape-dir/secret.txt')).rejects.toThrow(/PATH_OUTSIDE_WORKSPACE/);
    await expect(load('escape-dir/missing.txt')).rejects.toThrow(/PATH_OUTSIDE_WORKSPACE/);
  });

  it('rejects dangling junctions (SEC-01)', async (ctx) => {
    if (!tryDanglingJunction(path.join(outside, 'gone'), path.join(ws, 'dangling'))) ctx.skip();
    const load = safeWorkspaceLoader(ws);
    await expect(load('dangling')).rejects.toThrow(/PATH_OUTSIDE_WORKSPACE/);
    await expect(load('dangling/file.ts')).rejects.toThrow(/PATH_OUTSIDE_WORKSPACE/);
  });

  it('never swallows errors when target entry exists or parent is a regular file (sandbox-safe SEC-01/SEC-06)', async () => {
    const load = safeWorkspaceLoader(ws);
    await expect(load('src/live.ts/child.ts')).rejects.toThrow(/PATH_OUTSIDE_WORKSPACE/);
  });
});
