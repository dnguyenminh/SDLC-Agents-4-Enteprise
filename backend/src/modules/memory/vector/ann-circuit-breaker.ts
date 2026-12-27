/**
 * The ANN runtime state — SA4E-467 (TDD §9.2, §6.2).
 *
 * TWO process-level pieces of state live here:
 *   - the circuit breaker — a minimal closed → open → half_open → closed
 *     breaker (pure and clock-injectable so the unit tests can drive it
 *     deterministically);
 *   - the runtime counters — the degradation counters the health endpoint
 *     exposes (`degraded_total`, `skipped.*`).
 *
 * The counters are PROCESS counters by contract (TDD §6.2 / §10.2): the
 * registry is a process-wide singleton, so the read path and the HTTP
 * endpoint observe the SAME numbers without a service locator.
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
  // The `half_open` state allows EXACTLY ONE probe (the recovery probe) —
  // a second concurrent request would probe the broken ANN path again.
  private probeInFlight = false;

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
        this.probeInFlight = true;
        return true;
      }
      return false;
    }
    // `half_open` — only the single recovery probe is allowed.
    if (this.probeInFlight) return false;
    this.probeInFlight = true;
    return true;
  }

  /** Record a successful ANN query → close the breaker. */
  recordSuccess(): void {
    this.state = 'closed';
    this.consecutiveFailures = 0;
    this.openedAt = null;
    this.probeInFlight = false;
  }

  /** Record a failed ANN query → maybe open the breaker. */
  recordFailure(): void {
    this.consecutiveFailures += 1;
    this.probeInFlight = false;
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

/**
 * The skip-reason vocabulary of the runtime counters (TDD §6.2).
 *
 * The three reasons are SEPARATE because they have different causes and
 * different fixes: a dimension mismatch is a legacy row of another width, a
 * model mismatch is a vector from another space and an undecodable bytea is
 * DATA CORRUPTION.
 */
export type SkipReason = 'undecodable' | 'dimension_mismatch' | 'model_mismatch';

/** The process counters of the ANN read path (TDD §6.2 / §10.2). */
export interface VectorRuntimeCounters {
  readonly degradedTotal: number;
  readonly skipped: Readonly<Record<SkipReason, number>>;
}

/** The runtime snapshot the health endpoint serves (TDD §6.2). */
export interface VectorRuntimeSnapshot extends VectorRuntimeCounters {
  readonly breaker: BreakerSnapshot;
}

/**
 * The process-level counters of the ANN read path (TDD §6.2).
 *
 * The read path (the store + the search service) records into the registry
 * and the health endpoint reads the snapshot — the degradation is therefore
 * never silent.
 */
export class VectorRuntimeMetrics {
  private degradedTotal = 0;
  private readonly skipped: Record<SkipReason, number> = {
    undecodable: 0,
    dimension_mismatch: 0,
    model_mismatch: 0,
  };
  private breaker: AnnCircuitBreaker | null = null;

  /** Attach the breaker of the live read path (the health endpoint reads it). */
  attachBreaker(breaker: AnnCircuitBreaker): void {
    this.breaker = breaker;
  }

  /** Record the searches that used the exact-scan fallback. */
  recordDegraded(count = 1): void {
    this.degradedTotal += count;
  }

  /** Record the rows skipped for one reason. */
  recordSkipped(reason: SkipReason, count = 1): void {
    this.skipped[reason] += count;
  }

  /** Record the per-row skips of one query (the dimension / model counts). */
  recordRowSkips(dimension: number, model: number): void {
    if (dimension > 0) this.recordSkipped('dimension_mismatch', dimension);
    if (model > 0) this.recordSkipped('model_mismatch', model);
  }

  /** The current snapshot (the health endpoint). */
  snapshot(): VectorRuntimeSnapshot {
    return {
      degradedTotal: this.degradedTotal,
      skipped: { ...this.skipped },
      breaker: this.breaker?.snapshot()
        ?? { state: 'closed', consecutiveFailures: 0, openedAt: null },
    };
  }

  /** Reset every counter (the unit tests need a deterministic start). */
  reset(): void {
    this.degradedTotal = 0;
    this.skipped.undecodable = 0;
    this.skipped.dimension_mismatch = 0;
    this.skipped.model_mismatch = 0;
  }
}

/** The process-wide registry of the ANN read path (TDD §6.2). */
export const vectorRuntimeMetrics = new VectorRuntimeMetrics();
