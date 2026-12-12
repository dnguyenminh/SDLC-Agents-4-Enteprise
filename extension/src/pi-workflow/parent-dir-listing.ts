/**
 * Real directory listing of the nearest existing ancestor of a missing path (A1).
 * Gives the model exact names to copy after an ENOENT instead of guessing again.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { debugLog } from '../debug-logger';

const HIDDEN_DIRS = new Set(['.git', 'node_modules', 'dist', 'out']);

/** Result of listing the nearest existing directory. */
export interface ParentDirListing {
  dir: string;
  entries: string[];
  truncated: number;
  error?: string;
  /** SA4E-445 Q7: workspace root the listing was taken against (set by listNearestExistingDir). */
  root?: string;
}

function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function findExistingDir(root: string, missing: string): string {
  let dir = path.dirname(missing);
  while (isInside(root, dir) && dir !== path.dirname(dir)) {
    try {
      if (fs.statSync(dir).isDirectory()) return dir;
    } catch { /* not there yet: walk up */ }
    dir = path.dirname(dir);
  }
  return root;
}

/**
 * Lists the nearest existing directory above `missingPath` (inside the workspace).
 * Directories first with a trailing `/`; `.git`, `node_modules`, `dist`, `out` hidden.
 */
export function listNearestExistingDir(workspaceRoot: string, missingPath: string, maxEntries = 40): ParentDirListing {
  const root = path.resolve(workspaceRoot);
  const abs = path.isAbsolute(missingPath) ? path.resolve(missingPath) : path.resolve(root, missingPath);
  const dir = findExistingDir(root, abs);
  try {
    const all = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !(e.isDirectory() && HIDDEN_DIRS.has(e.name)));
    const names = all.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
    return { dir, entries: names.slice(0, maxEntries), truncated: Math.max(0, names.length - maxEntries), root };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? 'UNKNOWN';
    debugLog(`[parent-dir-listing] readdir failed (${code})`);
    return { dir, entries: [], truncated: 0, error: code };
  }
}

/**
 * Q7: one entry as a FULL workspace-relative path (forward slashes), so the
 * model can paste it straight into `read_code_block`. Keeps the trailing `/`
 * for directories. Without a `root` the bare entry name is returned.
 */
function relEntry(root: string, dir: string, entry: string): string {
  const isDir = entry.endsWith('/') || entry.endsWith('\\');
  const rel = path.relative(root, path.join(dir, isDir ? entry.slice(0, -1) : entry)).split(path.sep).join('/');
  return isDir ? `${rel}/` : rel;
}

/** One-line model-facing text for a listing (Q7: entries are workspace-relative when `root` is set). */
export function formatListing(listing: ParentDirListing): string {
  if (listing.error) return `[could not list ${listing.dir}: ${listing.error}]`;
  const names = listing.root ? listing.entries.map((e) => relEntry(listing.root as string, listing.dir, e)) : listing.entries;
  const more = listing.truncated > 0 ? ` ... (+${listing.truncated} more)` : '';
  return `[REAL LISTING of ${listing.dir}] ${names.join(' ')}${more}`;
}
