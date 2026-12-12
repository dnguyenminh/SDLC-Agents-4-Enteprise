/**
 * SA4E-445 — the token cost of a peer worker scope.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { listCodeFiles } from './delegation-estimate-files.js';
import { batchScopeBytes, isBatchScope } from './delegation-scope-batch.js';
import {
  AVG_BYTES_PER_LINE,
  SAFE_RATIO,
  STATIC_OVERHEAD,
  TASK_OVERHEAD,
  WORKER_WINDOW,
} from './delegation-estimate-constants.js';

/** Estimate the token cost of reviewing `scope` (static + task + file bytes/4). */
export function estimateScopeTokens(workspaceRoot: string, scope: string): number {
  // SA4E-445 Vòng 2.5: a BATCH scope carries an explicit file list ⇒ only
  // those files count (the whole folder would blow the worker window).
  if (isBatchScope(scope)) {
    return STATIC_OVERHEAD + TASK_OVERHEAD + Math.ceil(batchScopeBytes(workspaceRoot, scope) / 4);
  }
  const abs = path.join(workspaceRoot, scope);
  return STATIC_OVERHEAD + TASK_OVERHEAD + Math.ceil(scopeBytes(abs) / 4);
}

/** True when the scope is too big for a single worker window. */
export function isScopeTooBig(workspaceRoot: string, scope: string): boolean {
  return estimateScopeTokens(workspaceRoot, scope) > WORKER_WINDOW * SAFE_RATIO;
}

/**
 * SA4E-445 (recursive delegation): decide whether a TASK is too big for ONE
 * agent to handle — the P2 gate that applies to BOTH the coordinator AND every
 * worker (a worker can be a parent too). Extracts the scope from the task text
 * (e.g. "backend/src/rag"); falls back to the whole workspace when none is named.
 * A narrow scope fits → the agent EXECUTES it; only a genuinely too-big task
 * triggers re-delegation (recursion, bounded by peer.maxDepth).
 */
export function isTaskTooBig(workspaceRoot: string, task: string): boolean {
  if (!workspaceRoot) return false;
  // P4: a line-range scope (`path/to/file.ts#L1-500`) is estimated from its
  // line count, NOT from the whole file — otherwise a chunk of a huge file
  // always looks too big and the recursion gate re-delegates a scope that
  // already fits.
  const range = (task ?? '').match(/([\w./-]+\.[A-Za-z0-9]{1,6})#L(\d+)-(\d+)/);
  if (range) {
    // group 1 = path, group 2 = first line, group 3 = last line.
    const lines = Number(range[3]) - Number(range[2]) + 1;
    return STATIC_OVERHEAD + TASK_OVERHEAD + Math.ceil((lines * AVG_BYTES_PER_LINE) / 4) > WORKER_WINDOW * SAFE_RATIO;
  }
  const scopeMatch = (task ?? '').match(/(?:backend|extension|shared)\/[\w/.-]+/);
  const target = scopeMatch?.[0]?.replace(/\/$/, '') ?? '.';
  try {
    return estimateScopeTokens(workspaceRoot, target) > WORKER_WINDOW * SAFE_RATIO;
  } catch {
    return false; // fail-open: if we cannot estimate, assume it fits
  }
}

/** Byte size of a scope: a single file, or the sum of its code files. */
function scopeBytes(abs: string): number {
  try {
    const stat = fs.statSync(abs);
    if (stat.isFile()) {
      // P4: a scope can be a SINGLE FILE (leaf split / line-range parent).
      return stat.size;
    }
    return codeFileBytes(abs);
  } catch {
    return 0; // unreadable scope → treat as empty (fail-open)
  }
}

/** Sum of the sizes of the code files under a directory (unreadable files skipped). */
function codeFileBytes(abs: string): number {
  let bytes = 0;
  for (const f of listCodeFiles(abs)) {
    try {
      bytes += fs.statSync(f).size;
    } catch {
      /* skip unreadable */
    }
  }
  return bytes;
}
