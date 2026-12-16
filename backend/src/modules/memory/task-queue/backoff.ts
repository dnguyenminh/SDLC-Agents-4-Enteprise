/**
 * Backoff — the SINGLE source of truth of the retry schedule — SA4E-468.
 *
 * TDD §7.2 (AC-B.5) + TDD §12.4 ("the backoff curve 5 s → 15 min, exponential
 * + ±20 % jitter").
 *
 * The schedule lives on the row (`pending_tasks.next_attempt_at`), so it
 * survives a restart. The claim query filters on it — the worker NEVER sleeps.
 *
 * OWNED BY SA4E-468. SA4E-467 imports this module (the backoff exists once).
 *
 * The curve:
 *   raw   = min(base * 2^max(0, retryCount), max)
 *   delay = clamp(raw ± jitterRatio * raw, min, max)
 *
 * Documented deviation from the TDD §7.2.2 reference snippet: the reference
 * can exceed the 15-minute ceiling by 20 % (the jitter is applied AFTER the
 * clamp). The SM charter requires the ceiling to hold, so the final value is
 * clamped to `max` as well. The result still lies inside the ±jitterRatio band
 * around `raw` — at the ceiling the band is [0.8 * max, max].
 */

/** The first retry delay — 2.5x the poll interval (TDD §7.2.2). */
export const BACKOFF_BASE_MS = 5_000;

/** The hard ceiling — 15 minutes. Beyond it a provider outage is an operator problem. */
export const BACKOFF_MAX_MS = 900_000;

/** The jitter amplitude — ±20 % of the delay (TDD §7.2.2). */
export const BACKOFF_JITTER_RATIO = 0.2;

/** The floor of a computed delay — never smaller than this. */
export const BACKOFF_MIN_MS = 1_000;

/** The `rate_limit` floor (429) — a longer floor than the default curve (TDD §4.2 C-11). */
export const RATE_LIMIT_BACKOFF_FLOOR_MS = 30_000;

/** The knobs of the curve — every one of them is overridable for a test. */
export interface BackoffOptions {
  /** The first delay (default `BACKOFF_BASE_MS`). */
  readonly baseMs?: number;
  /** The ceiling (default `BACKOFF_MAX_MS`). */
  readonly maxMs?: number;
  /** The jitter amplitude (default `BACKOFF_JITTER_RATIO`). */
  readonly jitterRatio?: number;
  /** The jitter source — injectable so a test is deterministic. */
  readonly random?: () => number;
}

/** The full decision — the delay AND the absolute timestamp it produces. */
export interface BackoffDecision {
  /** The delay in milliseconds (already jittered + clamped). */
  readonly delayMs: number;
  /** The delay BEFORE the jitter (already clamped to the ceiling). */
  readonly rawMs: number;
  /** The jitter that was applied (signed). */
  readonly jitterMs: number;
  /** The absolute timestamp — the value stored in `next_attempt_at`. */
  readonly nextAttemptAt: string;
}

/** The pure curve — the delay in milliseconds. */
export function computeBackoffMs(retryCount: number, options: BackoffOptions = {}): number {
  const base = positive(options.baseMs, BACKOFF_BASE_MS);
  const max = Math.max(positive(options.maxMs, BACKOFF_MAX_MS), BACKOFF_MIN_MS);
  const jitterRatio = clampRatio(options.jitterRatio, BACKOFF_JITTER_RATIO);
  const random = options.random ?? Math.random;
  const exponent = Math.max(0, Math.trunc(Number.isFinite(retryCount) ? retryCount : 0));
  const raw = Math.min(base * Math.pow(2, exponent), max);
  const jitter = (random() * 2 - 1) * jitterRatio * raw;
  return clamp(Math.round(raw + jitter), BACKOFF_MIN_MS, max);
}

/** The pure curve — the delay AND the absolute timestamp. */
export function computeBackoff(
  retryCount: number, options: BackoffOptions = {}, now: Date = new Date(),
): BackoffDecision {
  const base = positive(options.baseMs, BACKOFF_BASE_MS);
  const max = Math.max(positive(options.maxMs, BACKOFF_MAX_MS), BACKOFF_MIN_MS);
  const jitterRatio = clampRatio(options.jitterRatio, BACKOFF_JITTER_RATIO);
  const random = options.random ?? Math.random;
  const exponent = Math.max(0, Math.trunc(Number.isFinite(retryCount) ? retryCount : 0));
  const raw = Math.min(base * Math.pow(2, exponent), max);
  const jitter = (random() * 2 - 1) * jitterRatio * raw;
  const delayMs = clamp(Math.round(raw + jitter), BACKOFF_MIN_MS, max);
  return {
    delayMs,
    rawMs: raw,
    jitterMs: delayMs - raw,
    nextAttemptAt: new Date(now.getTime() + delayMs).toISOString(),
  };
}

/** The absolute timestamp of the next attempt — the value of `next_attempt_at`. */
export function computeNextAttemptAt(
  retryCount: number, options: BackoffOptions = {}, now: Date = new Date(),
): string {
  return computeBackoff(retryCount, options, now).nextAttemptAt;
}

/** A positive finite number, or the fallback. */
function positive(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

/** A jitter ratio inside [0, 1), or the fallback. */
function clampRatio(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return fallback;
  return Math.min(value, 1);
}

/** Clamp a number into [min, max]. */
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
