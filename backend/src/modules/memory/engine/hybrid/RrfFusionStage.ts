/**
 * RrfFusionStage — IC-45 (AC2.3, TDD §5.1.5).
 *
 * Fuses the leg ranked lists with the shipped `fuseRankedList` (RRF_K = 60,
 * a governed constant — never per-request, BR-W2-04). Source mapping:
 * BM25 → 'lexical', vector → 'vector', graph → 'graph' (the `fuseRankedList`
 * source union — DISC-L2: `RRFMerger` stays on the curated-context path).
 *
 * Composite score preservation (BR-W2-05): AFTER fusion every candidate is
 * resolved to its `knowledge_entries` row and scored with the SAME
 * `CompositeScorer` the legacy path uses (Temporal/Confidence/Superseded/
 * Outcome). The final ordering key is `fusedScore × compositeScore`
 * (multiplicative — the spirit of `calculateFinal`); neither governed
 * component replaces the other. Scoring failure falls back to the raw fused
 * score WITH a warn (mirror of `core.ts applyCompositeScoring`).
 *
 * Tenant isolation (S-13): every leg binds its project predicate early, and
 * fusion RE-APPLIES the shared buildReadFilter / validateReadAccess when it
 * resolves candidates: the vector and graph legs bind only the project, so a
 * WORKSPACE row of another user or an ungranted SHARED row must be dropped here.
 * Entries with an open quarantine hold are dropped too (B-19).
 */
import pino from 'pino';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../../database/dialect/DialectHelper.js';
import {
  fuseRankedList, type HybridHit,
} from '../../../../engine/retrieval/retrieval-types.js';
import type { KnowledgeEntry, ScopeContext } from '../../models.js';
import { buildReadFilter, validateReadAccess } from '../../IsolationLayer.js';
import { notHeldClause } from '../quarantine-hold-sql.js';
import { buildRefFilterSql } from '../search-filter-sql.js';
import { CompositeScorer } from '../../evolution/CompositeScorer.js';
import type { CompositeScoreOptions } from '../../evolution/models.js';
import { toLegScope, type HybridResult, type LegResult, type RefFilter } from './types.js';

const logger = pino({ name: 'hybrid-fusion' });

/** The tie tolerance of the parity assertions (TDD §5.1.5 point 4). */
export const FUSION_TIE_EPSILON = 1e-6;

/** The `fuseRankedList` source of a leg (BM25 → 'lexical'). */
function fusionSource(leg: LegResult['leg']): 'lexical' | 'vector' | 'graph' {
  return leg === 'bm25' ? 'lexical' : leg;
}

export class RrfFusionStage {
  private readonly scorer: CompositeScorer;
  private readonly dialect: DialectHelper;

  constructor(private readonly db: DatabaseAdapter) {
    this.scorer = new CompositeScorer(db);
    this.dialect = new DialectHelper(db.getEngine());
  }

  /**
   * Fuse + resolve + composite-score the leg results.
   * @param scopeCtx the authenticated scope — candidates outside it are dropped.
   * @returns the ranked candidates (NOT sliced — paging happens after the
   *   filter pipeline; the anti-starvation loop lives in the service).
   */
  async fuse(
    legs: readonly LegResult[], scopeCtx: ScopeContext, refFilter?: RefFilter,
  ): Promise<{ ranked: HybridResult[] }> {
    const fused = new Map<string, HybridHit>();
    for (const leg of legs) {
      fuseRankedList(fused, fusionSource(leg.leg), leg.rankedEntryIds.map(String));
    }
    const ordered = sortFused(fused);
    const entries = await this.resolveEntries(ordered.map((hit) => Number(hit.chunkId)), scopeCtx, refFilter);
    const legRanks = buildLegRankIndex(legs);
    await this.primeScorer([...entries.keys()]);
    return { ranked: this.applyComposite(ordered, entries, legRanks, buildBestChunkIndex(legs)) };
  }

  /**
   * SA4E-474: preload outcome factors (the only way PostgreSQL gets them). A failure is logged and the
   * scorer falls back to its sync path / neutral prior — same degrade policy as finalScore().
   */
  private async primeScorer(ids: readonly number[]): Promise<void> {
    try {
      await this.scorer.prime(ids);
    } catch (err) {
      logger.warn({ err: (err as Error).message }, '[hybrid-fusion] outcome priming failed - neutral outcome factor');
    }
  }

  /** Resolve the fused ids to in-scope, searchable knowledge_entries rows. */
  private async resolveEntries(
    ids: readonly number[], scopeCtx: ScopeContext, refFilter?: RefFilter,
  ): Promise<Map<number, KnowledgeEntry>> {
    const resolved = new Map<number, KnowledgeEntry>();
    const live = ids.filter((id) => Number.isInteger(id) && id > 0);
    if (live.length === 0) return resolved;
    const legScope = toLegScope(scopeCtx);
    const scope = buildReadFilter({ ...legScope, createdAt: '' });
    const refSql = buildRefFilterSql(refFilter, 'knowledge_entries');
    const refClause = refSql.clauses.length > 0 ? ` AND ${refSql.clauses.join(' AND ')}` : '';
    const held = await notHeldClause(this.db, 'knowledge_entries.id');
    const rows = await this.db.allAsync<KnowledgeEntry>(
      `SELECT * FROM knowledge_entries
        WHERE id IN (${live.map(() => '?').join(',')}) AND archived = 0
          AND ${this.dialect.expiryCheck('expires_at')}
          AND ${scope.clause} AND ${held}${refClause}`,
      [...live, ...scope.params, ...refSql.params],
    );
    for (const row of rows) {
      if (validateReadAccess({ ...legScope, createdAt: '' }, row)) resolved.set(row.id, row);
    }
    logDropped(live.length - resolved.size);
    return resolved;
  }
  /** finalScore = fusedScore × compositeScore (BR-W2-05, multiplicative). */
  private applyComposite(
    ordered: readonly HybridHit[],
    entries: ReadonlyMap<number, KnowledgeEntry>,
    legRanks: ReadonlyMap<number, number>,
    bestChunks: ReadonlyMap<number, number>,
  ): HybridResult[] {
    const results: HybridResult[] = [];
    for (const hit of ordered) {
      const entryId = Number(hit.chunkId);
      const entry = entries.get(entryId);
      if (!entry) continue; // dropped upstream — defensive
      const ftsRank = legRanks.get(entryId) ?? hit.contributing[0]?.rank ?? 1;
      const score = this.finalScore(hit, entry, ftsRank);
      results.push({
        entry, score, matchType: 'hybrid-rrf', contributing: hit.contributing,
        matchedChunkId: bestChunks.get(entryId),
      });
    }
    return results;
  }

  /** The multiplicative final score — a scoring failure keeps the raw fused score (warn). */
  private finalScore(hit: HybridHit, entry: KnowledgeEntry, ftsRank: number): number {
    const options: CompositeScoreOptions = {};
    try {
      const { score: composite } = this.scorer.computeCompositeScore(entry, ftsRank, options);
      return hit.fusedScore * composite;
    } catch (err) {
      // Fallback (mirror core.ts applyCompositeScoring): raw fused score.
      logger.warn({ err: (err as Error).message, entryId: entry.id }, '[hybrid-fusion] composite scoring failed — raw fused score');
      return hit.fusedScore;
    }
  }
}

/**
 * Sort the fused map — score desc; |Δ| < 1e-6 => entry id asc (deterministic
 * tie-break so the parity assertions cannot flake between engines).
 */
export function sortFused(fused: ReadonlyMap<string, HybridHit>): HybridHit[] {
  return [...fused.values()].sort((a, b) => {
    const diff = b.fusedScore - a.fusedScore;
    if (Math.abs(diff) < FUSION_TIE_EPSILON) return Number(a.chunkId) - Number(b.chunkId);
    return diff;
  });
}

/** The best-matching chunk of each entry (only the vector leg knows it). */
function buildBestChunkIndex(legs: readonly LegResult[]): Map<number, number> {
  const chunks = new Map<number, number>();
  for (const leg of legs) {
    for (const [entryId, chunkId] of leg.bestChunks ?? []) chunks.set(entryId, chunkId);
  }
  return chunks;
}

/** The best (minimum) rank of each entry across the legs — the ftsRank input. */
function buildLegRankIndex(legs: readonly LegResult[]): Map<number, number> {
  const ranks = new Map<number, number>();
  for (const leg of legs) {
    leg.rankedEntryIds.forEach((entryId, index) => {
      const rank = index + 1;
      const existing = ranks.get(entryId);
      if (existing === undefined || rank < existing) ranks.set(entryId, rank);
    });
  }
  return ranks;
}
/** TDD §5.1.5: a candidate that is not a live, in-scope, unheld entry is DROPPED — counted in a debug log, never silent. */
function logDropped(dropped: number): void {
  if (dropped > 0) logger.debug({ dropped }, '[hybrid-fusion] candidates without a live in-scope entry dropped');
}
