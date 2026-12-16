/**
 * The ANN circuit breaker — SA4E-467 (TDD §9.2).
 *
 * A minimal closed → open → half_open → closed breaker. Pure and
 * clock-injectable so the unit tests can drive it deterministically.
 */

/** Consecutive ANN failures that OPEN the breaker (TDD §9.2). */
export const BREAKER_FAILURE_THRESHOLD = 5;

/** How long the breaker stays OPEN (TDD §9.2). */
export const BREAKER_OPEN_MS = 60_000;

/** The breaker states (TDD §9.2). */
export type BreakerState = 'closed' | 'open' | 'half_open';

/** The circuit-breaker snapshot (exposed for the health endpoint). */
export interface BreakerSnapshot {
  readonly state: BreakerState;
  readonly consecutiveFailures: number;
  readonly openedAt: number | null;
}

export class AnnCircuitBreaker {
  private state: BreakerState = 'closed';
  private consecutiveFailures = 0;
  private openedAt: number | null = null;

  constructor(
    private readonly threshold: number = BREAKER_FAILURE_THRESHOLD,
    private readonly openMs: number = BREAKER_OPEN_MS,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** true when the ANN path may be attempted. */
  isAvailable(): boolean {
    if (this.state === 'closed') return true;
    if (this.state === 'open') {
      const opened = this.openedAt ?? 0;
      if (this.now() - opened >= this.openMs) {
        this.state = 'half_open';
        return true;
      }
      return false;
    }
    return true; // half_open — one probe is allowed
  }

  /** Record a successful ANN query → close the breaker. */
  recordSuccess(): void {
    this.state = 'closed';
    this.consecutiveFailures = 0;
    this.openedAt = null;
  }

  /** Record a failed ANN query → maybe open the breaker. */
  recordFailure(): void {
    this.consecutiveFailures += 1;
    if (this.state === 'half_open' || this.consecutiveFailures >= this.threshold) {
      this.state = 'open';
      this.openedAt = this.now();
    }
  }

  /** The current snapshot (health endpoint). */
  snapshot(): BreakerSnapshot {
    return {
      state: this.state,
      consecutiveFailures: this.consecutiveFailures,
      openedAt: this.openedAt,
    };
  }
}
