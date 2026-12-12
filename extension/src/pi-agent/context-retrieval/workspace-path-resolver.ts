/**
 * SA4E-445 D3 — ONE workspace-file resolver for every citation.
 *
 * UAT (2026-11-26) root cause: `read_code_block` resolved a cited path with a
 * monorepo-prefix fallback, while the EBV verifier (`finding-verify.ts`) only
 * tried the EXACT relative path from the repo root. A worker that cited
 * `peer/bus.ts`, `e2e/src/config/env.ts` or `ProxyAgentFactory.ts` was
 * therefore marked `[SYSTEM-CHECK UNVERIFIED]` although the file really exists
 * — 4/4 recalled entries were downgraded and two REAL bugs were dropped from
 * the final report.
 *
 * This module is the single resolver used by BOTH sides:
 *   1. the exact workspace-relative path,
 *   2. the de-duplicated path (`extension/src/extension/...`),
 *   3. the monorepo-prefixed path (`extension/…`, `backend/…`, `e2e/…`),
 *   4. a unique path SUFFIX match (scope-relative citations like `peer/bus.ts`),
 *   5. a unique BASENAME match (bare file names like `runtime-overrides.ts`).
 *
 * Ambiguity (several candidates) is NEVER resolved — it stays "not found", so
 * a wrong citation can never be "verified" by luck.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveContainedPath } from './path-containment.js';

/** The monorepo packages a package-relative citation can belong to. */
export const MONOREPO_PREFIXES = ['extension', 'backend', 'e2e'] as const;

/** A file that exists inside the workspace. */
export interface WorkspaceFile {
  /** Absolute path (always inside the workspace). */
  absolute: string;
  /** Workspace-relative path of the file that exists (for the code index). */
  effectivePath: string;
}

/** The outcome of resolving one cited path. */
export type WorkspaceFileResolution =
  | { kind: 'found'; file: WorkspaceFile }
  /** Several files match — the citation is ambiguous, so it stays unresolved. */
  | { kind: 'ambiguous'; candidates: string[] }
  /** The path is inside the workspace but no file exists there. */
  | { kind: 'missing'; absolute: string }
  /** The path is outside the workspace (or the root is unknown). */
  | { kind: 'rejected' };

/** Directories that never contain a citable source file. */
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'out', 'build', 'coverage', '.pi', '.vscode-test', '.next', 'tmp']);
/** Bounded walk — the scan is a fallback, never an exhaustive index. */
const SCAN_BUDGET = 20_000;
const SCAN_MAX_DEPTH = 12;
const SCAN_TTL_MS = 10_000;
const SCAN_CACHE_MAX = 4;

interface ScanEntry { at: number; files: string[] }
const scanCache = new Map<string, ScanEntry>();

/** Cached, bounded list of every file under `root` (workspace-relative). */
function listWorkspaceFiles(root: string): string[] {
  const hit = scanCache.get(root);
  if (hit && Date.now() - hit.at < SCAN_TTL_MS) return hit.files;
  const files: string[] = [];
  walk(root, root, files, 0);
  if (scanCache.size >= SCAN_CACHE_MAX) scanCache.clear();
  scanCache.set(root, { at: Date.now(), files });
  return files;
}

/** Depth- and size-bounded recursive walk (build output and deps skipped). */
function walk(root: string, dir: string, out: string[], depth: number): void {
  if (depth > SCAN_MAX_DEPTH || out.length >= SCAN_BUDGET) return;
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (out.length >= SCAN_BUDGET) return;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(root, abs, out, depth + 1); }
    else if (e.isFile()) out.push(path.relative(root, abs).replace(/\\/g, '/'));
  }
}

/** Drop a duplicated package prefix (`extension/src/extension/…`). */
function dedupePrefix(filePath: string): string {
  return filePath
    .replace(/^(extension\/src)\/extension\//, '$1/')
    .replace(/^(backend\/src)\/backend\//, '$1/');
}

/** Normalize a cited path for comparison (slashes, no leading `./`). */
function normalizeRef(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
}

/** Existing file inside the workspace, or null. */
function existing(root: string, candidate: string): WorkspaceFile | null {
  const abs = resolveContainedPath(root, candidate);
  if (!abs) return null;
  try { if (!fs.statSync(abs).isFile()) return null; } catch { return null; }
  return { absolute: abs, effectivePath: normalizeRef(candidate) };
}

/**
 * Resolve a cited path against the workspace.
 *
 * @param workspaceRoot the workspace root (empty = unknown → rejected)
 * @param filePath the cited path (relative or absolute)
 */
export function resolveWorkspaceFile(workspaceRoot: string, filePath: string): WorkspaceFileResolution {
  if (typeof workspaceRoot !== 'string' || workspaceRoot.trim().length === 0) return { kind: 'rejected' };
  if (typeof filePath !== 'string' || filePath.trim().length === 0) return { kind: 'rejected' };
  const ref = normalizeRef(filePath.trim());

  // 1 — exact path.
  const direct = existing(workspaceRoot, ref);
  if (direct) return { kind: 'found', file: direct };

  // 2 — de-duplicated package prefix.
  const deduped = dedupePrefix(ref);
  if (deduped !== ref) {
    const hit = existing(workspaceRoot, deduped);
    if (hit) return { kind: 'found', file: hit };
  }

  // 3 — monorepo prefix (`src/foo.ts` → `extension/src/foo.ts`).
  const prefixed: string[] = [];
  for (const pkg of MONOREPO_PREFIXES) {
    if (ref.startsWith(`${pkg}/`)) continue;
    const hit = existing(workspaceRoot, `${pkg}/${ref}`);
    if (hit) prefixed.push(hit.effectivePath);
  }
  if (prefixed.length === 1) return { kind: 'found', file: existing(workspaceRoot, prefixed[0]!)! };
  if (prefixed.length > 1) return { kind: 'ambiguous', candidates: prefixed };

  // 4 + 5 — unique suffix / basename match (scope-relative citations).
  const files = listWorkspaceFiles(workspaceRoot);
  const suffix = files.filter((f) => f === ref || f.endsWith(`/${ref}`));
  if (suffix.length === 1) return { kind: 'found', file: { absolute: path.join(workspaceRoot, suffix[0]!), effectivePath: suffix[0]! } };
  if (suffix.length > 1) return { kind: 'ambiguous', candidates: suffix.slice(0, 5) };
  if (!ref.includes('/')) {
    const byName = files.filter((f) => path.posix.basename(f) === ref);
    if (byName.length === 1) return { kind: 'found', file: { absolute: path.join(workspaceRoot, byName[0]!), effectivePath: byName[0]! } };
    if (byName.length > 1) return { kind: 'ambiguous', candidates: byName.slice(0, 5) };
  }

  // Contained but missing — the caller may show a listing of the parent dir.
  const contained = resolveContainedPath(workspaceRoot, ref);
  return contained ? { kind: 'missing', absolute: contained } : { kind: 'rejected' };
}

/**
 * Convenience for the verifier: the cited file, or null when it does not
 * exist / is ambiguous / is outside the workspace.
 */
export function resolveCitedFile(workspaceRoot: string, filePath: string): WorkspaceFile | null {
  const r = resolveWorkspaceFile(workspaceRoot, filePath);
  return r.kind === 'found' ? r.file : null;
}

/** Test hook — drop the scan cache. */
export function resetWorkspaceScanCache(): void {
  scanCache.clear();
}
