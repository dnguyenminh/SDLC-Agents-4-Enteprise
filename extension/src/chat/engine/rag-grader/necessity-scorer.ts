/**
 * SA4E-472 (AC-F.2) — retrieval-necessity score of a question, computed locally from the text.
 * Neutral base = retrieve: only clear negative signals (greeting, local file op, pure coding task)
 * push the score under the threshold, so an unknown question is never blocked (BR-472: fail-open bias).
 */
const NECESSITY_BASE = 0.6; // above the default 0.5 threshold: no signal = retrieve

interface Signal { re: RegExp; delta: number }

/** Positive signals = the answer likely lives in the KB / code base. */
const SIGNALS: readonly Signal[] = [
  { re: /\b(function|class|method|variable|interface|symbol|module|api|endpoint)\b/i, delta: 0.3 },
  { re: /\b(document|documentation|readme|guide|tutorial|example|how to|what is|spec|design)\b/i, delta: 0.3 },
  { re: /^(what|where|when|why|how|which|who)\s/i, delta: 0.2 },
  { re: /^(hi|hello|hey|thanks|thank you|bye)\b/i, delta: -0.5 },
  { re: /\b(read|write|edit|open|create|delete)\s+(the\s+)?(file|folder|directory)\b/i, delta: -0.4 },
  { re: /\b(write|create|implement|refactor|fix|add|remove)\s+(a|an|the)?\s*(function|class|component|test|script)\b/i, delta: -0.5 },
];

/**
 * Score in [0, 1]; the higher, the more the question needs retrieval.
 * @param query the user question (trimmed by the caller)
 */
export function scoreRetrievalNecessity(query: string): number {
  const q = query.trim();
  const sum = SIGNALS.reduce((acc, s) => acc + (s.re.test(q) ? s.delta : 0), NECESSITY_BASE);
  return Math.round(Math.max(0, Math.min(1, sum)) * 100) / 100;
}
