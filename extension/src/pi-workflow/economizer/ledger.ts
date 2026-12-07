/**
 * Cost ledger (SA4E-445 B0).
 *
 * Port of TokenEconomizer `tokeneconomizer/ledger.py`: ONE definition of cost
 * for every mechanism. The cost of a task is the agent's EXECUTION cost plus
 * every mechanism's LLM OVERHEAD, both on the cache-aware effective basis of
 * `pricing.effectiveTokens`:
 *
 *     task_cost(t) = effective_exec(t) + overhead(t)
 *
 * Every overhead field is real LLM spend made on the agent's behalf, so a
 * mechanism that adds a paid judge pays for itself in the same account as the
 * work it is meant to save. Recorded and reported cost therefore cannot drift.
 */
import { appendLedgerRecord, readLedgerRecords, writeLedgerSummary } from './ledger-store.js';
import { effectiveTokens, resolvePricing, type LiveCostRates } from './pricing.js';
import type { LedgerKind, LedgerRecord, LedgerTotals, TokenUsage } from './models.js';

/** Zeroed usage — the base of every accumulation. */
export function emptyUsage(): TokenUsage {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, usd: 0 };
}

/** Adds one usage into another (component-wise). */
export function addUsage(base: TokenUsage, extra: TokenUsage): TokenUsage {
  return {
    input: base.input + (extra.input || 0),
    output: base.output + (extra.output || 0),
    cacheRead: base.cacheRead + (extra.cacheRead || 0),
    cacheWrite: base.cacheWrite + (extra.cacheWrite || 0),
    cacheWrite1h: (base.cacheWrite1h || 0) + (extra.cacheWrite1h || 0),
    totalTokens: base.totalTokens + (extra.totalTokens || 0),
    usd: (base.usd || 0) + (extra.usd || 0),
  };
}

/** Options for one ledger record. */
export interface LedgerRecordInput {
  sessionId: string;
  role: string;
  model: string;
  kind: LedgerKind;
  mechanism: string;
  usage: TokenUsage;
  liveCost?: LiveCostRates;
  /**
   * Overrides the computed effective cost.
   *
   * A mechanism that already knows its OWN effective-token cost (the judge
   * runner prices its call before charging it) passes it here, so the row
   * records the cost as computed — instead of pricing the same tokens twice.
   */
  effectiveOverride?: number;
}

/**
 * The cost ledger for one workspace.
 *
 * It accumulates in memory (so a summary can be written cheaply) and appends
 * every row to the JSONL ledger on disk, so the numbers survive a restart.
 */
export class CostLedger {
  private readonly totals: LedgerTotals = {
    calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0,
    totalTokens: 0, effectiveTokens: 0, overheadEffectiveTokens: 0, usd: 0,
  };

  constructor(private readonly workspaceRoot: string) {}

  /** Records one model call and returns the row that was persisted. */
  record(input: LedgerRecordInput): LedgerRecord {
    const pricing = resolvePricing(input.model, input.liveCost);
    const effective = input.effectiveOverride ?? effectiveTokens(input.usage, pricing.weights);
    const row: LedgerRecord = {
      ts: Date.now(),
      sessionId: input.sessionId,
      role: input.role,
      model: pricing.model || input.model,
      kind: input.kind,
      mechanism: input.mechanism,
      usage: input.usage,
      effectiveTokens: effective,
      usd: input.usage.usd || 0,
    };
    this.accumulate(row);
    appendLedgerRecord(this.workspaceRoot, row);
    return row;
  }

  /** Folds one row into the running totals. */
  private accumulate(row: LedgerRecord): void {
    this.totals.calls += 1;
    this.totals.input += row.usage.input || 0;
    this.totals.output += row.usage.output || 0;
    this.totals.cacheRead += row.usage.cacheRead || 0;
    this.totals.cacheWrite += row.usage.cacheWrite || 0;
    this.totals.totalTokens += row.usage.totalTokens || 0;
    this.totals.effectiveTokens += row.effectiveTokens;
    this.totals.usd += row.usd || 0;
    if (row.kind === 'overhead') this.totals.overheadEffectiveTokens += row.effectiveTokens;
  }

  /** The running totals of this session. */
  snapshot(): LedgerTotals {
    return { ...this.totals };
  }

  /**
   * Writes the summary file — the AGGREGATE of the workspace ledger.
   *
   * SA4E-445 PHẦN 16 (`II1`): the summary used to be `this.snapshot()` — the
   * totals of THIS instance only. Two extensions write the SAME summary file
   * for the same workspace (`cost-ledger-extension.ts` and
   * `loop-judge-extension.ts`), so the last flush WON and the file ended up
   * with the totals of the instance that had recorded nothing (all zeros)
   * while the JSONL held thousands of real rows.
   *
   * The JSONL is the single source of truth (append-only, survives a
   * restart): `totalsFromLedger()` folds EVERY row of the workspace, so the
   * summary always mirrors the ledger — never one writer's slice of it.
   */
  flush(): void {
    writeLedgerSummary(this.workspaceRoot, totalsFromLedger(this.workspaceRoot));
  }
}

/**
 * Rebuilds the totals from the persisted ledger — the numbers a later session
 * reports are the same ones the earlier sessions wrote.
 */
export function totalsFromLedger(workspaceRoot: string): LedgerTotals {
  const totals: LedgerTotals = {
    calls: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0,
    totalTokens: 0, effectiveTokens: 0, overheadEffectiveTokens: 0, usd: 0,
  };
  for (const row of readLedgerRecords(workspaceRoot)) {
    totals.calls += 1;
    totals.input += row.usage?.input || 0;
    totals.output += row.usage?.output || 0;
    totals.cacheRead += row.usage?.cacheRead || 0;
    totals.cacheWrite += row.usage?.cacheWrite || 0;
    totals.totalTokens += row.usage?.totalTokens || 0;
    totals.effectiveTokens += row.effectiveTokens || 0;
    totals.usd += row.usd || 0;
    if (row.kind === 'overhead') totals.overheadEffectiveTokens += row.effectiveTokens || 0;
  }
  return totals;
}
