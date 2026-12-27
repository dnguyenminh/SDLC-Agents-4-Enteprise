/**
 * Bm25Leg — IC-43 (AC2.3/AC2.9, TDD §5.1.3).
 *
 * The lexical leg REUSES the shipped FTS engine dispatch (`MemoryEngine.search`
 * — knowledge_fts MATCH on SQLite, tsvector_content on PostgreSQL) with a
 * MANDATORY scope context: the project predicate rides
 * `IsolationLayer.buildReadFilter` (fail-closed `1=0` when the projectId is
 * missing — S-11, no invented predicate).
 *
 * Two Wave 2 corrections on top of the legacy path:
 *  1. Errors are NEVER swallowed — the `onFtsError` hook surfaces an FTS
 *     failure and this leg REJECTS (the DegradeHandler logs HYBRID_LEG_ERROR
 *     and fusion runs on the remaining legs). The legacy silent `[]` is no
 *     longer the hybrid behaviour (AC2.9).
 *  2. The Pega symbols dual-read is SKIPPED (`skipPegaDualRead`) — symbols
 *     live in a different id space than `knowledge_entries` (fusion-key
 *     collision risk); Pega knowledge rides the dedicated GraphLeg (IC-54).
 */
import pino from 'pino';
import type { MemoryEngine } from '../../core.js';
import type { ScopeContext, SearchResult } from '../../../models.js';
import type { SearchFilters } from '../../../search-filters.js';
import type { LegResult } from '../types.js';

const logger = pino({ name: 'hybrid-bm25-leg' });

/** The narrowing options of one BM25 leg run. */
export interface Bm25LegOptions {
  readonly limit: number;
  readonly tier?: string;
  readonly type?: string;
  readonly filters?: SearchFilters;
  readonly includeWorkerFindings?: boolean;
}

export class Bm25Leg {
  constructor(private readonly engine: MemoryEngine) {}

  /**
   * Run the KB FTS search within the authenticated scope.
   * @throws the FTS error when the engine reports one (never a silent []).
   */
  async search(query: string, scopeCtx: ScopeContext, options: Bm25LegOptions): Promise<LegResult> {
    if (!scopeCtx?.projectId) {
      // Fail-closed (S-11): without a project the scope clause is 1=0 — the
      // leg refuses instead of running an unfiltered FTS query.
      logger.warn('Bm25Leg called without projectId — refusing (fail-closed)');
      return { leg: 'bm25', rankedEntryIds: [] };
    }
    const errBox: { err: Error | null } = { err: null };
    const results = await this.engine.search(
      query, options.limit, options.tier, options.type, scopeCtx, options.filters,
      {
        includeWorkerFindings: options.includeWorkerFindings === true,
        skipPegaDualRead: true,
        onFtsError: (err) => { errBox.err = err; },
      },
    );
    if (errBox.err) throw errBox.err; // surfaced — fusion runs on the other legs
    return { leg: 'bm25', rankedEntryIds: results.map((r: SearchResult) => r.entry.id) };
  }
}
