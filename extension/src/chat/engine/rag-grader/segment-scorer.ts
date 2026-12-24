/**
 * SA4E-472 (AC-F.3) — per-segment relevance. Reuses the existing token-coverage rubric
 * (`computeFaithfulness`, SEC-328-01: only excerpt tokens count, never the path): a segment is
 * relevant when the question's significant tokens are covered by the segment text.
 */
import { computeFaithfulness } from '../../../pi-agent/faithfulness';
import type { RetrievalResult } from '../../../pi-agent/context-retrieval/types';
import type { SegmentScore } from '../../../pi-agent/models/RetrievalGate';

/** Score every context file of a retrieval result against the question. */
export function scoreSegments(query: string, result: RetrievalResult, threshold: number): SegmentScore[] {
  return result.contextFiles.map((file) => {
    const { score } = computeFaithfulness(query, [{ path: file.path, excerpt: file.outline }]);
    return { path: file.path, relevanceScore: score, included: score >= threshold };
  });
}

/** Keep only the segments the scores marked as included (AC-F.3: irrelevant ones are dropped). */
export function filterSegments(result: RetrievalResult, scores: readonly SegmentScore[]): RetrievalResult {
  const keep = new Set(scores.filter((s) => s.included).map((s) => s.path));
  const contextFiles = result.contextFiles.filter((f) => keep.has(f.path));
  const totalTokens = contextFiles.reduce((sum, f) => sum + f.tokens, 0);
  return { ...result, contextFiles, totalTokens };
}

/** Mean relevance (0 when there is no segment). */
export function averageScore(scores: readonly SegmentScore[]): number {
  if (scores.length === 0) return 0;
  return scores.reduce((sum, s) => sum + s.relevanceScore, 0) / scores.length;
}
