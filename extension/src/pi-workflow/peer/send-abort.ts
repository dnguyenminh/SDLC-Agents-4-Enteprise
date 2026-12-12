/**
 * Group C (design-c §8.2a): race a blocking peer send (or helper spawn) against the caller's own
 * AbortSignal, so a cancelled turn returns instead of hanging on a receiver that has no timeout.
 * The dangling promise is observed (logged, never unhandled).
 */
import { logger } from '../../logger.js';
import type { NegotiationContext } from './models/resolution.js';
import type { SendResult } from './types.js';

/** Sentinel returned when the signal fired first. */
export const ABORTED = Symbol('peer-aborted');

/** Resolves with ABORTED when `signal` aborts; removes its listener when settled. */
export function abortPromise(signal: AbortSignal): { promise: Promise<typeof ABORTED>; dispose: () => void } {
  let dispose: () => void = () => undefined;
  const promise = new Promise<typeof ABORTED>((resolve) => {
    const onAbort = (): void => resolve(ABORTED);
    signal.addEventListener('abort', onAbort, { once: true });
    dispose = () => signal.removeEventListener('abort', onAbort);
  });
  return { promise, dispose: () => dispose() };
}

/** Resolves with the work result, or ABORTED when `signal` fires first. Never rejects for abort. */
export async function raceAbort<T>(signal: AbortSignal | undefined, work: () => Promise<T>, tag: string): Promise<T | typeof ABORTED> {
  if (!signal) return work();
  if (signal.aborted) return ABORTED;
  const pending = work();
  pending.catch((err: unknown) => {
    // Only a rejection AFTER the abort is "dangling"; earlier rejections propagate through the race.
    if (signal.aborted) logger.warn('peer work settled after abort', { tag, code: (err as { code?: string }).code });
  });
  const abort = abortPromise(signal);
  try {
    return await Promise.race([pending, abort.promise]);
  } finally {
    abort.dispose();
  }
}

/** `SendResult` specialisation used for every negotiator send (first attempt and retries). */
export function sendOrAbort(ctx: NegotiationContext, send: () => Promise<SendResult>): Promise<SendResult | typeof ABORTED> {
  return raceAbort(ctx.signal, send, 'send');
}
