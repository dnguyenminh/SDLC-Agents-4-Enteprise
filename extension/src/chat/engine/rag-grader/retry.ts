/**
 * SA4E-472 (AC-F.4) — bounded corrective retrieval: after a low segment score, rewrite the query and
 * re-retrieve, at most `maxRetryRounds` times and within `retryTokenBudget` tokens (summed over rounds).
 * The best round so far is kept; the stop reason is returned for the decision log.
 */
import { logger } from '../../../logger';
import type { RetrievalResult } from '../../../pi-agent/context-retrieval/types';
import type { RetrievalGateConfig, RetryStopReason, SegmentScore } from '../../../pi-agent/models/RetrievalGate';
import { averageScore, filterSegments, scoreSegments } from './segment-scorer';

/** Rewrites a query for another retrieval round (shared CRAG rewrite of SA4E-470 is injected). */
export type QueryRewriteFn = (query: string) => Promise<string>;

/** Anything that can retrieve context — ContextRetriever satisfies it. */
export interface IRetrievalSource {
  retrieve(query: string, topK?: number): Promise<RetrievalResult>;
}

/** Best result of a retrieval (with or without retries). */
export interface RetryOutcome {
  result: RetrievalResult;
  scores: SegmentScore[];
  retryCount: number;
  stopReason: RetryStopReason;
}

interface RetryInput {
  source: IRetrievalSource;
  query: string;
  topK?: number;
  cfg: RetrievalGateConfig;
  rewrite?: QueryRewriteFn;
  best: { result: RetrievalResult; scores: SegmentScore[] };
}

/** Run rewrite + re-retrieve rounds starting from the first (low-scoring) retrieval. */
export async function retryWithRewrite(input: RetryInput): Promise<RetryOutcome> {
  let { best } = input;
  let current = input.query;
  let tokens = 0;
  for (let round = 0; round < input.cfg.maxRetryRounds; round++) {
    const rewritten = await safeRewrite(input.rewrite, current);
    if (rewritten === null) return outcome(best, round, 'rewrite_failed');
    const fetched = await input.source.retrieve(rewritten, input.topK);
    tokens += fetched.totalTokens;
    const scores = scoreSegments(input.query, fetched, input.cfg.segmentRelevanceThreshold); // vs ORIGINAL query
    const better = averageScore(scores) > averageScore(best.scores);
    if (better) best = { result: filterSegments(fetched, scores), scores };
    if (averageScore(best.scores) >= input.cfg.retrieveThreshold) return outcome(best, round + 1, 'success');
    if (tokens >= input.cfg.retryTokenBudget) return outcome(best, round + 1, 'budget_exhausted');
    current = rewritten;
  }
  return outcome(best, input.cfg.maxRetryRounds, 'max_rounds');
}

function outcome(best: RetryInput['best'], retryCount: number, stopReason: RetryStopReason): RetryOutcome {
  return { ...best, retryCount, stopReason };
}

/** A missing or failing rewrite stops the retry (logged), it never throws into the chat. */
async function safeRewrite(rewrite: QueryRewriteFn | undefined, query: string): Promise<string | null> {
  if (!rewrite) {
    logger.warn('Self-RAG retry stopped: no query rewrite function');
    return null;
  }
  try {
    const next = (await rewrite(query)).trim();
    return next.length > 0 ? next : null;
  } catch (err) {
    logger.warn('Self-RAG retry stopped: rewrite failed', { error: (err as Error).message });
    return null;
  }
}
