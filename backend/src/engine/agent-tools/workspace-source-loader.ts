/**
 * SA4E-420 — Source loader for read_code_block: reads a workspace-relative
 * file, refusing anything that resolves outside the workspace root.
 * SEC-06: containment is decided on the canonical REAL path (symlinks are
 * dereferenced first) via the shared sandbox guard, not on a lexical prefix.
 */
import { readFile } from 'node:fs/promises';
import { resolveWorkspacePath, SandboxViolationError } from '../security/sandbox.js';

export function createWorkspaceSourceLoader(workspace: string): (relativePath: string) => Promise<string> {
  return async (relativePath) => {
    let abs: string;
    try {
      abs = resolveWorkspacePath(workspace, relativePath);
    } catch (err) {
      if (err instanceof SandboxViolationError) throw new Error(`PATH_OUTSIDE_WORKSPACE: ${relativePath} (${err.rule})`);
      throw err;
    }
    return readFile(abs, 'utf8');
  };
}

/**
 * Query-embedding stub: no synchronous embedder exists in the backend (the
 * embedding service is async). searchSymbols treats a throwing embedFn as
 * "vector path unavailable" and returns lexical (BM25) results only.
 */
export function unavailableQueryEmbedder(): never {
  throw new Error('QUERY_EMBEDDER_UNAVAILABLE: sync query embedding not wired; lexical search only');
}
