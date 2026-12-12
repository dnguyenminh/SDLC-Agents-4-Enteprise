/**
 * SA4E-445 Z2 — HOST-side pre-fetch of the worker scope (Factor 13 Appendix).
 *
 * Evidence (transcript `14-00-31-412`, tab `dae4bff9`): `get_module_context`
 * WAS offered to all 7 workers (schema 864 chars) and called 0/131 times, while
 * the workers burned 72 calls (47 `ls` + 13 `code_search` + 9 `mem_search` + 3
 * `get_workspace_info`) + 8 real ENOENTs just to DISCOVER the file names.
 *
 * The tool was not missing — it was not PULLING. So the HOST pre-fetches:
 *   1. the REAL file list of the scope (0 ms, deterministic, from disk);
 *   2. ONE `get_module_context` call (2.5 s timeout, fail-open).
 * Both are handed to the worker as a compact block (<= 1.800 chars).
 *
 * JJ8 fixes (delegated to worker-scope-prefetch-files.ts / worker-scope-prefetch-format.ts):
 *   (a) excludeTests skips __tests__ dirs and *.test.* files for non-QA roles;
 *   (b) round-robin order preserved (no global localeCompare sort);
 *   (c) "+N more files" notice when files are cut;
 *   (d) module context cut on line boundary (no mid-path/mid-JSON truncation).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveAssignedScopeDir } from '../session-host/tool-feedback-extension.js';
import { extractText } from '../../pi-agent/context-retrieval/search-provider.js';
import {
  collectAllFiles,
  collectFilesRoundRobin,
  SOURCE_EXT,
  TEST_FILE_RE,
  MAX_FILES_PER_SUBDIR,
} from './worker-scope-prefetch-files.js';
import {
  filesWithin,
  cutOnLineBoundary,
  formatPrefetch,
} from './worker-scope-prefetch-format.js';
import { isBatchScope } from './delegation-scope-batch.js';
import { listScopeFiles, type ScopePrefetchOptions } from './worker-scope-prefetch-list.js';

/** The MCP bridge subset the pre-fetch needs (fail-open when absent). */
export interface PrefetchBridge {
  isAvailable(): boolean;
  callTool(name: string, args: Record<string, unknown>): Promise<string>;
}

export interface ScopePrefetchResult {
  scope: string;
  realFiles: string[];
  moduleContextText: string;
  totalDiscovered: number;
}

/** Re-export MAX_FILES (backward compat). */
export const MAX_FILES = MAX_FILES_PER_SUBDIR;

/**
 * SA4E-445 AA6 — the chars RESERVED for the module context.
 *
 * LIVE EVIDENCE: 40 alphabetically-first files ate the whole 1.800-char
 * budget, so `MODULE KB RULES & KEY SYMBOLS` (`get_module_context`) was cut
 * to 0 chars — the tool was offered but carried NOTHING.
 */
export const MIN_MODULE_CONTEXT_CHARS = 550;

/** The timeout of the ONE `get_module_context` call (fail-open). */
export const MODULE_CONTEXT_TIMEOUT_MS = 2500;

/** The token budget requested from `get_module_context`. */
export const MODULE_CONTEXT_TOKEN_BUDGET = 350;

/** Re-export the scope listing + its helpers (public path UNCHANGED). */
export {
  listScopeFiles,
  buildSkipDirs,
  BASE_SKIP_DIRS,
  TEST_DIR_NAME,
  type ScopePrefetchOptions,
} from './worker-scope-prefetch-list.js';
/** Re-export file-collection helpers. */
export {
  collectFilesRoundRobin,
  collectAllFiles,
  filesWithin,
  cutOnLineBoundary,
  formatPrefetch,
};

/** The REAL source files of one scope (workspace-relative, source files first). */

/** Race one bridge call against the timeout (the bridge has no signal). */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const guard = new Promise<undefined>((resolve) => { timer = setTimeout(() => resolve(undefined), ms); timer.unref?.(); });
  try { return await Promise.race([promise, guard]); } finally { if (timer) clearTimeout(timer); }
}

/** ONE `get_module_context` call for the scope (fail-open). */
async function fetchModuleContext(bridge: PrefetchBridge | undefined, scope: string): Promise<string> {
  if (!bridge || typeof bridge.isAvailable !== 'function' || !bridge.isAvailable()) return '';
  try {
    const raw = await withTimeout(
      bridge.callTool('get_module_context', { module: scope, token_budget: MODULE_CONTEXT_TOKEN_BUDGET }),
      MODULE_CONTEXT_TIMEOUT_MS,
    );
    return raw === undefined ? '' : extractText(raw).trim();
  } catch { return ''; }
}

/** The structured pre-fetch result of one scope. */
export async function prefetchScope(
  workspaceRoot: string,
  rawScope: string | undefined,
  bridge?: PrefetchBridge,
  options: ScopePrefetchOptions = {},
): Promise<ScopePrefetchResult | undefined> {
  const scope = resolveAssignedScopeDir(workspaceRoot, rawScope);
  if (!scope) return undefined;
  // SA4E-445 Vòng 2.5: keep the BATCH file list (the resolved dir has none).
  const lookup = isBatchScope(rawScope ?? '') ? String(rawScope) : scope;
  const result = listScopeFiles(workspaceRoot, lookup, options);
  const realFiles = Array.isArray(result) ? result : result.files;
  const totalDiscovered = Array.isArray(result) ? result.length : result.totalDiscovered;
  const moduleContextText = await fetchModuleContext(bridge, scope);
  return { scope, realFiles, moduleContextText, totalDiscovered };
}

/**
 * Pre-fetch the scope context and render the compact block for the worker.
 * @returns '' when the scope is not a real directory (fail-open).
 */
export async function prefetchWorkerScope(
  workspaceRoot: string,
  rawScope: string | undefined,
  bridge?: PrefetchBridge,
  maxChars = 1800,
  options: ScopePrefetchOptions = {},
): Promise<string> {
  const result = await prefetchScope(workspaceRoot, rawScope, bridge, options);
  if (!result) return '';
  return formatPrefetch(result.scope, result.realFiles, result.moduleContextText, maxChars, result.totalDiscovered);
}