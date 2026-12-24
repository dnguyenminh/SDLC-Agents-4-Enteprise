/**
 * SA4E-469 — glue between HybridSearchService and the rerank stage (KB path only, flag-driven).
 * Reads the kbRag settings, builds the candidates from the already scope-filtered results and
 * returns them reordered. The default scorer is the cached ONNX cross-encoder (absent -> null).
 */
import pino from 'pino';
import { getKbRag } from '../../../config/kb-rag/kb-rag-store.js';
import type { HybridResult } from '../engine/hybrid/types.js';
import { CrossEncoderScorer, isRerankerModelPresent } from './CrossEncoderScorer.js';
import { RerankCache } from './RerankCache.js';
import { rerankCandidates } from './rerank-stage.js';
import type { RerankOutcome, RerankScorer } from './models/RerankTypes.js';
const logger = pino({ name: 'kb-reranker' });
/** Chars of entry content the cross-encoder reads (MiniLM truncates at 512 tokens anyway). */
const DOC_CHARS = 1500;
const cache = new RerankCache();
let scorerOverride: RerankScorer | null | undefined;
let defaultScorer: { modelId: string; scorer: CrossEncoderScorer } | undefined;
/** Test seam: inject a scorer (or null = model absent); undefined restores the default. */
export function setRerankScorerForTest(s: RerankScorer | null | undefined): void {
  scorerOverride = s;
  cache.clear();
}
/** The scorer to use: injected, the cached ONNX model, or null when the model is not in the cache. */
function resolveScorer(modelId: string): RerankScorer | null {
  if (scorerOverride !== undefined) return scorerOverride;
  if (!isRerankerModelPresent(modelId)) return null;
  if (defaultScorer?.modelId !== modelId) defaultScorer = { modelId, scorer: new CrossEncoderScorer(modelId) };
  return defaultScorer.scorer;
}
/** Is the reranker flag on right now? */
export function isRerankerEnabled(): boolean {
  return getKbRag().rerankerEnabled;
}
/** How many candidates the legs must deliver for the rerank window. */
export function rerankWindow(): number {
  return getKbRag().rerankerTopIn;
}
/** The result with its cross-encoder score (only candidates inside the rerank window carry one). */
function withRerank(r: HybridResult, score: number | undefined): HybridResult {
  return score === undefined ? r : { ...r, matchType: 'hybrid-rrf+rerank', rerankScore: score };
}
/** Result of reranking a hybrid result list. */
export interface RerankedResults { readonly results: HybridResult[]; readonly outcome: RerankOutcome }
/** Reorder `results` (RRF order) with the cross-encoder; all results are always returned. */
export async function rerankHybridResults(query: string, results: readonly HybridResult[]): Promise<RerankedResults> {
  const k = getKbRag();
  const candidates = results.map((r) => ({ id: r.entry.id, text: `${r.entry.summary ?? ''}\n${(r.entry.content ?? '').slice(0, DOC_CHARS)}` }));
  const outcome = await rerankCandidates(query, candidates, {
    topIn: k.rerankerTopIn, topOut: k.rerankerTopOut, timeoutMs: k.rerankerTimeoutMs, cacheTtlSec: k.rerankerCacheTtlSec,
  }, { scorer: resolveScorer(k.rerankerModelId), cache });
  if (!outcome.applied) return { results: [...results], outcome };
  const byId = new Map(results.map((r) => [r.entry.id, r] as const));
  const ordered = outcome.order.map((id) => withRerank(byId.get(id)!, outcome.scores.get(id)));
  logger.debug({ returned: ordered.length }, '[kb-reranker] reordered');
  return { results: ordered, outcome };
}
