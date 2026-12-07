/**
 * Group C (design-c §8.1): bounded PRE-DELIVERY waits and helper limits.
 * These are not task, worker or approval timeouts (those stay removed).
 */

/** Nominal retry delays; actual = delay * (0.8 + 0.4 * random()). */
export const NEGOTIATION_RETRY_DELAYS_MS: readonly number[] = [2000, 4000, 8000];
/** 1 initial attempt + 3 retries. */
export const NEGOTIATION_MAX_ATTEMPTS = 4;
/** A receiver busy for longer than this will not plausibly free up within the retry window. */
export const NEGOTIATION_BUSY_LONG_MS = 60_000;
/** No fan-out inside one ladder. */
export const NEGOTIATION_HELPERS_PER_LADDER = 1;
/** Stops a spawn storm when a model loops on rejections. */
export const NEGOTIATION_HELPERS_CONCURRENT_PER_CALLER = 2;
/** Inner reply cap (~1.5K tokens); the rest is recallable via worker_findings_recall. */
export const NEGOTIATION_HELPER_REPLY_CAP = 6000;
/** Max chars of the task echoed back in a `self` instruction. */
export const NEGOTIATION_SELF_TASK_ECHO = 120;
