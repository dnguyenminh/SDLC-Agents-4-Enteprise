/**
 * Shared models for the TokenEconomizer port (SA4E-445).
 *
 * Ports the four TokenEconomizer mechanisms into the Pi session host:
 *   B0 cost ledger, B1 loop judge, B2 evidence tool pruning, B3 micro-skills.
 * Every model here is plain data — no behaviour — so the mechanism modules
 * stay independently testable.
 */

/** Per-call token usage as the provider reports it (pi-ai `Usage` shape). */
export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** Subset of `cacheWrite` written with 1h retention (Anthropic only). */
  cacheWrite1h?: number;
  totalTokens: number;
  /** USD actually billed for this call, when the provider reports it. */
  usd?: number;
}

/** Price ratios per billed model id, in fresh-input-token equivalents (input := 1). */
export interface PricingWeights {
  input: number;
  cacheRead: number;
  cacheWrite: number;
  cacheWrite1h: number;
  output: number;
}

/** Where a weight table came from — recorded so a mispriced row is auditable. */
export type PricingSource = 'live-model-cost' | 'model-table' | 'family-default' | 'neutral-fallback';

/** A weight table plus where it came from. */
export interface ResolvedPricing {
  weights: PricingWeights;
  source: PricingSource;
  /** Model id the weights were resolved for. */
  model: string;
}

/** What a ledger row accounts for. */
export type LedgerKind = 'exec' | 'overhead';

/** One ledger row: one model call's usage and its cache-aware effective cost. */
export interface LedgerRecord {
  ts: number;
  sessionId: string;
  role: string;
  model: string;
  kind: LedgerKind;
  /** Which mechanism produced an `overhead` row (judge, redirect writer, …). */
  mechanism: string;
  usage: TokenUsage;
  effectiveTokens: number;
  usd: number;
}

/** Aggregated ledger totals. */
export interface LedgerTotals {
  calls: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
  effectiveTokens: number;
  overheadEffectiveTokens: number;
  usd: number;
}

/** The paid judge verdict (TokenEconomizer `judge.py`). */
export interface JudgeVerdict {
  /** `null` = ambiguous / unusable — the caller must spare the turn. */
  stuck: boolean | null;
  confidence: number;
  reason: string;
  /** Effective tokens this paid call cost (charged to the ledger). */
  tokens: number;
}

/** A cheap-model call used by the judge and the redirect writer. */
export interface JudgeCallResult {
  raw: string;
  tokens: number;
}

/** The port a judge uses to reach a model — kept narrow so it is trivial to fake. */
export type JudgeRunner = (prompt: string) => Promise<JudgeCallResult>;

/** The spiral signals folded from one trajectory (TokenEconomizer `SpiralState`). */
export interface SpiralSnapshot {
  turns: number;
  editChurn: number;
  distinctEditFiles: number;
  errorOutputs: number;
  testRuns: number;
  stagnation: number;
  repeatedFailSigs: number;
}

/** How a turn ended from the guard's point of view. */
export type GuardDecision =
  | { action: 'none'; reason: string }
  | { action: 'redirect'; reason: string; text: string; tokens: number }
  | { action: 'abort'; reason: string };

/** One learned environment fact (TokenEconomizer `EnvFact`). */
export interface EnvFactRecord {
  id: string;
  family: string;
  params: Record<string, unknown>;
  lifecycle: FactLifecycleState;
}

/** The lifecycle state of one fact (TokenEconomizer `Lifecycle`). */
export interface FactLifecycleState {
  key: string;
  high: boolean;
  drift: boolean;
  state: 'CANDIDATE' | 'ACTIVE' | 'RETIRED';
  confirms: Array<{ task: number; files: string[] }>;
  contradicts: number[];
  fireNum: number;
  fireDen: number;
  promotedAt: number | null;
  retiredAt: number | null;
}

/** Verdict of one session about one fact. */
export type FactVerdict = 'confirm' | 'contradict' | null;
