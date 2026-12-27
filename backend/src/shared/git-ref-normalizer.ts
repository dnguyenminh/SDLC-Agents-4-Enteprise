/**
 * Canonical Git ref normalization and deterministic repository key hashing.
 * SA4E-481: ADR-01 (ref_name format), ADR-05 (repo_key fallback), SEC-06 (syntax checks).
 */
import { createHash } from 'node:crypto';

/** Maximum allowed length for a normalized git ref name. */
export const MAX_REF_NAME_LENGTH = 255;

/** Sentinel ref values that are non-branch markers and cannot be finalized. */
const SENTINEL_REFS = new Set(['detached', 'workspace']);

/** Disallowed git-ref characters and patterns (SEC-06: argument-injection safe). */
// eslint-disable-next-line no-control-regex
const INVALID_REF_PATTERN = /^-|\/$|\.lock$|@\{|\.\.|[\x00-\x1f\x7f ~^:?*[\\]/;

export type RefValidationResult =
  | { ok: true; refName: string }
  | { ok: false; error: string };

/** Strip leading `refs/heads/` at most once and trim outer whitespace. */
function stripHeadsPrefix(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.startsWith('refs/heads/') ? trimmed.slice('refs/heads/'.length) : trimmed;
}

/** Validate and normalize a git ref name (preserves exact case, ADR-01). */
export function validateRefName(raw: string | null | undefined): RefValidationResult {
  if (typeof raw !== 'string') return { ok: false, error: 'ref_name must be a string' };
  const normalized = stripHeadsPrefix(raw);
  if (!normalized) return { ok: false, error: 'ref_name must not be empty' };
  if (normalized.length > MAX_REF_NAME_LENGTH) {
    return { ok: false, error: `ref_name exceeds ${MAX_REF_NAME_LENGTH} characters` };
  }
  if (INVALID_REF_PATTERN.test(normalized)) {
    return { ok: false, error: 'ref_name contains invalid git ref characters or syntax' };
  }
  return { ok: true, refName: normalized };
}

/** Normalize an optional ref name; returns `null` for null/undefined/empty. Throws on invalid. */
export function normalizeRefName(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string' && raw.trim() === '') return null;
  const result = validateRefName(raw);
  if (!result.ok) throw new Error(`KB_INVALID_REF_NAME: ${result.error}`);
  return result.refName;
}

/** Returns true for non-promotable sentinel refs (`detached`, `workspace`). */
export function isSentinelRef(refName: string | null | undefined): boolean {
  if (!refName) return false;
  const normalized = stripHeadsPrefix(refName).toLowerCase();
  return SENTINEL_REFS.has(normalized);
}

/** Parse configured default/release branches from `KB_DEFAULT_BRANCHES` (default `main,master`). */
export function getDefaultBranches(): string[] {
  const raw = process.env.KB_DEFAULT_BRANCHES ?? 'main,master';
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

/** Returns true when `refName` matches a configured default/release branch. */
export function isDefaultBranch(refName: string | null | undefined): boolean {
  if (!refName) return false;
  const normalized = stripHeadsPrefix(refName);
  return getDefaultBranches().includes(normalized);
}

/** Coerce empty/whitespace strings to `null` for NULL-safe SQL indexing (ADR-02). */
export function emptyToNull(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

/** Normalize SSH/HTTPS git remote URL to a canonical host/path string (ADR-05). */
export function normalizeRemoteUrl(originUrl: string): string {
  const trimmed = originUrl.trim();
  const sshMatch = /^git@([^:]+):(.+)$/i.exec(trimmed);
  if (sshMatch) {
    const host = sshMatch[1].toLowerCase();
    const repoPath = sshMatch[2].replace(/\.git$/i, '').replace(/\/+$/, '');
    return `https://${host}/${repoPath}`;
  }
  try {
    const parsed = new URL(trimmed);
    const repoPath = parsed.pathname.replace(/\.git$/i, '').replace(/\/+$/, '');
    return `${parsed.protocol.toLowerCase()}//${parsed.hostname.toLowerCase()}${repoPath}`;
  } catch {
    return trimmed.replace(/\.git$/i, '').replace(/\/+$/, '').toLowerCase();
  }
}

/** Compute deterministic SHA-256 `repo_key` (ADR-05, worktree-stable). */
export function computeRepoKey(
  projectId: string, displayName: string, originUrl?: string | null,
): string {
  if (originUrl && originUrl.trim().length > 0) {
    const canonical = normalizeRemoteUrl(originUrl);
    const hash = createHash('sha256').update(canonical).digest('hex');
    return `url:${hash}`;
  }
  const hash = createHash('sha256').update(`${projectId}:${displayName}`).digest('hex');
  return `local:${hash}`;
}
