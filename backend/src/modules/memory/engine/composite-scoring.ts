/**
 * Composite-scoring helpers for the memory-engine FTS legs — extracted
 * VERBATIM from `core.ts` (SA4E-461 size gate BR-18/AC7). No behavior change:
 * same row mapping, same score-descending sort, same fallback shape.
 */
import type { KnowledgeEntry, SearchResult } from '../models.js';
import type { CompositeScoreOptions } from '../evolution/models.js';
import type { CompositeScorer } from '../evolution/CompositeScorer.js';

/** Map FTS rows to composite-scored results, sorted by score descending. */
export function scoreFtsRows(
  rows: any[], scorer: CompositeScorer, options: CompositeScoreOptions,
): SearchResult[] {
  const scored = rows.map(row => {
    const { rank, ...entry } = row;
    const ftsRank = -rank;
    const { score, breakdown } = scorer.computeCompositeScore(
      entry as KnowledgeEntry,
      ftsRank,
      options,
    );
    return {
      entry: entry as KnowledgeEntry,
      score,
      matchType: 'composite',
      breakdown,
    };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored;
}

/** Fallback mapping when composite scoring fails — raw FTS rank as the score. */
export function ftsFallbackRows(rows: any[]): SearchResult[] {
  return rows.map(row => {
    const { rank, ...entry } = row;
    return { entry: entry as KnowledgeEntry, score: -rank, matchType: 'fts' };
  });
}