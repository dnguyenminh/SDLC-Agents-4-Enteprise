/**
 * SA4E-463 AC4.9 / AC4.3 — the resource + disclosure guards of `mem_search`:
 * query-length cap, per-actor rate limit, and masking of the returned context.
 */
import type { ScopeContext, SearchResult } from '../models.js';
import type { HybridSearchResult } from '../engine/hybrid/types.js';
import { getGovernedMasker } from '../security/GovernedMasker.js';
import { RateLimiter, SEARCH_RATE_LIMIT } from '../security/RateLimiter.js';
import { QUERY_MAX_LENGTH } from '../security/models/AntiHack.js';

/** The process-wide limiter of `mem_search`. */
export const searchRateLimiter = new RateLimiter(SEARCH_RATE_LIMIT);

/**
 * Check the query length and the rate limit.
 * @returns a structured error string (caller returns it as-is) or null when allowed
 */
export function checkSearchBudget(
  query: string, scopeCtx: ScopeContext, limiter: RateLimiter = searchRateLimiter,
): string | null {
  if (query.length > QUERY_MAX_LENGTH) {
    return `Error: QUERY_TOO_LONG — query is ${query.length} characters, the maximum is ${QUERY_MAX_LENGTH}. Shorten the query.`;
  }
  const key = `${scopeCtx.projectId ?? ''}:${scopeCtx.userId ?? ''}`;
  const decision = limiter.consume(key);
  if (decision.allowed) return null;
  return `Error: RATE_LIMITED — too many searches. Retry in ${Math.ceil(decision.retryAfterMs / 1000)}s.`;
}

/**
 * Mask secrets/PII in the summary and content of the results (B-19 on read).
 * A masker failure propagates: raw context is never returned (fail closed).
 */
export async function maskSearchResults(results: SearchResult[]): Promise<SearchResult[]> {
  const masker = getGovernedMasker();
  const masked: SearchResult[] = [];
  for (const result of results) {
    const summary = (await masker.maskForStorage(result.entry.summary ?? '')).maskedText;
    const content = (await masker.maskForStorage(result.entry.content ?? '')).maskedText;
    masked.push({ ...result, entry: { ...result.entry, summary, content } });
  }
  return masked;
}

/** Mask the entries and the packaged segments of a hybrid result (fail closed). */
export async function maskHybridResult(result: HybridSearchResult): Promise<HybridSearchResult> {
  const masker = getGovernedMasker();
  const mask = async (text: string): Promise<string> => (await masker.maskForStorage(text ?? '')).maskedText;
  const results = [];
  for (const hit of result.results) {
    const entry = { ...hit.entry, summary: await mask(hit.entry.summary), content: await mask(hit.entry.content) };
    results.push({ ...hit, entry });
  }
  const segments = [];
  for (const segment of result.packaged?.segments ?? []) {
    segments.push({ ...segment, content: await mask(segment.content) });
  }
  const packaged = result.packaged ? { ...result.packaged, segments } : null;
  return { ...result, results, packaged };
}