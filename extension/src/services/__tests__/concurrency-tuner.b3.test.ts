/**
 * SA4E-445 / B3 — `measureLatency` measures ONE request, not the wall-clock
 * time of the whole parallel batch divided by the sample count.
 *
 * BEFORE the fix: `Promise.all` ran 3 probes in parallel and the result was
 * `wallClock / 3` — the latency was under-reported by the concurrency factor,
 * so the tuner always picked the maximum concurrency.
 */
import { describe, it, expect } from 'vitest';
import { measureLatency } from '../concurrency-tuner.js';

/** Sleep helper. */
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('SA4E-445 / B3 — measureLatency measures each probe', () => {
  it('reports the latency of a SINGLE request', async () => {
    const latency = await measureLatency(async () => { await sleep(60); }, 3);
    expect(latency).toBeGreaterThanOrEqual(50);
  });

  it('measures every probe on its own clock', async () => {
    let calls = 0;
    const latency = await measureLatency(async () => {
      calls++;
      await sleep(40);
    }, 3);
    expect(calls).toBe(3);
    expect(latency).toBeGreaterThanOrEqual(35);
  });
});
