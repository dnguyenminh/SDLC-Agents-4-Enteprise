/**
 * SA4E-469 — the rerank stage: RRF top-N -> cross-encoder -> top-M.
 * Pure with respect to I/O (scorer, cache and clock are injected). Any failure keeps the plain RRF
 * order with a warning (AC-C.5): no exception reaches the caller and no candidate is dropped.
 * Logs carry counts, scores and elapsed time only — never query or document text (AC-C.7).
 */
import pino from 'pino';
import { rerankCacheKey, type RerankCache } from './RerankCache.js';
import {
  RerankScoresSchema,
  type RerankCandidate, type RerankOutcome, type RerankScorer, type RerankSettings, type RerankSkipReason,
} from './models/RerankTypes.js';
const logger = pino({ name: 'kb-reranker' });
/** Injected collaborators. `scorer` null = model absent. */
export interface RerankDeps {
  readonly scorer: RerankScorer | null;
  readonly cache: RerankCache;
  readonly now?: () => number;
}
/** Keep the RRF order and say why (warn, never silent). */
function keep(ids: readonly number[], reason: RerankSkipReason, started: number, now: () => number): RerankOutcome {
  logger.warn({ reason, candidates: ids.length }, '[kb-reranker] plain RRF order kept');
  return { order: ids, scores: new Map(), applied: false, reason, cacheHit: false, elapsedMs: now() - started };
}
/** Reject after `ms` so a slow model cannot stall mem_search. */
function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('RERANK_TIMEOUT')), ms); });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}
/** Scores of the head candidates: cache first, then the model (bounded by the deadline). */
async function scoreHead(
  query: string, head: readonly RerankCandidate[], s: RerankSettings, deps: RerankDeps,
): Promise<{ scores: number[]; cacheHit: boolean }> {
  const key = rerankCacheKey(query, head.map((c) => c.id));
  const hit = deps.cache.get(key);
  if (hit) return { scores: [...hit], cacheHit: true };
  const raw = await withDeadline(deps.scorer!.score(query, head.map((c) => c.text)), s.timeoutMs);
  const parsed = RerankScoresSchema.safeParse(raw);
  if (!parsed.success || parsed.data.length !== head.length) throw new Error('BAD_SCORES');
  deps.cache.set(key, parsed.data, s.cacheTtlSec);
  return { scores: parsed.data, cacheHit: false };
}
/** Top `topOut` by score (ties keep RRF rank), then the rest of the head in RRF order. */
function orderByScore(head: readonly RerankCandidate[], scores: readonly number[], topOut: number): number[] {
  const idx = head.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b);
  const top = idx.slice(0, topOut);
  const taken = new Set(top);
  return [...top, ...idx.filter((i) => !taken.has(i)).sort((a, b) => a - b)].map((i) => head[i].id);
}
/** Classify a scorer failure into a skip reason. */
function failureReason(err: unknown): RerankSkipReason {
  const msg = err instanceof Error ? err.message : '';
  if (msg === 'RERANK_TIMEOUT') return 'TIMEOUT';
  return msg === 'BAD_SCORES' ? 'BAD_SCORES' : 'SCORER_ERROR';
}
/**
 * Rerank the head (`topIn`) of the RRF-ordered candidates; the tail keeps its order after the head.
 * @returns the new order of ALL candidate ids; `applied=false` + `reason` when RRF order was kept.
 */
export async function rerankCandidates(
  query: string, candidates: readonly RerankCandidate[], s: RerankSettings, deps: RerankDeps,
): Promise<RerankOutcome> {
  const now = deps.now ?? Date.now;
  const started = now();
  const ids = candidates.map((c) => c.id);
  if (candidates.length < 2) return { order: ids, scores: new Map(), applied: false, reason: 'TOO_FEW_CANDIDATES', cacheHit: false, elapsedMs: 0 };
  if (!deps.scorer) return keep(ids, 'MODEL_ABSENT', started, now);
  const head = candidates.slice(0, s.topIn);
  try {
    const { scores, cacheHit } = await scoreHead(query, head, s, deps);
    const order = [...orderByScore(head, scores, s.topOut), ...candidates.slice(s.topIn).map((c) => c.id)];
    const map = new Map(head.map((c, i) => [c.id, scores[i]] as const));
    const elapsedMs = now() - started;
    logger.info({ candidates: head.length, cacheHit, elapsedMs, topScores: scores.slice(0, 3) }, '[kb-reranker] reranked');
    return { order, scores: map, applied: true, cacheHit, elapsedMs };
  } catch (err) {
    return keep(ids, failureReason(err), started, now);
  }
}
