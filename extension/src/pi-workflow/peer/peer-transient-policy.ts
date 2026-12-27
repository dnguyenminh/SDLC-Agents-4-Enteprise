/**
 * SA4E-454 dot 8.7.14 — the TRANSIENT retry POLICY, as a LEAF module.
 *
 * Live lesson (session `30227548` + the user's direction): OpenCode retries
 * at the INDIVIDUAL LLM CALL — when the connection is ready again the turn
 * CONTINUES; it never re-runs the turn from the start. Our old
 * `runTurnWith429Retry` re-ran the WHOLE worker turn (losing every step's
 * progress — the "429 lác đác" + deep-compaction ×8 effect), so the retry
 * now lives at the prompt-turn call site (`session-gateway-executor.ts`).
 *
 * This module is IMPORT-FREE (no peer-graph imports) so both the executor
 * and the dispatch layer can use it without an import cycle. The constants
 * keep their historical names (dot 8.7.11: aligned with OpenCode's
 * model-retry policy — 10 retries, exponential 2s capped 10s/gap ≈ 84s).
 */

/** Max transient retries of ONE prompt-turn call before it surfaces tagged. */
export const PEER_MAX_429_RETRIES = 10;
/** Base backoff (ms) — doubled per attempt; Equal Jitter is applied AFTER the cap. */
export const PEER_429_BASE_DELAY_MS = 2000;
/**
 * SA4E-454: the per-gap cap is the PROJECT's 3-minute rate-limit ceiling —
 * `RATE_LIMIT_BACKOFF_MAX_MS` in delegation-budgeted-rounds.ts (Đợt 8.7.25).
 * The old 10s cap was an OpenCode copy that clipped the exponential curve (and
 * crushed the jitter at the ceiling → thundering herd). 180s keeps the whole
 * backoff honest: 1–2s → 2–4s → … → 64–128s → 90–180s.
 */
export const PEER_429_MAX_DELAY_MS = 180_000;
/** A server Retry-After is honored up to this bound (the same 3-minute ceiling). */
export const RETRY_AFTER_MAX_PEER = 180_000;

/**
 * The transient family worth WAITING on (dot 8.7.10): 429, timeouts, network,
 * gateway 5xx. SA4E-454 P0: NVIDIA NIM's `400 DEGRADED function cannot be
 * invoked` is a TEMPORARY tool-router state (the function registry is still
 * warming up) — a wait + retry recovers it, so it joins the transient family
 * instead of killing the worker at 0.2s.
 */
const TRANSIENT_PATTERN =
  /429|too many requests|rate.?limit|timeout|timed out|etimedout|econnaborted|econnreset|econnrefused|enotfound|epipe|socket hang up|fetch failed|network (error|exception)|\b408\b|\b502\b|\b503\b|\b504\b|bad gateway|service unavailable|gateway time-?out|degraded function|function.*cannot be invoked|terminated/i;

/** An intentional abort (user cancel / watchdog kill) is NEVER retried. */
function isAbortText(errMessage: string): boolean {
  return /aborterror/i.test(errMessage) || errMessage.trim().toLowerCase() === 'aborted';
}

/** True when the error is transient — a wait + retry can recover it. */
export function isTransientText(errMessage: string): boolean {
  return !isAbortText(errMessage) && TRANSIENT_PATTERN.test(errMessage);
}

/** Parse a Retry-After delay (seconds) from the error text, when present. */
export function parseRetryAfterSec(errMessage: string): number | undefined {
  const header = errMessage.match(/Retry-After:\s*(\d+)/i);
  if (header) return Math.floor(Number(header[1]));
  const json = errMessage.match(/"retry_after"\s*:\s*(\d+)/i);
  return json ? Math.floor(Number(json[1])) : undefined;
}

/**
 * The wait before retry N (0-based): a server Retry-After wins (capped); else an
 * exponential backoff (base × 2^attempt) CAPPED first, then Equal Jitter over
 * [half, cap] — so the jitter SURVIVES the ceiling (the old `min(exp+jitter, cap)`
 * crushed it to 0 at the cap and a fan-out retried in lockstep). Each worker
 * lands on a different phase of the gap → no thundering herd.
 */
export function peer429DelayMs(errMessage: string, attempt: number): number {
  const retryAfterSec = parseRetryAfterSec(errMessage);
  if (retryAfterSec !== undefined) return Math.min(retryAfterSec * 1000, RETRY_AFTER_MAX_PEER);
  const capped = Math.min(PEER_429_BASE_DELAY_MS * Math.pow(2, attempt), PEER_429_MAX_DELAY_MS);
  const half = Math.floor(capped / 2);
  return half + Math.floor(Math.random() * (capped - half + 1));
}

/** 429 → RATE_LIMITED (the caller pacing keys on it); the rest → TRANSIENT_ERROR. */
export function transientTagOf(msg: string): string {
  return /429|too many requests|rate.?limit/i.test(msg) ? 'RATE_LIMITED' : 'TRANSIENT_ERROR';
}

/** The exhausted-retry error: the tag + HOW MUCH was spent (dot 8.7.13). */
export function transientExhaustedError(
  tag: string, msg: string, attempt: number, maxRetries: number, waitedMs: number,
): Error {
  return new Error(`${tag}: ${msg} (retried ${attempt}/${maxRetries} times, waited ~${Math.round(waitedMs / 1000)}s)`);
}
