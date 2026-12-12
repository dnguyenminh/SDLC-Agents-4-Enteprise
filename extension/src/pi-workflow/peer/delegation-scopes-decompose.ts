/**
 * SA4E-445 — the workspace decomposition into narrow peer worker scopes.
 */
import { findCodeRoots } from './delegation-scopes-roots.js';
import { splitOversizedScopes } from './delegation-scopes-split.js';
import { MAX_DELEGATION_SCOPES } from './delegation-scopes-types.js';

/**
 * Split the workspace into narrow code scopes, ESTIMATING each scope's token
 * cost and SPLITTING any scope too big for a worker window (P2 of the
 * delegation architecture). Returns workspace-relative paths, or an empty array
 * when no code roots are found (caller falls back to the raw task).
 * @param nCtx - The worker context window (16K → wide dirs split into sub-modules)
 */
export function decomposeScopes(workspaceRoot: string, numWorkers: number, nCtx?: number): string[] {
  if (!workspaceRoot) return [];
  const codeRoots = findCodeRoots(workspaceRoot);
  if (codeRoots.length === 0) return [];
  // P2 + P4: split too-big scopes REPEATEDLY (subdir → file → line ranges)
  // until every scope fits a worker window or cannot be split further.
  const scopes = splitOversizedScopes(workspaceRoot, codeRoots, nCtx);
  // P1: cover ALL main directories — cap at the global worker budget so a large
  // backend/src (20+ subdirs) is not truncated to the alphabetically-first 3.
  return scopes.slice(0, MAX_DELEGATION_SCOPES);
}
