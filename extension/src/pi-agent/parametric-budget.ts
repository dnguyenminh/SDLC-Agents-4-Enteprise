/**
 * Parametric Budget SSOT — derives every token/char ceiling from runtime
 * window geometry (`nCtx`, `rOut`), live tokenizer density (`cEff`), and
 * observed turn growth (`p95DeltaT`), parameterized by a single typed
 * `BudgetPolicy` object (zero hardcoded magic numbers inside formulas).
 */

/** Typed policy coefficients governing all derived context budgets. */
export interface BudgetPolicy {
  initialCharsPerToken: number;
  cEffEmaAlpha: number;
  safetyMarginRatio: number;
  emitReserveRatio: number;
  minCompactRatio: number;
  maxCompactRatio: number;
  defaultReserveOutput: number;
  fallbackStaticShare: number;
  statusPayloadRatio: number;
  statusFallbackNCtx: number;
  statusMinChars: number;
  statusMaxOverviewJobs: number;
  statusJsonMinChars: number;
  statusTruncateOverheadChars: number;
  digestBudgetRatio: number;
  summaryBudgetRatio: number;
  kbPreBudgetRatio: number;
  defaultExplorationKStar: number;
  deltaTWindowSize: number;
  deltaTPercentile: number;
  fallbackDeltaTShare: number;
  minCharsPerToken: number;
  maxCharsPerToken: number;
  domainMinScore: number; domainMarginRatio: number; domainEmbedTimeoutMs: number;
  domainNgramMin: number; domainNgramMax: number;
}

/**
 * Default policy coefficients — the SINGLE place defaults are defined.
 * Callers may inject partial overrides via `resolveBudgetPolicy()`.
 */
export const DEFAULT_BUDGET_POLICY: Readonly<BudgetPolicy> = Object.freeze({
  initialCharsPerToken: 3.36,
  cEffEmaAlpha: 0.25,
  safetyMarginRatio: 0.08,
  emitReserveRatio: 0.40,
  minCompactRatio: 0.55,
  maxCompactRatio: 0.85,
  defaultReserveOutput: 2000,
  fallbackStaticShare: 0.50,
  statusPayloadRatio: 0.15,
  statusFallbackNCtx: 32_768,
  statusMinChars: 256,
  statusMaxOverviewJobs: 5,
  statusJsonMinChars: 120,
  statusTruncateOverheadChars: 48,
  digestBudgetRatio: 0.12,
  summaryBudgetRatio: 0.20,
  kbPreBudgetRatio: 0.06,
  defaultExplorationKStar: 9,
  deltaTWindowSize: 32,
  deltaTPercentile: 0.95,
  fallbackDeltaTShare: 0.10,
  minCharsPerToken: 1.5,
  maxCharsPerToken: 8.0,
  domainMinScore: 0.08, domainMarginRatio: 0.15, domainEmbedTimeoutMs: 1500,
  domainNgramMin: 2, domainNgramMax: 5,
});

/** Merge caller overrides with `DEFAULT_BUDGET_POLICY`. */
export function resolveBudgetPolicy(overrides?: Partial<BudgetPolicy>): BudgetPolicy {
  return overrides ? { ...DEFAULT_BUDGET_POLICY, ...overrides } : { ...DEFAULT_BUDGET_POLICY };
}

/** Pure clamp bounded to `[lo, hi]` (inclusive). */
export function clampRange(lo: number, val: number, hi: number): number {
  return Math.min(hi, Math.max(lo, val));
}

/** Linear-interpolated quantile in [0, 1] on a numeric array. */
export function linearQuantile(values: readonly number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = clampRange(0, q, 1) * (sorted.length - 1);
  const base = Math.floor(pos);
  const next = sorted[base + 1];
  return next !== undefined ? sorted[base] + (pos - base) * (next - sorted[base]) : sorted[base];
}

/** Tracks live `chars / token` density via EMA from observed provider usage. */
export class CharsPerTokenTracker {
  private current: number;
  private samples = 0;

  constructor(private readonly policy: BudgetPolicy = DEFAULT_BUDGET_POLICY) {
    this.current = policy.initialCharsPerToken;
  }

  /** Record one `(chars, tokens)` observation and update the EMA estimate. */
  observe(chars: number, tokens: number): number {
    if (!(chars > 0) || !(tokens > 0)) return this.current;
    const raw = chars / tokens;
    if (!Number.isFinite(raw) || raw < this.policy.minCharsPerToken || raw > this.policy.maxCharsPerToken) return this.current;
    const alpha = clampRange(0, this.policy.cEffEmaAlpha, 1);
    this.current = this.samples === 0 ? raw : alpha * raw + (1 - alpha) * this.current;
    this.samples += 1;
    return this.current;
  }

  getValue(): number { return this.current; }
  getSampleCount(): number { return this.samples; }
  reset(seed?: number): void {
    this.current = seed && seed > 0 ? seed : this.policy.initialCharsPerToken;
    this.samples = 0;
  }
}

/** Rolling tracker of turn-to-turn token growth (`Delta T`). */
export class DeltaTTokenTracker {
  private readonly samples: number[] = [];
  constructor(private readonly policy: BudgetPolicy = DEFAULT_BUDGET_POLICY) {}

  observe(deltaTokens: number): void {
    if (!Number.isFinite(deltaTokens) || deltaTokens < 0) return;
    this.samples.push(deltaTokens);
    const maxLen = Math.max(1, Math.floor(this.policy.deltaTWindowSize));
    if (this.samples.length > maxLen) this.samples.shift();
  }

  /** Quantile growth estimate (defaults to `policy.deltaTPercentile`). */
  percentile(q: number = this.policy.deltaTPercentile): number { return linearQuantile(this.samples, q); }
  hasSamples(): boolean { return this.samples.length > 0; }
  reset(): void { this.samples.length = 0; }
}

/** Input parameters for {@link deriveBudgetSnapshot}. */
export interface DeriveBudgetInput {
  nCtx: number;
  maxTokens?: number;
  reserveOutputFallback?: number;
  staticTokens?: number;
  summaryTokens?: number;
  cEff?: number;
  p95DeltaT?: number;
  thinkingCapByCtxTokens?: number;
  policy?: Partial<BudgetPolicy>;
}

/** Derived runtime budget snapshot — single source of truth across guards. */
export interface BudgetSnapshot {
  nCtx: number;
  rOut: number;
  mSafety: number;
  usable: number;
  gNet: number;
  cEff: number;
  p95DeltaT: number;
  compactRatio: number;
  compactTriggerTokens: number;
  thinkingCapChars: number;
  statusPayloadMaxChars: number;
}

/** Compute a complete parametric budget snapshot from runtime geometry. */
export function deriveBudgetSnapshot(input: DeriveBudgetInput): BudgetSnapshot {
  const policy = resolveBudgetPolicy(input.policy);
  const nCtx = Number.isFinite(input.nCtx) && input.nCtx > 0 ? Math.floor(input.nCtx) : 0;
  const fallbackOut = input.reserveOutputFallback && input.reserveOutputFallback > 0
    ? Math.floor(input.reserveOutputFallback)
    : policy.defaultReserveOutput;
  const rOut = input.maxTokens && input.maxTokens > 0 ? Math.floor(input.maxTokens) : fallbackOut;
  const mSafety = Math.ceil(policy.safetyMarginRatio * nCtx);
  const usable = Math.max(0, nCtx - rOut - mSafety);
  const staticTok = input.staticTokens !== undefined && Number.isFinite(input.staticTokens)
    ? Math.max(0, Math.floor(input.staticTokens))
    : Math.floor(usable * policy.fallbackStaticShare);
  const summaryTok = input.summaryTokens !== undefined && Number.isFinite(input.summaryTokens)
    ? Math.max(0, Math.floor(input.summaryTokens))
    : 0;
  const gNet = Math.max(0, usable - staticTok - summaryTok);
  const cEff = input.cEff && input.cEff > 0 ? input.cEff : policy.initialCharsPerToken;
  const p95DeltaT = input.p95DeltaT !== undefined && Number.isFinite(input.p95DeltaT) && input.p95DeltaT >= 0
    ? Math.ceil(input.p95DeltaT)
    : Math.ceil(usable * policy.fallbackDeltaTShare);
  const rawCompactRatio = nCtx > 0 ? (usable - p95DeltaT) / nCtx : policy.minCompactRatio;
  const compactRatio = clampRange(policy.minCompactRatio, rawCompactRatio, policy.maxCompactRatio);
  const compactTriggerTokens = Math.floor(nCtx * compactRatio);
  const emitShare = Math.max(0, 1 - policy.emitReserveRatio);
  const rawThinkingTok = Math.floor(emitShare * rOut);
  const boundedThinkingTok = input.thinkingCapByCtxTokens && input.thinkingCapByCtxTokens > 0
    ? Math.min(rawThinkingTok, Math.floor(input.thinkingCapByCtxTokens))
    : rawThinkingTok;
  const thinkingCapChars = Math.max(0, Math.floor(cEff * boundedThinkingTok));
  const statusPayloadMaxChars = nCtx <= 0 ? 0 : Math.max(0, Math.floor(cEff * policy.statusPayloadRatio * Math.max(gNet, rOut)));
  return {
    nCtx, rOut, mSafety, usable, gNet, cEff, p95DeltaT,
    compactRatio, compactTriggerTokens, thinkingCapChars, statusPayloadMaxChars,
  };
}
