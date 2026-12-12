/**
 * SA4E-355 Task 6 (UC-06, OI-1) — the session behavior TIER of the host.
 *
 * (Split out of session-host/types.ts — the repo standard keeps every file
 * inside 200 lines; the public API is unchanged because `types.ts` re-exports
 * every symbol below.)
 *
 * The tier is resolved from the REAL nCtx (window-based primary — a
 * deterministic constraint, not the model name). The binary `classifyTier`
 * rule (nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD → small) is applied onto the
 * 3-tier behavior scale from FSD §3.6.4: small ≤ 16.384; medium < 128.000;
 * large ≥ 128.000.
 */
import { SMALL_CONTEXT_WINDOW_THRESHOLD } from '../../pi-agent/model-router.js';

export type SessionTier = 'small' | 'medium' | 'large';

/** Large-tier floor (FSD §3.6.4: large ≥ 128k — no compression, full loadout). */
export const LARGE_CONTEXT_WINDOW_THRESHOLD = 128000;

/**
 * Resolves the behavior tier from the resolved nCtx.
 * Invalid windows fail safe to small (EF-1 UC-06: unknown → safe side).
 */
export function resolveSessionTier(nCtx: number): SessionTier {
  if (!Number.isFinite(nCtx) || nCtx <= 0) return 'small';
  if (nCtx <= SMALL_CONTEXT_WINDOW_THRESHOLD) return 'small';
  if (nCtx >= LARGE_CONTEXT_WINDOW_THRESHOLD) return 'large';
  return 'medium';
}

/**
 * BR-04 compression condition with Task 6 tier wiring: over-budget static OR
 * small tier (forced even on surplus); medium/large on surplus stay
 * byte-identical (Wave 2/3 behavior preserved).
 */
export function resolveShouldCompress(
  measuredStaticTokens: number,
  staticBudget: number,
  tier: SessionTier
): boolean {
  return measuredStaticTokens > staticBudget || tier === 'small';
}
