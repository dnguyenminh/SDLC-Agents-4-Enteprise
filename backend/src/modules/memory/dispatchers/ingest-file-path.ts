/**
 * The path gate of the file ingest (SA4E-460).
 *
 * SA4E-475 F-1 — the READ path is re-checked against the EFFECTIVE root that
 * the gate approved (not the app workspace), so the cross-worktree legacy read
 * (an allowlisted root) stays valid while a junction escape can never reach
 * `fs.readFile`.
 */
import { logger } from './crud-shared.js';
import {
  hasBaseDirArg,
  type MultiWorktreePathResolver,
} from '../../../shared/multi-worktree-path-resolver.js';
import { getSharedPathResolver } from '../../../shared/path-resolver-provider.js';
import { resolveLegacyRead } from '../../../shared/legacy-path-gate.js';

type Args = Record<string, unknown>;

/** The gated path of the ingested file. */
export interface ResolvedFilePath {
  filePath: string;
  effectiveRoot: string;
  error?: string;
}

/** True when the caller already supplied file content — server never reads disk. */
export function hasInlineIngestContent(a: Args): boolean {
  const hasText = typeof a.content === 'string' && a.content.trim().length > 0;
  const hasB64 = typeof a.content_base64 === 'string' && a.content_base64.trim().length > 0;
  return hasText || hasB64;
}

/** Resolve + gate the path of the ingested file. */
export function resolveIngestFilePath(a: Args, workspace: string, pathResolver?: MultiWorktreePathResolver): ResolvedFilePath {
  const filePath = a.file_path as string;
  if (!filePath || typeof filePath !== 'string') return { filePath: '', effectiveRoot: workspace, error: 'Error: file_path required' };
  // Client already read the file and sent inline content — no server disk read, so do NOT gate on server allowlist.
  if (hasInlineIngestContent(a)) {
    if (filePath.includes('\0')) return { filePath: '', effectiveRoot: workspace, error: 'Error: invalid file_path (NUL byte)' };
    return { filePath: filePath.trim(), effectiveRoot: workspace };
  }
  if (hasBaseDirArg(a)) return resolveBaseDirPath(a, filePath, workspace, pathResolver);
  return resolveLegacyFilePath(filePath, workspace, pathResolver);
}

/** SA4E-394 — the base_dir branch resolves the source via the shared resolver. */
function resolveBaseDirPath(a: Args, filePath: string, workspace: string, pathResolver?: MultiWorktreePathResolver): ResolvedFilePath {
  const resolution = (pathResolver ?? getSharedPathResolver(logger)).resolve({
    filePath, baseDir: a.base_dir, workspaceRoot: a.workspace_root,
  });
  if (!resolution.ok) return { filePath, effectiveRoot: workspace, error: `Error: ${resolution.message}` };
  return { filePath: resolution.resolvedPath, effectiveRoot: resolution.effectiveRoot };
}

/** SEC-01 — the legacy branch stays contained (pinned root + allowlist roots). */
function resolveLegacyFilePath(filePath: string, workspace: string, pathResolver?: MultiWorktreePathResolver): ResolvedFilePath {
  const gate = resolveLegacyRead({
    pinnedRoot: workspace,
    allowlistRoots: (pathResolver ?? getSharedPathResolver(logger)).allowlistRoots(),
    filePath,
  });
  if (!gate.ok) return { filePath, effectiveRoot: workspace, error: `Error: ${gate.message}` };
  return { filePath, effectiveRoot: gate.effectiveRoot };
}
