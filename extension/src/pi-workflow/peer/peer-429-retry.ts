/**
 * SA4E-454 dot 8.7.7 — the WORKER-SIDE 429 wait/retry.
 *
 * Live evidence (session `01a2843d`, `nvidia/nemotron-3-ultra-550b`): 8 workers
 * spawned at once → the cloud provider answered `429 Too Many Requests` → every
 * worker DIED instantly with `PEER_003 … UNKNOWN`. The caller-side pacing
 * (`spawn-concurrency.ts`) only spaces the NEXT spawns; a worker that is
 * already hit still died on its first model call.
 *
 * This module makes the worker WAIT and retry its OWN turn with a jittered
 * exponential backoff (so a fan-out does not re-collide on the same rate-limit
 * window), honouring `Retry-After` and a stop/cancel. After
 * `PEER_MAX_429_RETRIES` the failure is tagged `RATE_LIMITED` so the
 * coordinator sees the real cause (not UNKNOWN) — and the caller-side pacing
 * still fires, because the tagged message still contains "429".
 *
 * Detection reuses `is429Text` (the peer module's own rate-limit predicate);
 * the small `Retry-After` parser mirrors `adapter-session-429.ts` but is kept
 * LOCAL on purpose — the peer dispatch layer must not depend on the adapter
 * layer (`adapter-session-turn-host.ts` imports back into `peer/runtime.ts`).
 */
import { debugLog } from '../../debug-logger.js';
import { is429Text } from './spawn-concurrency.js';
import { isPeerStopped } from './peer-stop.js';
import { isPeerCancelled } from './peer-cancel.js';
import { runTurnWithWatchdog } from './dispatch-turn-execute.js';
import type { TurnContext, TurnResult } from './dispatch-turn-types.js';
import type { PeerRegistryEntry } from './types.js';

/**
 * SA4E-454 dot 8.7.11 — the counts ALIGN OpenCode's own model-retry policy
 * (`packages/core/src/model-retry.ts`, branch dev): **10 retries** with an
 * exponential backoff from 2s capped at 10s per gap — about 84s of waiting
 * when every attempt fails. The old 3 felt too few on a stormy cloud model.
 */
export const PEER_MAX_429_RETRIES = 10;
/** Base backoff (ms) — doubled per attempt, plus 0–base jitter (fan-out stagger). */
export const PEER_429_BASE_DELAY_MS = 2000;
/** Cap per gap so the whole allowance stays ≈ the 84s OpenCode budget. */
export const PEER_429_MAX_DELAY_MS = 10000;
/** A server Retry-After is honored up to this bound (a worker turn is bounded). */
export const RETRY_AFTER_MAX_PEER = 60000;
/** The wait is polled in chunks so a stop/cancel is honoured quickly. */
const PEER_429_WAIT_CHUNK_MS = 250;

/** Parse a Retry-After delay (seconds) from the error text, when present. */
export function parseRetryAfterSec(errMessage: string): number | undefined {
  const header = errMessage.match(/Retry-After:\s*(\d+)/i);
  if (header) return Math.floor(Number(header[1]));
  const json = errMessage.match(/"retry_after"\s*:\s*(\d+)/i);
  return json ? Math.floor(Number(json[1])) : undefined;
}

/**
 * The wait before retry N (0-based): Retry-After wins, else an exponential
 * backoff (base × 2^attempt) plus 0–base jitter, capped. The jitter is what
 * stops a fan-out of 429'd workers from re-colliding on the same window.
 */
export function peer429DelayMs(errMessage: string, attempt: number): number {
  const retryAfterSec = parseRetryAfterSec(errMessage);
  if (retryAfterSec !== undefined) return Math.min(retryAfterSec * 1000, RETRY_AFTER_MAX_PEER);
  const exp = PEER_429_BASE_DELAY_MS * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * PEER_429_BASE_DELAY_MS);
  return Math.min(exp + jitter, PEER_429_MAX_DELAY_MS);
}

/**
 * SA4E-454 dot 8.7.10 — the TRANSIENT family worth WAITING on (not just 429):
 * timeouts (timeout / timed out / ETIMEDOUT / ECONNABORTED / HTTP 408 / 504),
 * connection hiccups (ECONNRESET / ECONNREFUSED / ENOTFOUND / EPIPE / socket
 * hang up / "fetch failed" / "terminated") and gateway 5xx (502 / 503).
 * NOT transient — fail immediately: an intentional abort (user cancel /
 * watchdog kill: "AbortError" / "Aborted"), auth (401/403), bad request
 * (400/422), context overflow (has its own recreate policy).
 */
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

/** The stop/cancel error thrown when the worker is ended during the wait. */
function waitAbortedError(peer: PeerRegistryEntry): Error {
  return isPeerCancelled(peer.tabId)
    ? new Error('WORKER_CANCELLED: worker cancelled by user during the rate-limit wait')
    : new Error(`WORKER_TIMEOUT: worker ${peer.tabId} stopped during the rate-limit wait`);
}

/** Wait `delayMs` in chunks, honouring a stop/cancel; `sleep` is injectable. */
async function waitBeforeRetry(
  delayMs: number, peer: PeerRegistryEntry, sleep: (ms: number) => Promise<void>,
): Promise<void> {
  let waited = 0;
  while (waited < delayMs) {
    if (isPeerStopped(peer.tabId) || isPeerCancelled(peer.tabId)) throw waitAbortedError(peer);
    const chunk = Math.min(PEER_429_WAIT_CHUNK_MS, delayMs - waited);
    await sleep(chunk);
    waited += chunk;
  }
}

/** The visible "waiting" notice on the worker transcript + the debug log. */
function notifyWaiting(ctx: TurnContext, attempt: number, delayMs: number): void {
  const secs = Math.round(delayMs / 1000);
  ctx.thinking.push(`[transient provider error — waiting ${secs}s before retry ${attempt + 1}/${PEER_MAX_429_RETRIES}]`);
  ctx.thinking.flush();
  debugLog(`[PeerWorker] transient error — waiting ${delayMs}ms before retry ${attempt + 1}/${PEER_MAX_429_RETRIES}`);
}

/** Injectable seams so the retry loop is testable without real timers. */
export interface Peer429RetrySeams {
  maxRetries?: number;
  delayMs?: (errMessage: string, attempt: number) => number;
  sleep?: (ms: number) => Promise<void>;
}

/** The real sleep (production); a test injects a fast one. */
function realSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Run ONE worker turn, WAITING and retrying on a provider 429 instead of dying.
 * A non-429 error is re-thrown unchanged; after `maxRetries` 429s the error is
 * tagged RATE_LIMITED. The retry re-runs the whole turn (a 429 almost always
 * lands on the FIRST model call, so little work is lost).
 */
/** The exhausted-retry error: the tag + HOW MUCH was spent (dot 8.7.13). */
function exhaustedError(tag: string, msg: string, attempt: number, maxRetries: number, waitedMs: number): Error {
  return new Error(`${tag}: ${msg} (retried ${attempt}/${maxRetries} times, waited ~${Math.round(waitedMs / 1000)}s)`);
}

/** 429 → RATE_LIMITED (the caller pacing keys on it); the rest → TRANSIENT_ERROR. */
function tagOf(msg: string): string {
  return is429Text(msg) ? 'RATE_LIMITED' : 'TRANSIENT_ERROR';
}

/**
 * One catch: classify, give up (with the retry statistics), or schedule the
 * wait. `waited` accumulates the backoff for the exhausted error message.
 */
async function retryOrFail(
  ctx: TurnContext, err: unknown, attempt: number, maxRetries: number,
  waited: { ms: number }, delayOf: (m: string, a: number) => number, sleep: (ms: number) => Promise<void>,
): Promise<void> {
  const msg = err instanceof Error ? err.message : String(err);
  if (!isTransientText(msg)) throw err;
  if (attempt >= maxRetries) throw exhaustedError(tagOf(msg), msg, attempt, maxRetries, waited.ms);
  const delayMs = delayOf(msg, attempt);
  notifyWaiting(ctx, attempt, delayMs);
  await waitBeforeRetry(delayMs, ctx.peer, sleep);
  waited.ms += delayMs;
}

export async function runTurnWith429Retry(ctx: TurnContext, seams: Peer429RetrySeams = {}): Promise<TurnResult> {
  const maxRetries = seams.maxRetries ?? PEER_MAX_429_RETRIES;
  const delayOf = seams.delayMs ?? peer429DelayMs;
  const sleep = seams.sleep ?? realSleep;
  const waited = { ms: 0 };
  for (let attempt = 0; ; attempt++) {
    try {
      return await runTurnWithWatchdog(ctx);
    } catch (err) {
      await retryOrFail(ctx, err, attempt, maxRetries, waited, delayOf, sleep);
    }
  }
}