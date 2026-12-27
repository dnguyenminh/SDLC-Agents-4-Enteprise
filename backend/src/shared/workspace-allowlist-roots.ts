/**
 * SA4E-475 — allowlist ROOT helpers (extracted from workspace-allowlist.ts so
 * that file stays inside the 200-line gate, SA4E-223 / BR-18).
 *
 * - `foldKey` — case-folded allowlist key (P7 — win32 case-insensitive).
 * - `realpathIfExists` — P5 symlink resolution with ENOENT fallback.
 * - `mergeRequiredRoots` — the ALWAYS-allowed roots (SA4E-475: the repo root)
 *   are merged into the allowlist in legacy mode AND in multi-root mode, so
 *   `base_dir` = repo root is accepted even when the operator configures extra
 *   worktrees via MCP_WORKSPACE_ROOTS / MCP_WORKSPACE_ROOTS_FILE.
 */
import * as fs from 'fs';
import * as path from 'path';
import type { Logger } from 'pino';

/** Case-fold only on win32 (P7) — Set keys are normalized absolute paths. */
export function foldKey(p: string): string {
  return process.platform === 'win32' ? p.toLowerCase() : p;
}

/** P5 — resolve symlinks where the entry exists; ENOENT keeps the resolved path. */
export function realpathIfExists(entry: string, logger: Logger, warnings: string[]): string {
  try {
    return fs.realpathSync(entry);
  } catch {
    warnings.push(`allowlist entry '${entry}' does not exist — realpath unavailable`);
    logger.debug({ entry }, 'allowlist entry realpath unavailable — keeping resolved path');
    return entry;
  }
}

/** SA4E-475 — merge the always-allowed roots into the entries (dedupe, case-insensitive). */
export function mergeRequiredRoots(
  entries: readonly string[], required: readonly string[], logger: Logger, warnings: string[],
): string[] {
  if (required.length === 0) return [...entries];
  const merged = [...entries];
  const seen = new Set(merged.map(foldKey));
  for (const root of required) {
    const resolved = realpathIfExists(path.resolve(root), logger, warnings);
    const key = foldKey(resolved);
    if (seen.has(key)) continue; // dedupe (case-insensitive on win32)
    seen.add(key);
    merged.push(resolved);
  }
  return merged;
}
