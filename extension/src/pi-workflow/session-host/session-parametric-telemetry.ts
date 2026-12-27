/**
 * Per-session parametric telemetry holder — tracks live `cEff` (EMA chars/token)
 * and rolling `p95DeltaT` (turn-to-turn token growth) from real provider usage,
 * feeding `deriveBudgetSnapshot()` across thinking cap, compaction, and status formatters.
 */
import {
  CharsPerTokenTracker,
  DeltaTTokenTracker,
  DEFAULT_BUDGET_POLICY,
  deriveBudgetSnapshot,
  type BudgetPolicy,
  type BudgetSnapshot,
} from '../../pi-agent/parametric-budget.js';

export interface TelemetryObservation {
  promptChars?: number;
  inputTokens?: number;
  totalTokens?: number;
}

/** Per-session tracker for live tokenizer density and turn growth. */
export class SessionParametricTelemetry {
  private readonly cEffTracker: CharsPerTokenTracker;
  private readonly deltaTTracker: DeltaTTokenTracker;
  private lastTotalTokens = 0;

  constructor(private readonly policy: BudgetPolicy = DEFAULT_BUDGET_POLICY) {
    this.cEffTracker = new CharsPerTokenTracker(policy);
    this.deltaTTracker = new DeltaTTokenTracker(policy);
  }

  /** Record one turn's real usage sample to update `cEff` and `p95DeltaT`. */
  observe(sample: TelemetryObservation): void {
    const promptChars = sample.promptChars ?? 0;
    const inputTokens = sample.inputTokens ?? 0;
    if (promptChars > 0 && inputTokens > 0) {
      this.cEffTracker.observe(promptChars, inputTokens);
    }
    const total = sample.totalTokens ?? inputTokens;
    if (Number.isFinite(total) && total > 0) {
      if (this.lastTotalTokens > 0 && total >= this.lastTotalTokens) {
        this.deltaTTracker.observe(total - this.lastTotalTokens);
      }
      this.lastTotalTokens = Math.floor(total);
    }
  }

  getCEff(): number {
    return this.cEffTracker.getValue();
  }

  getP95DeltaT(): number | undefined {
    return this.deltaTTracker.hasSamples() ? this.deltaTTracker.percentile() : undefined;
  }

  getSampleCount(): number {
    return this.cEffTracker.getSampleCount();
  }

  /** Derive a live budget snapshot using observed `cEff` and `p95DeltaT`. */
  deriveSnapshot(opts: {
    nCtx: number;
    maxTokens?: number;
    staticTokens?: number;
    summaryTokens?: number;
    policy?: Partial<BudgetPolicy>;
  }): BudgetSnapshot {
    return deriveBudgetSnapshot({
      nCtx: opts.nCtx,
      maxTokens: opts.maxTokens,
      staticTokens: opts.staticTokens,
      summaryTokens: opts.summaryTokens,
      cEff: this.getCEff(),
      p95DeltaT: this.getP95DeltaT(),
      policy: opts.policy ?? this.policy,
    });
  }

  reset(): void {
    this.cEffTracker.reset();
    this.deltaTTracker.reset();
    this.lastTotalTokens = 0;
  }
}

const registry = new Map<string, SessionParametricTelemetry>();

/** Get or create telemetry tracker for a session key. */
export function getSessionTelemetry(sessionKey: string, policy?: BudgetPolicy): SessionParametricTelemetry {
  let entry = registry.get(sessionKey);
  if (!entry) {
    entry = new SessionParametricTelemetry(policy);
    registry.set(sessionKey, entry);
  }
  return entry;
}

/** Remove telemetry tracker when a session closes. */
export function clearSessionTelemetry(sessionKey: string): void {
  registry.delete(sessionKey);
}
