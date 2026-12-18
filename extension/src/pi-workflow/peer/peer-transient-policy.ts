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
/** Base backoff (ms) — doubled per attempt, plus 0–base jitter (fan-out stagger). */
export const PEER_429_BASE_DELAY_MS = 2000;
/** Cap per gap so the whole allowance stays ≈ the 84s OpenCode budget. */
export const PEER_429_MAX_DELAY_MS = 10000;
/** A server Retry-After is honored up to this bound (a worker turn is bounded). */
export const RETRY_AFTER_MAX_PEER = 60000;

/** The transient family worth WAITING on (dot 8.7.10): 429, timeouts, network, gateway 5xx. */
const TRANSIENT_PATTERN =
  /429|too many requests|rate.?limit|timeout|timed out|etimedout|econnaborted|econnreset|econnrefused|enotfound|epipe|socket hang up|fetch failed|network (error|exception)|\b408\b|\b502\b|\b503\b|\b504\b|bad gateway|service unavailable|gateway time-?out|terminated/i;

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
 * The wait before retry N (0-based): Retry-After wins (capped), else an
 * exponential backoff (base × 2^attempt) plus 0–base jitter, capped. The
 * jitter stops a fan-out of workers from re-colliding on the same window.
 */
export function peer429DelayMs(errMessage: string, attempt: number): number {
  const retryAfterSec = parseRetryAfterSec(errMessage);
  if (retryAfterSec !== undefined) return Math.min(retryAfterSec * 1000, RETRY_AFTER_MAX_PEER);
  const exp = PEER_429_BASE_DELAY_MS * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * PEER_429_BASE_DELAY_MS);
  return Math.min(exp + jitter, PEER_429_MAX_DELAY_MS);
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
