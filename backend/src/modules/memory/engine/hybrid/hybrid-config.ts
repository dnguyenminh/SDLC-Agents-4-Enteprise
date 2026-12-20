/**
 * SA4E-461 Wave 2 — the hybrid-surface feature flag (H6 non-exposure).
 *
 * DPG §5.3: the hybrid `mem_search` behaviour is NOT enabled for real
 * callers until the C7 gate evidence lands (QA execution + C8 posture).
 * The flag keeps the surface DARK by default in every environment; the
 * legacy FTS + composite path stays the shipped behaviour until flipped.
 *
 * TDD §10.6 sanctions the config gate ("nếu SM yêu cầu canary → gate bằng
 * config env (DEV đề xuất, TDD không bắt buộc)").
 */

/** The environment variable that enables the hybrid path (exact '1'). */
export const HYBRID_SEARCH_ENV_VAR = 'KB_HYBRID_SEARCH_ENABLED';

/** Is the hybrid search path enabled? Fail-closed: only an exact '1'. */
export function isHybridSearchEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env[HYBRID_SEARCH_ENV_VAR] ?? '') === '1';
}
