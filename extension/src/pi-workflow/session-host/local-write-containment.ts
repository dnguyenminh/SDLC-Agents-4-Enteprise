/**
 * Client-side workspace path containment & atomic file writer for `write`/`edit`.
 *
 * All workspace mutations execute 100% locally in the extension host (never on
 * the backend server). Existing targets and the nearest existing ancestor of
 * new subdirectories are canonicalized via `fs.realpathSync` to block path
 * traversal, UNC paths, dangling symlinks, and escaping symlinks/junctions.
 */
import { randomUUID } from 'node:crypto';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { SandboxViolationError } from '../sandbox/client-sandbox-constants.js';

export interface ContainedWriteTarget {
  readonly absPath: string;
  readonly relPath: string;
}

function isUncPath(raw: string): boolean {
  return raw.startsWith('\\\\') || raw.startsWith('//');
}

function entryExistsLstat(target: string): boolean {
  try {
    fsSync.lstatSync(target);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== 'ENOENT';
  }
}

function isRealWithinRoot(candidateReal: string, rootReal: string): boolean {
  const rel = path.relative(rootReal, candidateReal);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function resolveExistingRealInsideRoot(candidate: string, rootReal: string, label: string): string {
  let real: string;
  try {
    real = fsSync.realpathSync(candidate);
  } catch {
    throw new SandboxViolationError('SYMLINK_ESCAPE_FORBIDDEN', label);
  }
  if (!isRealWithinRoot(real, rootReal)) {
    throw new SandboxViolationError('SYMLINK_ESCAPE_FORBIDDEN', label);
  }
  return real;
}

function resolveMissingUnderAncestor(candidate: string, rootReal: string, relPath: string): string {
  const missing: string[] = [];
  let cur = path.dirname(candidate);
  while (cur !== rootReal && !entryExistsLstat(cur)) {
    missing.push(path.basename(cur));
    const parent = path.dirname(cur);
    if (parent === cur) throw new SandboxViolationError('PATH_OUTSIDE_WORKSPACE', relPath);
    cur = parent;
  }
  const ancestorReal = cur === rootReal ? rootReal : resolveExistingRealInsideRoot(cur, rootReal, relPath);
  if (!fsSync.statSync(ancestorReal).isDirectory()) {
    throw new SandboxViolationError('SYMLINK_ESCAPE_FORBIDDEN', relPath);
  }
  return path.join(ancestorReal, ...missing.reverse(), path.basename(candidate));
}

/** Resolve a workspace write/edit path locally after ancestor `realpath` verification. */
export function resolveContainedWriteTarget(workspaceRoot: string, rawPath: string): ContainedWriteTarget {
  if (!workspaceRoot?.trim() || typeof rawPath !== 'string' || !rawPath.trim() || rawPath.includes('\0')) {
    throw new SandboxViolationError('PATH_INVALID', String(rawPath ?? ''));
  }
  const trimmed = rawPath.trim();
  if (isUncPath(trimmed)) throw new SandboxViolationError('PATH_OUTSIDE_WORKSPACE', trimmed);
  const rootReal = fsSync.realpathSync(workspaceRoot);
  const candidate = path.isAbsolute(trimmed) ? path.resolve(trimmed) : path.resolve(rootReal, trimmed);
  const rel = path.relative(rootReal, candidate).replace(/\\/g, '/');
  if (!rel || rel === '.' || rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) {
    throw new SandboxViolationError('PATH_OUTSIDE_WORKSPACE', trimmed);
  }
  const absPath = entryExistsLstat(candidate)
    ? resolveExistingRealInsideRoot(candidate, rootReal, rel)
    : resolveMissingUnderAncestor(candidate, rootReal, rel);
  return { absPath, relPath: rel };
}

/** Create parent directories (inside the already-verified root) and write UTF-8 atomically. */
export async function atomicWriteLocalFile(absPath: string, content: string): Promise<void> {
  const parentDir = path.dirname(absPath);
  await fs.mkdir(parentDir, { recursive: true });
  const tmpPath = path.join(parentDir, `.${path.basename(absPath)}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`);
  try {
    await fs.writeFile(tmpPath, content, { encoding: 'utf8', flag: 'wx' });
    await fs.rename(tmpPath, absPath);
  } catch (err) {
    await fs.rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}
