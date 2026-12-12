/**
 * SA4E-445 PHẦN 9 (CC4) — the HEURISTIC digest (the fail-open path).
 *
 * The LLM digest is the primary source; this module is what runs when no LLM
 * is reachable (no provider, timeout, error, empty reply). It must be
 * STRICTLY BETTER than the old `thinking.trim().slice(0, 200)`, which took
 * the opening PREAMBLE and cut a line in half.
 *
 * THE HEURISTIC:
 *   1. the thinking is split into SENTENCES (never cut mid-sentence);
 *   2. every sentence is SCORED — a `file:line` citation or a defect keyword
 *      raises the score, intent chatter ("Let me…") and code fragments lower
 *      it (the R1 defect: the Temp-KB "verified facts" were raw code);
 *   3. the best sentences are selected and returned IN THEIR ORIGINAL ORDER.
 *
 * The `context` section of the heuristic carries the CITATIONS of the
 * thinking — the places the worker reasoned about. Those are the facts a
 * next turn must not lose.
 */
import { emptySummary, type CompactionSummary } from './models/compaction-summary.js';
import { emptySections } from './models/compaction-sections.js';

/** The minimum length of a sentence worth keeping. */
const MIN_SENTENCE_CHARS = 40;
/** The maximum length of a kept sentence (a sentence is never cut). */
const MAX_SENTENCE_CHARS = 240;
/** The maximum number of sentences per section. */
const MAX_ITEMS = 6;

/** The defect vocabulary (a conclusion smells like one of these). */
const DEFECT_WORDS = [
  'bug', 'defect', 'risk', 'missing', 'no test', 'untested', 'coverage gap',
  'timeout', 'flaky', 'flakiness', 'race condition', 'leak', 'crash', 'regression',
  'incorrect', 'wrong', 'fails', 'failure', 'unhandled', 'swallowed', 'silently',
  'deadlock', 'infinite', 'stale', 'edge case', 'root cause', 'symptom',
  'dangerous', 'unsafe', 'assertion', 'assert',
];

/** The intent chatter of a model that has not concluded anything yet. */
const CHATTER_RE = /^(?:let me|i'?ll|i will|i'?m going to|now i|first,?\s+i|next,?\s+i|okay,?\s|alright,?\s|so,?\s)/i;

/**
 * A `file:line` citation — the NON-global regex.
 *
 * SA4E-445 PHẦN 11 (EE6) — THE STATEFUL `test()`:
 *   `RegExp.prototype.test` with the `/g` flag keeps `lastIndex` between the
 *   calls, so the SECOND sentence with a citation was scored as "no citation"
 *   (the regex started in the middle of the string). The scoring regex must
 *   NOT be global; only `matchAll` needs the global flag.
 *
 * SA4E-445 Vòng 6.2.1: the path part is BOUNDED (`{1,260}`) — the class
 * contains `.`, so an UNBOUNDED `+` lets the engine swallow the dots and then
 * backtrack character by character at EVERY start position ⇒ O(n²) on a text
 * that holds no dot at all (a 40.000-char thinking ⇒ ~1,73 s per scan). The
 * bound keeps the scan linear while preserving the semantics (the differential
 * check over 53 MB of real workspace text found ZERO divergence in the
 * citations detected). The GLOBAL twin below is built from this source ⇒ it
 * inherits the same bound.
 */
const CITATION_TEST_RE = /([\w.@/-]{1,260}\.(?:tsx?|jsx?|mjs|cjs|py|go|java|rb|cs|sql|ya?ml|sh)):(\d+)/;

/** A `file:line` citation — the GLOBAL regex (the `matchAll` of the thinking). */
const CITATION_RE = new RegExp(CITATION_TEST_RE.source, 'g');

/** A fragment that is really CODE (the R1 defect — raw code as a "fact"). */
function looksLikeCode(sentence: string): boolean {
  if (/=>|function\s|const\s|let\s|import\s|export\s|class\s|return\s|;\s*$/.test(sentence)) return true;
  const symbols = (sentence.match(/[{}()[\];=<>]/g) ?? []).length;
  return symbols > 3 && symbols / Math.max(sentence.length, 1) > 0.08;
}

/** Split the thinking into sentences (never cut in the middle of one). */
export function splitSentences(thinking: string): string[] {
  return (thinking ?? '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= MIN_SENTENCE_CHARS && s.length <= MAX_SENTENCE_CHARS);
}

/** The score of one sentence (higher = more conclusion-like). */
function scoreOf(sentence: string): number {
  if (CHATTER_RE.test(sentence)) return -10;
  if (looksLikeCode(sentence)) return -10;
  let score = 0;
  if (CITATION_TEST_RE.test(sentence)) score += 3;
  const lower = sentence.toLowerCase();
  for (const word of DEFECT_WORDS) if (lower.includes(word)) score += 2;
  return score;
}

/** The `context` of the heuristic — the citations of the thinking. */
function citationsOf(thinking: string): string[] {
  const out = new Set<string>();
  for (const m of (thinking ?? '').matchAll(CITATION_RE)) out.add(`${m[1]}:${m[2]}`);
  return [...out].slice(0, MAX_ITEMS);
}

/**
 * The heuristic digest (the fail-open path).
 *
 * SA4E-445 Vòng 6.2.2 (HM6): the digest carries the SEVEN sections too —
 * the heuristic fills `decisions` + `importantContext` and leaves the other
 * buckets empty (MISSING ≠ 0: a bucket the heuristic could not measure is
 * empty, never a fabricated zero).
 *
 * @returns The digest — `source: 'heuristic'` — or an empty digest when the
 * thinking holds no conclusion-like sentence at all.
 */
export function heuristicSummary(thinking: string): CompactionSummary {
  const sentences = splitSentences(thinking ?? '');
  const ranked = sentences
    .map((text, index) => ({ text, index, score: scoreOf(text) }))
    .filter((s) => s.score > 0)
    .sort((a, b) => (b.score - a.score) || (b.index - a.index))
    .slice(0, MAX_ITEMS)
    .sort((a, b) => a.index - b.index);
  const decisions = ranked.map((s) => s.text);
  const context = citationsOf(thinking ?? '');
  if (!decisions.length && !context.length) return emptySummary('none');
  return {
    decisions, context, source: 'heuristic',
    sections: { ...emptySections(), decisions, importantContext: context },
  };
}
