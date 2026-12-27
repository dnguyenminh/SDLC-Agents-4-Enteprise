/**
 * Token estimator — the conservative, auditable budget math — SA4E-468.
 *
 * TDD §5.1-§5.3 (AC-B.2) + the SM charter (the `char/4` heuristic is the
 * ROOT CAUSE of the 14,886 `context_overflow` failures).
 *
 * The measured failure (TDD §5.1): the estimator said `<= 29,968` tokens while
 * the provider measured `>= 31,969` tokens for the SAME prompt — an
 * under-estimate of at least 6.7 %. Dense Pega content (long identifiers,
 * escaped XML, base64 blobs, whitespace-free JSON) tokenises at FEWER than 4
 * characters per token, which is exactly what the old heuristic assumed.
 *
 * The defence is layered (TDD §5.3):
 *   1. the conservative ratio 3.0 chars/token (instead of 4.0);
 *   2. a 15 % safety margin applied EXACTLY ONCE — in the budget guard;
 *   3. an optional exact tokenizer when one exists for the active model.
 *
 * The margin is applied ONCE, in `BudgetGuard.check` — the guard computes the
 * AUTHORITATIVE budget and hands it to the prompt builder, so the two can
 * never disagree. Applying it twice would yield 0.85 x 0.85 = 0.72.
 */

/** The conservative character ratio — 3.0 chars/token (NOT 4.0). */
export const CONSERVATIVE_CHARS_PER_TOKEN = 3.0;

/** The safety margin — 15 % head-room on top of the ratio. */
export const SAFETY_MARGIN = 0.85;

/**
 * The marker of the deployed overflow fix (TDD §8.2 step 1).
 *
 * The drain runner verifies this marker BEFORE it re-queues the
 * `context_overflow` rows: re-queueing them with the OLD estimator would
 * reproduce the very same failures. The marker lives in the CODE, so a run
 * from a pre-fix build is refused with exit code 3
 * (`KB_BACKLOG_FIX_NOT_DEPLOYED`).
 */
export const TOKEN_ESTIMATOR_VERSION = 'sa4e-468/3.0/0.85';

/** An exact tokenizer — it always wins over the heuristic. */
export interface ExactTokenizer {
  encode(text: string): number[];
}

/** The budget math of one enrichment call. */
export interface TokenEstimator {
  /** The conservative token count — it MUST never under-estimate. */
  estimate(text: string): number;
  /** The ratio actually used — surfaced in the logs so the calibration is auditable. */
  readonly charsPerToken: number;
  /** The budget actually handed to the prompt builder / the guard. */
  applyMargin(tokens: number): number;
}

/** The conservative estimator — the default of the enrichment pipeline. */
export class ConservativeTokenEstimator implements TokenEstimator {
  constructor(private readonly exact?: ExactTokenizer) {}

  get charsPerToken(): number { return CONSERVATIVE_CHARS_PER_TOKEN; }

  /** The conservative token count of a text. */
  estimate(text: string): number {
    if (this.exact) return this.exact.encode(text).length;
    return Math.ceil((text?.length ?? 0) / CONSERVATIVE_CHARS_PER_TOKEN);
  }

  /** The budget after the safety margin — applied ONCE, by the guard. */
  applyMargin(tokens: number): number {
    if (!Number.isFinite(tokens)) return 0;
    return Math.floor(tokens * SAFETY_MARGIN);
  }
}

/** The shared default instance — one estimator per handler. */
export const defaultTokenEstimator = new ConservativeTokenEstimator();

/**
 * Is the overflow fix deployed in THIS build?
 *
 * The drain runner refuses to re-queue the `context_overflow` rows when the
 * marker is absent or different (TDD §8.2 step 1).
 */
export function isOverflowFixDeployed(marker: string | undefined | null): boolean {
  return typeof marker === 'string' && marker === TOKEN_ESTIMATOR_VERSION;
}
