/**
 * SA4E-459 — secondary citation verification tier (cross-language / paraphrase).
 *
 * The PRIMARY tier stays strictly verbatim (`CitationExtractor.validateMarker`).
 * Only when verbatim fails AND the cited entry_id exists in the retrieved
 * context with a trusted label, this tier checks that the answer sentence
 * shares verifiable key tokens/identifiers/numbers with that segment.
 * Zero-overlap hallucinated citations are ALWAYS rejected.
 */

export type CitationMatchType = 'verbatim' | 'entity_overlap';

/** Common Vietnamese + English function words — never count as evidence. */
const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were',
  'has', 'have', 'into', 'only', 'then', 'than', 'also', 'been', 'each', 'about',
  'của', 'và', 'các', 'là', 'những', 'cho', 'với', 'trong', 'được', 'thì',
  'một', 'mọi', 'bởi', 'khi', 'nếu', 'có', 'không', 'để', 'về', 'sẽ', 'đã',
  'how', 'what', 'when', 'where', 'why', 'bao', 'nhiêu', 'gì', 'tại', 'câu',
]);

export interface VerifiableTokens {
  /** Numbers and technical identifiers — high-confidence ground truth. */
  strong: Set<string>;
  /** Long content words (len >= 4, non-stopword) — supporting overlap. */
  words: Set<string>;
}

/** Extract verifiable tokens from a sentence or corpus segment (case-preserving). */
export function verifiableTokens(text: string): VerifiableTokens {
  const strong = new Set<string>();
  const words = new Set<string>();
  const raw = (text ?? '').match(/[A-Za-z0-9_][A-Za-z0-9_.-]*/g) ?? [];
  for (const rawToken of raw) {
    const token = rawToken.replace(/[._-]+$/, ''); // strip sentence punctuation
    if (!token) continue;
    const lower = token.toLowerCase();
    if (STOPWORDS.has(lower)) continue;
    if (/^\d[\d_.:-]*$/.test(token) && token.length >= 2) {
      strong.add(lower);
      continue;
    }
    // Technical identifiers: snake_case, dotted path, UPPER acronym (TTL), camelCase.
    // Sentence-initial capitalized words ("The") are NOT strong evidence.
    if ((/[_.]/.test(token) || /[A-Z]{2}|[a-z][A-Z]/.test(token)) && token.length >= 3) {
      strong.add(lower);
      continue;
    }
    if (lower.length >= 4 && !STOPWORDS.has(lower)) words.add(lower);
  }
  return { strong, words };
}

/** Split segment content into sentences (for an extractive, verbatim evidence quote). */
function sentences(content: string): string[] {
  return (content ?? '').split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}

export interface EntityOverlapResult {
  /** A VERBATIM sentence from the segment that carries the shared evidence. */
  evidenceQuote: string;
  sharedStrong: string[];
  sharedWords: string[];
  matchType: 'entity_overlap';
}

/**
 * Strict cross-language / paraphrase check. Requires:
 *  - >= 1 shared strong token (number or technical identifier), AND
 *  - >= 2 total shared verifiable tokens (or >= 2 shared strong tokens),
 *  - zero overlap ⇒ ALWAYS null (never allow fabricated citations).
 */
export function entityOverlapEvidence(answerSentence: string, segmentContent: string): EntityOverlapResult | null {
  const a = verifiableTokens(answerSentence);
  const s = verifiableTokens(segmentContent);
  const sharedStrong = [...a.strong].filter((t) => s.strong.has(t));
  const sharedWords = [...a.words].filter((t) => s.words.has(t));
  const strongEnough = sharedStrong.length >= 2 || (sharedStrong.length >= 1 && sharedWords.length >= 1);
  if (!strongEnough) return null;

  // Pick the segment sentence carrying the most shared strong tokens (verbatim).
  let best = sentences(segmentContent)[0] ?? segmentContent.trim();
  let bestScore = -1;
  for (const line of sentences(segmentContent)) {
    const cand = verifiableTokens(line);
    const score = sharedStrong.filter((t) => cand.strong.has(t)).length * 2
      + sharedWords.filter((t) => cand.words.has(t)).length;
    if (score > bestScore) { bestScore = score; best = line; }
  }
  const evidenceQuote = best.replace(/\s+/g, ' ').trim();
  if (evidenceQuote.length < 8) return null;
  return { evidenceQuote, sharedStrong, sharedWords, matchType: 'entity_overlap' };
}
