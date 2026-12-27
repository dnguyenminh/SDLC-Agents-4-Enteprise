/**
 * SA4E-475 F-1 — shared error builders for the path-resolution contract.
 *
 * The message templates live in ONE place so the resolver, the legacy gate and
 * the read path cannot drift apart, and so the resolver module stays inside
 * the 200-line gate (SA4E-223 / BR-18).
 *
 * Every message keeps the byte-identical wording of the pre-SA4E-475 contract:
 *   - `PATH_REJECTED_OUTSIDE_ALLOWLIST` — base_dir not registered, or the
 *     resolved path escapes the effective root (AC2 wording).
 *   - `PATH_REJECTED_OUTSIDE_WORKSPACE` — LEGACY branch (base_dir omitted).
 */
import { sanitizePathText, type PathResolutionErr } from './path-resolution-types.js';

/** `CODE: detail` — the full message forwarded VERBATIM by the tool handlers. */
export function pathError(
  code: PathResolutionErr['code'], detail: string, effectiveRoot: string, resolvedPath: string,
): PathResolutionErr {
  return { ok: false, code, message: `${code}: ${detail}`, effectiveRoot, resolvedPath };
}

/** Base_dir branch containment message (AC2 wording, byte-identical). */
export function containmentErr(baseDir: string, resolvedPath: string): PathResolutionErr {
  return pathError(
    'PATH_REJECTED_OUTSIDE_ALLOWLIST',
    `Resolved path '${sanitizePathText(resolvedPath)}' is outside workspace root '${sanitizePathText(baseDir)}'`,
    baseDir,
    resolvedPath,
  );
}

/** LEGACY branch rejection for a REAL-path escape (BR-03 wording family). */
export function legacyEscapeErr(legacyRoot: string, filePath: string, realPath: string): PathResolutionErr {
  return pathError(
    'PATH_REJECTED_OUTSIDE_WORKSPACE',
    `Path rejected: ${sanitizePathText(filePath)} resolves to ${sanitizePathText(realPath)} — outside backend ` +
      `workspace ${sanitizePathText(legacyRoot)}.`,
    legacyRoot,
    realPath,
  );
}

/** LEGACY branch rejection for a drive-relative path (`C:foo`) — SA4E-475 F-1. */
export function legacyDriveRelativeErr(legacyRoot: string, filePath: string): PathResolutionErr {
  return pathError(
    'PATH_REJECTED_OUTSIDE_WORKSPACE',
    `Path rejected: ${sanitizePathText(filePath)} is drive-relative — outside backend workspace ` +
      `${sanitizePathText(legacyRoot)}.`,
    legacyRoot,
    '',
  );
}
