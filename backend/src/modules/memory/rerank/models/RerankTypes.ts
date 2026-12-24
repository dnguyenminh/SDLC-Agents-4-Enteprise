/** SA4E-469 — models of the cross-encoder rerank stage. */
import { z } from 'zod';
/** A (query, documents) scorer: returns one relevance score per document, same order. */
export interface RerankScorer {
  score(query: string, documents: readonly string[]): Promise<number[]>;
}
/** One candidate fed to the reranker: the fusion id plus the text the model reads. */
export interface RerankCandidate {
  readonly id: number;
  readonly text: string;
}
/** Why the stage kept the plain RRF order (never silent). */
export type RerankSkipReason =
  | 'DISABLED' | 'MODEL_ABSENT' | 'TIMEOUT' | 'SCORER_ERROR' | 'TOO_FEW_CANDIDATES' | 'BAD_SCORES';
/** Outcome of one rerank call. `order` always holds every input id (no result is lost). */
export interface RerankOutcome {
  readonly order: readonly number[];
  readonly scores: ReadonlyMap<number, number>;
  readonly applied: boolean;
  readonly reason?: RerankSkipReason;
  readonly cacheHit: boolean;
  readonly elapsedMs: number;
}
/** Runtime settings of the stage (resolved from kbRag by the caller). */
export interface RerankSettings {
  readonly topIn: number;
  readonly topOut: number;
  readonly timeoutMs: number;
  readonly cacheTtlSec: number;
}
/** Scores returned by a scorer: one finite number per document. */
export const RerankScoresSchema = z.array(z.number().finite());
