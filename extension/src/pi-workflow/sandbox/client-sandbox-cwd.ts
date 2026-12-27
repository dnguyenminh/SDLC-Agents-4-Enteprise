/**
 * SA4E-445 — CLIENT-side sandbox (extension) — CWD resolution.
 */
import * as path from 'node:path';
import * as fs from 'node:fs';
import { SandboxViolationError } from './client-sandbox-constants.js';
import { resolveContainedPath } from '../../pi-agent/context-retrieval/path-containment.js';

/** SA4E-445 — resolve the sandbox cwd (absolute or relative) with containment. */
export function resolveSandboxCwd(workspaceRoot: string, relCwd?: string): string {
  if (!relCwd) return fs.realpathSync(workspaceRoot);
  const abs = path.isAbsolute(relCwd) ? path.resolve(relCwd) : path.resolve(workspaceRoot, relCwd);
  // extension resolveContainedPath(rootDir, candidatePath)
  const contained = resolveContainedPath(workspaceRoot, abs);
  if (!contained) throw new SandboxViolationError('SYMLINK_ESCAPE_FORBIDDEN', relCwd);
  // SA4E-445 (UAT 00:15): a contained-but-non-existent cwd silently spawns in a
  // missing dir → the model sees a confusing TS6231 / ENOENT and retries the
  // same wrong command. Fail fast with an actionable message instead.
  let stat: fs.Stats;
  try {
    stat = fs.statSync(contained);
  } catch {
    throw new SandboxViolationError(
      'CWD_NOT_FOUND',
      `cwd '${relCwd}' does not exist (resolved to ${contained}). ` +
        `cwd is RELATIVE TO THE WORKSPACE ROOT and is ALREADY the directory the command runs in — ` +
        `do NOT also prefix path args with it (e.g. with cwd="backend", run tsc --noEmit, NOT tsc --noEmit backend).`,
    );
  }
  if (!stat.isDirectory()) {
    throw new SandboxViolationError('CWD_NOT_A_DIRECTORY', `cwd '${relCwd}' is not a directory (${contained}).`);
  }
  return contained;
}