/** SA4E-445 PHẦN 18 (JJ15/N4) — tách logic trích xuất verifiedFacts / deadEnds / openQuestions. */

const INTENT_SENTENCE_RE = /^(?:let me|now let me|i'?ll|i will|i'?m going to|i need to|next,?\s*i|first,?\s*let me)\b/i;
const HEDGE_RE = /\b(?:likely|may|might|suspect(?:ed)?|probably|could|perhaps|seems?|possibly|potential(?:ly)?)\b/i;
const REJECTION_MARKER_RE = /\b(?:REJECTED:|OUT_OF_SCOPE|Too big)\b/i;
const PROMPT_SENTENCE_RE = /^(?:My role|Important note|Role lens|The task says)\b/i;

/** Split the text into sentences that can carry a key point. */
export function splitSentences(text: string): string[] {
  return (text ?? '')
    .replace(/\r\n/g, '\n')
    .split(/(?:[.!?\n]+)\s*/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 12 && s.length <= 220);
}

/** Looks like code: detect block comments, line comments, and code structures. */
export function looksLikeCode(sentence: string): boolean {
  const hasBlockComment = /^\s*\/\*/.test(sentence);
  const hasLineComment = /^\s*\/\//.test(sentence);
  if (hasBlockComment || hasLineComment) return true;
  // Quick check for definitive code structures (not simple declarations)
  if (/:=>|\bfunction\s|\bimport\s|\bexport\s|\bclass\s|\breturn\s|\bthrow\s|\bif\s*\(|\bfor\s*\(/.test(sentence)) return true;
  // Symbol density check for code-like content
  const symbols = (sentence.match(/[{}()[\]();=<>]/g) ?? []).length;
  return symbols > 3 && symbols / Math.max(sentence.length, 1) > 0.08;
}

/** Filter prose sentences: remove intent sentences unless they contain file:line refs. */
export function filterProseSentences(sentences: readonly string[]): string[] {
  return sentences.filter(
    (s) => !INTENT_SENTENCE_RE.test(s) || /\.[a-z0-9]+:\d+/i.test(s),
  );
}

/** Extract non-code prose from sentences. */
export function extractProse(sentences: readonly string[]): string[] {
  return sentences.filter((s) => !looksLikeCode(s));
}

/** Core extraction: from filtered prose, produce verifiedFacts, deadEnds, openQuestions. */
export function extractKeyPointsFromProse(
  prose: readonly string[],
  FACT_RE: RegExp,
  DEAD_END_RE: RegExp,
): { verifiedFacts: string[]; deadEnds: string[]; openQuestions: string[] } {
  const hedgeSentences = extractHedgeSentences(prose);
  const rejectionSentences = extractRejectionSentences(prose);
  const promptSentences = extractPromptSentences(prose);
  const exclude = new Set([...hedgeSentences, ...rejectionSentences, ...promptSentences]);
  const filteredProse = prose.filter((s) => !exclude.has(s));
  const verifiedFacts = extractVerifiedFacts(filteredProse, FACT_RE);
  const deadEnds = extractDeadEnds(filteredProse, DEAD_END_RE);
  const openQuestions = extractOpenQuestions(hedgeSentences);
  return { verifiedFacts, deadEnds, openQuestions };
}

export function uniqueCap(items: readonly string[], maxItems: number, maxItemLen = 110): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const clean = raw.length > maxItemLen ? `${raw.slice(0, maxItemLen - 1)}…` : raw;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

/** Lọc các sentence chứa từ khóa HEDGE (likely/may/might...) — KHÔNG vào verifiedFacts. */
export function extractHedgeSentences(prose: readonly string[]): string[] {
  return prose.filter((s) => HEDGE_RE.test(s));
}

/** Lọc các sentence chứa từ khóa REJECTION MARKER (REJECTED:/OUT_OF_SCOPE/Too big) — KHÔNG vào verifiedFacts. */
export function extractRejectionSentences(prose: readonly string[]): string[] {
  return prose.filter((s) => REJECTION_MARKER_RE.test(s));
}

/** Lọc các sentence chứa từ khóa PROMPT (My role/Important note...) — KHÔNG vào verifiedFacts. */
export function extractPromptSentences(prose: readonly string[]): string[] {
  return prose.filter((s) => PROMPT_SENTENCE_RE.test(s));
}

/** Trích xuất verifiedFacts từ prose (sau khi đã loại hedge/rejection/prompt). */
export function extractVerifiedFacts(prose: readonly string[], FACT_RE: RegExp): string[] {
  return uniqueCap(prose.filter((s) => FACT_RE.test(s)), 3, 110);
}

/** Trích xuất deadEnds từ prose (sau khi đã loại hedge/rejection/prompt). */
export function extractDeadEnds(prose: readonly string[], DEAD_END_RE: RegExp): string[] {
  return uniqueCap(prose.filter((s) => DEAD_END_RE.test(s)), 2, 100);
}

/** Trích xuất openQuestions từ hedgeSentences. */
export function extractOpenQuestions(hedgeSentences: readonly string[]): string[] {
  return uniqueCap(hedgeSentences, 3, 110);
}

/** Render digest parts (Files / Key points / Eliminated / Open questions).
 * Always renders Files, Key points, Eliminated (even if empty).
 * Open questions only rendered when present. */
export function renderDigestParts(
  fileLineRefs: readonly string[],
  verifiedFacts: readonly string[],
  deadEnds: readonly string[],
  openQuestions: readonly string[],
): string[] {
  const parts: string[] = [];
  parts.push(`Files: ${fileLineRefs.join(', ')}`);
  parts.push(`Key points: ${verifiedFacts.join('; ')}`);
  parts.push(`Eliminated: ${deadEnds.join('; ')}`);
  if (openQuestions.length > 0) parts.push(`Open questions — NOT verified: ${openQuestions.join('; ')}`);
  return parts;
}