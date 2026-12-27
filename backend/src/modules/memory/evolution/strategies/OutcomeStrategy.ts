/**
 * OutcomeStrategy — applies Bayesian outcome factor to scoring breakdown.
 * Queries entry_outcomes directly for sync scoring (SA4E-53: uses sync adapter fallback).
 * Note: ScoringStrategy.apply() is synchronous — uses adapter's sync get() for SQLite
 * or falls back to default 0.5 for PostgreSQL where sync access is unavailable.
 */

import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import type { KnowledgeEntry } from '../../models.js';
import type { ScoringStrategy, ScoreBreakdown, ScoringContext } from '../models.js';

/** Upper bound of the primed-factor cache (entries) before it is reset. */
const PRIMED_CAP = 5000;

export class OutcomeStrategy implements ScoringStrategy {
  readonly name = 'outcome';
  private readonly adapter: DatabaseAdapter;
  /** Factors preloaded by prime() - the only outcome read path on PostgreSQL (no sync access). */
  private readonly primed = new Map<number, number>();

  constructor(adapter: DatabaseAdapter) {
    this.adapter = adapter;
  }

  apply(
    entry: KnowledgeEntry,
    breakdown: ScoreBreakdown,
    _ctx: ScoringContext,
  ): void {
    const preloaded = this.primed.get(entry.id);
    if (preloaded !== undefined) {
      breakdown.outcome_factor = preloaded;
      return;
    }
    breakdown.outcome_factor = this.syncFactor(entry.id);
  }

  /**
   * SA4E-53: ScoringStrategy.apply() is sync — use the adapter sync fallback.
   * SQLite: sync all() works. PostgreSQL: falls back to the neutral 0.5 prior unless prime() ran.
   */
  private syncFactor(entryId: number): number {
    try {
      const rows = (this.adapter as any).all?.(
        `SELECT outcome, COUNT(*) as cnt FROM entry_outcomes WHERE entry_id = ? GROUP BY outcome`,
        [entryId],
      ) as Array<{ outcome: string; cnt: number }> | undefined;
      if (!rows || rows.length === 0) return 0.5;
      let successes = 0;
      let total = 0;
      for (const row of rows) {
        total += row.cnt;
        if (row.outcome === 'success') successes += row.cnt;
        else if (row.outcome === 'partial') successes += row.cnt * 0.5;
      }
      return total === 0 ? 0.5 : (successes + 1) / (total + 2);
    } catch {
      // PostgreSQL or any failure — use neutral Laplace prior
      return 0.5;
    }
  }
  /**
   * SA4E-474 AC-H.5/H.8: load the Laplace outcome factor of the given entries asynchronously so
   * ranking reflects `mem_outcome` on PostgreSQL too (the sync path falls back to 0.5 there).
   */
  async prime(entryIds: readonly number[]): Promise<void> {
    if (entryIds.length === 0) return;
    if (this.primed.size > PRIMED_CAP) this.primed.clear();
    const marks = entryIds.map(() => '?').join(',');
    const rows = await this.adapter.allAsync<TallyRow>(
      `SELECT entry_id, outcome, COUNT(*) AS cnt FROM entry_outcomes WHERE entry_id IN (${marks}) GROUP BY entry_id, outcome`,
      [...entryIds],
    );
    const tally = tallyOutcomes(entryIds, rows);
    for (const [id, t] of tally) this.primed.set(id, t.total === 0 ? 0.5 : (t.successes + 1) / (t.total + 2));
  }
}

interface TallyRow { entry_id: number; outcome: string; cnt: number | string }

/** Sum successes (partial = half) and totals per entry; entries without rows get zeros. */
function tallyOutcomes(
  entryIds: readonly number[], rows: readonly TallyRow[],
): Map<number, { successes: number; total: number }> {
  const tally = new Map(entryIds.map((id) => [id, { successes: 0, total: 0 }]));
  for (const r of rows) {
    const t = tally.get(Number(r.entry_id));
    if (!t) continue;
    const n = Number(r.cnt);
    t.total += n;
    if (r.outcome === 'success') t.successes += n;
    else if (r.outcome === 'partial') t.successes += n * 0.5;
  }
  return tally;
}