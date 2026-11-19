/**
 * Pipeline Stage H safe workspace source loader.
 * Delegates containment to createWorkspaceSourceLoader (SEC-06) and only
 * treats a genuinely absent regular path inside the workspace as empty (''),
 * while path traversal ('..'), absolute paths, escaping symlinks/junctions,
 * and dangling symlinks continue to fail closed.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createWorkspaceSourceLoader } from '../agent-tools/workspace-source-loader.js';
import { assertRelativeWorkspacePath, resolveWorkspacePath } from '../security/sandbox.js';

function isAbsentEntry(absPath: string): boolean {
  try {
    fs.lstatSync(absPath);
    return false;
  } catch (err) {
    return (err as NodeJS.ErrnoException)?.code === 'ENOENT';
  }
}

function canResolveInsideWorkspace(workspace: string, relDir: string): boolean {
  try {
    const real = resolveWorkspacePath(workspace, relDir);
    return fs.statSync(real).isDirectory();
  } catch {
    return false;
  }
}

function nearestExistingAncestorContained(workspace: string, normRel: string): boolean {
  let cur = path.posix.dirname(normRel);
  while (cur && cur !== '.' && cur !== '/') {
    const abs = path.join(workspace, cur);
    if (!isAbsentEntry(abs)) return canResolveInsideWorkspace(workspace, cur);
    const next = path.posix.dirname(cur);
    if (next === cur) break;
    cur = next;
  }
  return true;
}

/** True ONLY when lstat reports ENOENT on a valid relative path whose existing ancestor is contained. */
export function isGenuinelyAbsentInWorkspace(workspace: string, relativePath: string): boolean {
  try {
    assertRelativeWorkspacePath(relativePath);
  } catch {
    return false;
  }
  const normRel = relativePath.replaceAll('\\', '/');
  if (!isAbsentEntry(path.join(workspace, normRel))) return false;
  return nearestExistingAncestorContained(workspace, normRel);
}

/** Pipeline-only loader: returns '' for a genuinely absent workspace file; fails closed on all sandbox violations. */
export function safeWorkspaceLoader(workspace: string): (relativePath: string) => Promise<string> {
  const inner = createWorkspaceSourceLoader(workspace);
  return async (relativePath) => {
    try {
      return await inner(relativePath);
    } catch (err) {
      if (isGenuinelyAbsentInWorkspace(workspace, relativePath)) return '';
      throw err;
    }
  };
}
