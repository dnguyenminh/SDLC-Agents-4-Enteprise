/**
 * SA4E-394 SEC-01 — containment gate for the LEGACY (base_dir-omitted) read
 * branch of call sites that must keep their legacy code path byte-for-byte
 * otherwise (C-3, e.g. the mem_ingest_file ingest-file handler).
 *
 * The base_dir branch routes through MultiWorktreePathResolver and is fully
 * contained; the legacy branch historically accepted ANY existing host path
 * (SEC-01 CWE-22 — an arbitrary-file-read primitive). This gate reuses the
 * resolver's own primitives (T5/T9 case-folded containment + T3 symlink
 * anti-escape, both from real-path-containment.ts — the SINGLE choke point
 * shared by every branch) to enforce:
 *   - relative inputs → the pinned legacy workspace root, via the shared
 *     `resolveWithinWorkspace` helper (same function the resolver legacy
 *     branch uses — identical legacy semantics, traversal + NUL rejected);
 *   - absolute inputs → pinned root first, then each configured allowlist
 *     root (legacy clients keep cross-worktree reads; containment + T3 hold);
 *   - anything else → rejected with the base_dir branch's typed error and
 *     its containment message verbatim (AC2 wording, BR-23 zero side effects).
 *
 * SA4E-475 F-1 — EVERY branch (relative, absolute, base_dir) now runs the
 * REAL-path choke point (`symlinkEscape`), because the string-only containment
 * check cannot see a junction/symlink inside the boundary that points outside
 * it (the leaking branch was the relative one — QA row 658693).
 *
 * Error-as-value: never throws on business paths (§1.4).
 */
import * as path from 'path';
import { containsFolded, isDriveRelativePath, symlinkEscape } from './real-path-containment.js';
import { resolveWithinWorkspace } from './path-safety.js';
import { pathError } from './path-resolution-errors.js';
import {
  sanitizePathText,
  type PathResolutionErr,
  type PathResolutionResult,
} from './path-resolution-types.js';

export interface LegacyReadGateInput {
  /** The call site's pinned legacy workspace root (BR-03 / C-3). */
  readonly pinnedRoot: string;
  /** Configured allowlist roots (MultiWorktreePathResolver.allowlistRoots()). */
  readonly allowlistRoots: readonly string[];
  /** `file_path` exactly as received — non-string/NUL handled inside. */
  readonly filePath: unknown;
}

/** Resolve a legacy (base_dir-omitted) read with full containment. */
export function resolveLegacyRead(input: LegacyReadGateInput): PathResolutionResult {
  const pinned = path.resolve(input.pinnedRoot);
  if (typeof input.filePath === 'string' && input.filePath.trim() !== '' && !input.filePath.includes('\0')) {
    const trimmed = input.filePath.trim();
    // SA4E-475 F-1 — a DRIVE-RELATIVE path (`C:foo`) is resolved against the
    // per-drive current directory, NOT against the requested root ⇒ reject it.
    if (isDriveRelativePath(trimmed)) {
      return rejection('file_path contains a drive-relative path (C:foo)', pinned);
    }
    if (!path.isAbsolute(trimmed)) {
      // Legacy relative semantics — a shared path-safety helper, byte-for-byte
      // equivalent to the resolver's own legacy branch (BR-02/BR-03).
      const within = resolveWithinWorkspace(pinned, trimmed);
      if (within !== null) {
        // SA4E-475 F-1 — REAL-path choke point. `resolveWithinWorkspace` is a
        // STRING check (`path.resolve` + prefix compare) and therefore blind to
        // a junction/symlink INSIDE the boundary that points OUTSIDE it: the
        // read followed the link and the out-of-boundary content was written
        // into the knowledge base (QA row 658693). The guard below resolves the
        // REAL path (junction aware) and re-checks containment against it.
        const escape = symlinkEscape(pinned, within);
        if (escape !== null) return containmentReject(pinned, escape);
        return { ok: true, resolvedPath: within, effectiveRoot: pinned, rootSource: 'legacy' };
      }
      return containmentReject(pinned, path.resolve(pinned, trimmed));
    }
    const resolved = path.resolve(trimmed); // BR-09 — normalize before containment
    const candidates = [pinned, ...input.allowlistRoots];
    for (const root of candidates) {
      const base = path.resolve(root);
      if (!containsFolded(base, resolved)) continue;
      const escape = symlinkEscape(base, resolved); // T3 — same guard as base_dir
      if (escape !== null) return containmentReject(base, escape);
      return { ok: true, resolvedPath: resolved, effectiveRoot: base, rootSource: 'legacy' };
    }
    return containmentReject(pinned, resolved);
  }
  return rejection(
    typeof input.filePath === 'string' && input.filePath.includes('\0')
      ? 'file_path contains invalid characters (NUL byte)'
      : 'file_path must be a non-empty string',
    pinned,
  );
}

/** Same message template as MultiWorktreePathResolver.containmentErr — AC2 verbatim. */
function containmentReject(root: string, resolvedPath: string): PathResolutionErr {
  return rejection(
    `Resolved path '${sanitizePathText(resolvedPath)}' is outside workspace root '${sanitizePathText(root)}'`,
    root,
  );
}

function rejection(detail: string, effectiveRoot: string): PathResolutionErr {
  return pathError('PATH_REJECTED_OUTSIDE_ALLOWLIST', detail, effectiveRoot, '');
}
