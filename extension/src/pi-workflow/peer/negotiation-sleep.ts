/**
 * Group C (design-c §8.4): the real `ctx.sleep` — a timer raced against the caller's AbortSignal and an
 * optional `until` promise supplied by the caller of sleep (receiver-gone). All listeners and the timer
 * are released in one place.
 */
import type { SleepOptions, SleepOutcome } from './models/resolution.js';

export function realSleep(ms: number, opts: SleepOptions = {}): Promise<SleepOutcome> {
  return new Promise<SleepOutcome>((resolve) => {
    const { signal, until } = opts;
    if (signal?.aborted) { resolve('aborted'); return; }
    const onAbort = (): void => finish('aborted');
    const timer = setTimeout(() => finish('elapsed'), ms);
    function finish(outcome: SleepOutcome): void {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(outcome);
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    void until?.then(() => finish('receiver-gone'));
  });
}
