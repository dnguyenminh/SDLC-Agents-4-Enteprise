/**
 * SA4E-223 F-01 — Symlink containment guard for the workspace scanner.
 *
 * The shared `isWithinRoot` (shared/path-safety.ts) only does `path.resolve`,
 * which does NOT dereference symlinks. A symlink *inside* the workspace that
 * points *outside* it would therefore pass a string-based containment check yet
 * be read via `fs.readFileSync`/`statSync` following the link. We canonicalize
 * with `fs.realpathSync` so the real target is what we verify against.
 *
 * SA4E-475 F-1 — the implementation was EXTRACTED to
 * `shared/real-path-containment.ts` so the shared file-access pipeline and the
 * indexer scanner share ONE primitive (no duplicated containment logic). This
 * module keeps its original public API for its 4 production consumers
 * (file-scanner, async-file-scanner, file-scanner/traversal, security/sandbox).
 */
import { containsPath } from '../../shared/real-path-containment.js';

export {
  canonicalRealPathSync,
  resolveWorkspaceRoot,
  resolveContainedPath,
} from '../../shared/real-path-containment.js';

/**
 * Returns true when the already-canonicalized `realPath` lies inside the
 * already-canonicalized `root` (or equals it). Callers must pass real paths.
 *
 * Argument order is kept as-is for backwards compatibility with the indexer
 * callers (`isWithinWorkspace(candidate, root)`).
 */
export function isWithinWorkspace(realPath: string, root: string): boolean {
  return containsPath(root, realPath);
}
