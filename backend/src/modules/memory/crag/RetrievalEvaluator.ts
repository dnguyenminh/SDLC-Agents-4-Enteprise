/**
 * SA4E-470 AC-D.1 — retrieval evaluator. Reuses the SA4E-462 EnoughContextEvaluator heuristic
 * (key-term overlap / multi-entry coverage / source match / length) as the score, with one CRAG rule:
 * the retrieved text must cover enough CONTENT words of the query (Vietnamese/English function words such
 * as "trong", "là", "bao nhiêu" do not count). Below that coverage the result is treated as irrelevant
 * however many hits there are, and the score is capped below the default threshold.
 */
import { extractKeyTerms, heuristicScore } from '../generation/EnoughContextEvaluator.js';
import type { RetrievedContextSegment } from '../generation/types.js';
import type { CragEvaluation, CragItem } from './models/CragTypes.js';
/** Score cap when the retrieved text does not cover the query's content words. */
export const NO_OVERLAP_CAP = 0.3;
/** Share of the query's content words that must appear in the retrieved text. */
export const MIN_CONTENT_COVERAGE = 0.4;
/** Function words that carry no topic (shared stopwords of SA4E-462 are already removed). */
const FUNCTION_WORDS = new Set([
  'trong', 'cho', 'với', 'một', 'khi', 'được', 'không', 'này', 'như', 'làm', 'sao', 'thế', 'nào', 'bao',
  'nhiêu', 'hôm', 'nay', 'cách', 'có', 'để', 'người', 'theo', 'từ', 'bằng', 'thì', 'nếu', 'hay', 'nên',
  'how', 'why', 'which', 'does', 'for', 'with', 'from', 'and', 'that', 'this', 'best', 'about',
]);
/** Items as the segments the shared heuristic reads. */
function toSegments(items: readonly CragItem[]): RetrievedContextSegment[] {
  return items.map((i) => ({
    content: `${i.summary}\n${i.content}`,
    disclosure_level: 'full',
    source: { source_file: i.source, page_or_heading: null, chunk_id: null, entry_id: i.entryId ?? -1 },
  }));
}
/** Content words of the query (key terms minus function words). */
export function contentTerms(query: string): string[] {
  return extractKeyTerms(query).filter((t) => !FUNCTION_WORDS.has(t));
}
/**
 * Evaluate retrieved items for a query.
 * @param threshold minimum score to accept
 */
export function evaluateRetrieval(query: string, items: readonly CragItem[], threshold: number): CragEvaluation {
  const terms = contentTerms(query);
  // Whole-word match: a Vietnamese syllable inside an unrelated phrase must not count as coverage.
  const words = new Set(items.flatMap((i) => extractKeyTerms(i.summary + ' ' + i.content)));
  const missing = terms.filter((t) => !words.has(t));
  const covered = terms.length - missing.length;
  const enough = terms.length > 0 && covered >= Math.max(1, Math.ceil(terms.length * MIN_CONTENT_COVERAGE));
  const raw = heuristicScore(query, toSegments(items));
  const score = enough ? raw : Math.min(raw, NO_OVERLAP_CAP);
  return { score, sufficient: score >= threshold, missingTerms: missing };
}
