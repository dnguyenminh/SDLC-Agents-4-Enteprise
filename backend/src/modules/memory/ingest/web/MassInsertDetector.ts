/**
 * SA4E-478 AC1.8.7 — MassInsertDetector: anomalous mass-insert from ONE source host. Reuses the SA4E-463
 * RateLimiter token bucket (capacity = the configured max per 10-minute window, refilled evenly), so a
 * burst of pages from one host is blocked and audited instead of silently flooding the KB.
 */
import { RateLimiter } from '../../security/RateLimiter.js';

/** The detection window: `max` pages per host per 10 minutes. */
const WINDOW_SECONDS = 600;

export class MassInsertDetector {
  private limiter: RateLimiter;
  private max: number;

  constructor(max: number, private readonly now: () => number = Date.now) {
    this.max = max;
    this.limiter = this.build(max);
  }

  /** @returns true when this insert from `host` is within the normal rate; false = mass-insert anomaly. */
  allow(host: string, max: number): boolean {
    if (max !== this.max) { this.max = max; this.limiter = this.build(max); } // admin changed the setting: hot apply
    return this.limiter.consume(host.toLowerCase()).allowed;
  }

  private build(max: number): RateLimiter {
    return new RateLimiter({ capacity: max, refillPerSecond: max / WINDOW_SECONDS }, this.now);
  }
}

let shared: MassInsertDetector | undefined;

/** The process-wide detector (one bucket per host across all callers). */
export function getMassInsertDetector(max: number): MassInsertDetector {
  shared = shared ?? new MassInsertDetector(max);
  return shared;
}

/** Test helper: forget the shared detector. */
export function resetMassInsertDetector(): void { shared = undefined; }
