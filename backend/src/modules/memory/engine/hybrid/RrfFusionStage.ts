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
 * S-13: fusion NEVER sees cross-project candidates — every leg binds its
 * project predicate EARLY, so fusion does not re-check (single
 * responsibility; the isolation tests prove it end-to-end).
 */
import pino from 'pino';
import type { DatabaseAdapter } from '../../../../database/adapters/DatabaseAdapter.js';
import { DialectHelper } from '../../../../database/dialect/DialectHelper.js';
import {
  fuseRankedList, type HybridHit,
} from '../../../../engine/retrieval/retrieval-types.js';
import type { KnowledgeEntry } from '../../models.js';
import { CompositeScorer } from '../../evolution/CompositeScorer.js';
import type { CompositeScoreOptions } from '../../evolution/models.js';
import type { HybridResult, LegResult } from './types.js';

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
   * @returns the ranked candidates (NOT sliced — paging happens after the
   *   filter pipeline; the anti-starvation loop lives in the service).
   */
  async fuse(legs: readonly LegResult[]): Promise<{ ranked: HybridResult[] }> {
    const fused = new Map<string, HybridHit>();
    for (const leg of legs) {
      fuseRankedList(fused, fusionSource(leg.leg), leg.rankedEntryIds.map(String));
    }
    const ordered = sortFused(fused);
    const entries = await this.resolveEntries(ordered.map((hit) => Number(hit.chunkId)));
    const legRanks = buildLegRankIndex(legs);
    return { ranked: this.applyComposite(ordered, entries, legRanks) };
  }

  /** Resolve the fused ids to knowledge_entries rows (archived/expiry out). */
  private async resolveEntries(ids: readonly number[]): Promise<Map<number, KnowledgeEntry>> {
    const resolved = new Map<number, KnowledgeEntry>();
    const live = ids.filter((id) => Number.isInteger(id) && id > 0);
    if (live.length === 0) return resolved;
    const placeholders = live.map(() => '?').join(',');
    const rows = await this.db.allAsync<KnowledgeEntry>(
      `SELECT * FROM knowledge_entries
        WHERE id IN (${placeholders}) AND archived = 0
          AND ${this.dialect.expiryCheck('expires_at')}`,
      live,
    );
    for (const row of rows) resolved.set(row.id, row);
    // TDD §5.1.5: a candidate that does not map to an entry is DROPPED —
    // counted in a debug log, never silent.
    const dropped = live.length - rows.length;
    if (dropped > 0) {
      logger.debug({ dropped }, '[hybrid-fusion] candidates without a live entry dropped');
    }
    return resolved;
  }

  /** finalScore = fusedScore × compositeScore (BR-W2-05, multiplicative). */
  private applyComposite(
    ordered: readonly HybridHit[],
    entries: ReadonlyMap<number, KnowledgeEntry>,
    legRanks: ReadonlyMap<number, number>,
  ): HybridResult[] {
    const options: CompositeScoreOptions = {};
    const results: HybridResult[] = [];
    for (const hit of ordered) {
      const entryId = Number(hit.chunkId);
      const entry = entries.get(entryId);
      if (!entry) continue; // dropped upstream — defensive
      const ftsRank = legRanks.get(entryId) ?? hit.contributing[0]?.rank ?? 1;
      let score: number;
      try {
        const { score: composite } = this.scorer.computeCompositeScore(entry, ftsRank, options);
        score = hit.fusedScore * composite;
      } catch (err) {
        // Fallback (mirror core.ts applyCompositeScoring): raw fused score.
        logger.warn({ err: (err as Error).message, entryId }, '[hybrid-fusion] composite scoring failed — raw fused score');
        score = hit.fusedScore;
      }
      results.push({ entry, score, matchType: 'hybrid-rrf', contributing: hit.contributing });
    }
    return results;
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
