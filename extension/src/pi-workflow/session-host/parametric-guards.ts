/**
 * Parametric Guards — pure mathematical helpers for loop detection, dedupe
 * ROI thresholds, Poisson exploration caps, self-transcript path protection,
 * and structured XML-leak sanitization. Zero magic numbers inside formulas.
 */
import * as path from 'node:path';

/** Typed guard policy — SINGLE place where default coefficients live. */
export interface GuardPolicy {
  /** Prior probability `pi` that a tool sequence is a genuine loop. */
  loopPrior: number;
  /** Likelihood `p_L` of an identical repeat given a loop state. */
  loopLikelihoodRepeat: number;
  /** Likelihood `p_0` of an identical repeat during normal work. */
  normalLikelihoodRepeat: number;
  /** Posterior threshold for warning / 0-char loop-break. */
  loopWarnPosterior: number;
  /** Posterior threshold for hard block. */
  loopBlockPosterior: number;
  /** Maximum repeat count searched when deriving thresholds. */
  loopMaxSearchK: number;
  /** Minimum net savings ratio required to replace a result with a stub. */
  dedupeRoiRatio: number;
  /** Poisson z-score for exploration warning. */
  explorationWarnZ: number;
  /** Poisson z-score for exploration hard cap. */
  explorationCapZ: number;
}

export const DEFAULT_GUARD_POLICY: Readonly<GuardPolicy> = Object.freeze({
  loopPrior: 0.15,
  loopLikelihoodRepeat: 0.85,
  normalLikelihoodRepeat: 0.10,
  loopWarnPosterior: 0.65,
  loopBlockPosterior: 0.90,
  loopMaxSearchK: 20,
  dedupeRoiRatio: 0.50,
  explorationWarnZ: 1.5,
  explorationCapZ: 2.5,
});

/** Merge caller overrides onto `DEFAULT_GUARD_POLICY`. */
export function resolveGuardPolicy(overrides?: Partial<GuardPolicy>): GuardPolicy {
  return overrides ? { ...DEFAULT_GUARD_POLICY, ...overrides } : { ...DEFAULT_GUARD_POLICY };
}

/**
 * Bayesian posterior `P(loop | k consecutive repeats)`:
 *   odds = (pi / (1 - pi)) * (p_L / p_0)^k
 *   P    = odds / (1 + odds)
 */
export function bayesianLoopPosterior(k: number, overrides?: Partial<GuardPolicy>): number {
  const p = resolveGuardPolicy(overrides);
  if (k <= 0) return p.loopPrior;
  const prior = Math.min(Math.max(p.loopPrior, 1e-6), 1 - 1e-6);
  const pL = Math.min(Math.max(p.loopLikelihoodRepeat, 1e-6), 1);
  const p0 = Math.min(Math.max(p.normalLikelihoodRepeat, 1e-6), 1);
  const lr = pL / p0;
  const odds = (prior / (1 - prior)) * Math.pow(lr, k);
  if (!Number.isFinite(odds)) return 1;
  return odds / (1 + odds);
}

/** Find the smallest repeat counts `(kWarn, kBlock)` meeting policy posteriors. */
export function deriveLoopThresholds(overrides?: Partial<GuardPolicy>): { kWarn: number; kBlock: number } {
  const p = resolveGuardPolicy(overrides);
  let kWarn = p.loopMaxSearchK;
  let kBlock = p.loopMaxSearchK;
  for (let k = 1; k <= p.loopMaxSearchK; k += 1) {
    const post = bayesianLoopPosterior(k, p);
    if (kWarn === p.loopMaxSearchK && post >= p.loopWarnPosterior) kWarn = k;
    if (kBlock === p.loopMaxSearchK && post >= p.loopBlockPosterior) {
      kBlock = k;
      break;
    }
  }
  return { kWarn, kBlock };
}

/**
 * Minimum chars worth deduping so the stub always achieves at least `roiRatio`
 * net reduction: `ceil(stubLength / (1 - roiRatio))`.
 */
export function deriveDedupeMinChars(stubLength: number, roiRatio: number = DEFAULT_GUARD_POLICY.dedupeRoiRatio): number {
  const denom = Math.max(1e-3, 1 - Math.min(Math.max(roiRatio, 0), 0.99));
  return Math.ceil(Math.max(0, stubLength) / denom);
}

/**
 * Poisson-derived exploration bounds around expected call count `kStar`:
 *   warn = ceil(k* + zWarn * sqrt(k*))
 *   cap  = ceil(k* + zCap  * sqrt(k*))
 */
export function deriveExplorationCap(
  kStar: number,
  overrides?: Partial<GuardPolicy>,
): { warn: number; cap: number } {
  const p = resolveGuardPolicy(overrides);
  const lambda = Math.max(0, Number.isFinite(kStar) ? kStar : 0);
  const root = Math.sqrt(lambda);
  const warn = Math.ceil(lambda + p.explorationWarnZ * root);
  const cap = Math.max(warn, Math.ceil(lambda + p.explorationCapZ * root));
  return { warn, cap };
}

const SELF_TRANSCRIPT_SEG_RE = /(?:^|\/)\.(?:code-intel|pi)\/sessions(?:\/|$)/i;

/** Normalize a raw path (slashes, `..`, trailing slash) for containment checks. */
function normalizePosixLike(rawPath: string): string {
  const unified = rawPath.replace(/\\/g, '/').trim();
  if (!unified) return '';
  const normalized = path.posix.normalize(unified);
  return normalized.replace(/\/+$/, '');
}

/**
 * True when `rawPath` targets the `.pi/sessions/` transcript directory (or the
 * exact `activeSessionPath`), unless explicitly present in `allowlist`.
 */
export function isSelfTranscriptPath(
  rawPath: string | undefined,
  activeSessionPath?: string,
  allowlist?: readonly string[],
): boolean {
  if (!rawPath || typeof rawPath !== 'string') return false;
  const norm = normalizePosixLike(rawPath);
  if (!norm) return false;
  if (allowlist?.some((allowed) => normalizePosixLike(allowed).toLowerCase() === norm.toLowerCase())) {
    return false;
  }
  if (SELF_TRANSCRIPT_SEG_RE.test(norm)) return true;
  if (activeSessionPath) {
    const normActive = normalizePosixLike(activeSessionPath).toLowerCase();
    if (normActive && norm.toLowerCase() === normActive) return true;
  }
  return false;
}

const XML_LEAK_RE = /<\/?(?:function|tool_call|invoke|parameter)(?:\s+[^>]*|\s*=\s*[^>]*)?>/i;

/**
 * Detect XML tool-call tag leakage inside structured control arguments.
 * Returns `{ ok: true, value }` or `{ ok: false, reason, leakedTag }`.
 */
export function sanitizeStructuredXmlArg(
  value: unknown,
): { ok: true; value: string } | { ok: false; reason: string; leakedTag: string } {
  if (typeof value !== 'string') return { ok: true, value: '' };
  const match = value.match(XML_LEAK_RE);
  if (!match) return { ok: true, value: value.trim() };
  return {
    ok: false,
    leakedTag: match[0],
    reason: `Structured argument contains leaked XML tool tag "${match[0]}"`,
  };
}
