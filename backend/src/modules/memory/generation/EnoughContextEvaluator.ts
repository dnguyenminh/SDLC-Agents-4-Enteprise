/**
 * EnoughContextEvaluator — sufficiency gate (SA4E-462, TDD §3.4 + §6.2).
 *
 * The heuristic score (0–1, threshold 0.65) is ALWAYS computed — it drives the
 * loop trace, the refusal score and the LLM-less fallback. When an LLM client
 * is available the LLM JSON verdict decides (TDD §6.2: 30s timeout, 1 retry
 * with a stricter JSON instruction, malformed twice / throw → fail-safe
 * `sufficient:false` + `evaluation_failed` — the gate is never bypassed,
 * TC-206/TC-207/TC-303).
 */
import pino from 'pino';
import type { LLMMessage } from '../llm/types.js';
import type { LLMClient } from './LLMClient.js';
import type { RetrievedContextSegment, SufficiencyEvaluation } from './types.js';
import { estimateTokens, LLM_BUDGETS } from './types.js';
import { buildSufficiencyMessages, parseSufficiencyJson } from './PromptBuilder.js';

const logger = pino({ name: 'enough-context-evaluator' });
const STOPWORDS = new Set(['và', 'của', 'các', 'là', 'những', 'gì', 'the', 'a', 'an', 'of', 'what', 'is', 'are']);

/** Extract lowercased key terms (len > 2, no stopwords) from a query. */
export function extractKeyTerms(query: string): string[] {
  const words = (query ?? '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/);
  return [...new Set(words.filter((w) => w.length > 2 && !STOPWORDS.has(w)))];
}

/** TDD §3.4 rule 1 — ≥1 chunk contains key terms of the query (+0.4). */
function keyTermOverlap(terms: string[], segments: readonly RetrievedContextSegment[]): boolean {
  if (terms.length === 0 || segments.length === 0) return false;
  const haystack = segments.map((s) => s.content.toLowerCase()).join('\n');
  return terms.some((term) => haystack.includes(term));
}

/** TDD §3.4 rule 2 — ≥2 chunks from ≥2 distinct entries (+0.3). */
function multiEntryCoverage(segments: readonly RetrievedContextSegment[]): boolean {
  if (segments.length < 2) return false;
  const entries = new Set(segments.map((s) => s.source?.entry_id ?? 'unknown'));
  return entries.size >= 2;
}

/** TDD §3.4 rule 3 — a source file matches the query domain (+0.2). */
function sourceFileMatch(terms: string[], segments: readonly RetrievedContextSegment[]): boolean {
  if (terms.length === 0) return false;
  return segments.some((s) => {
    const file = (s.source?.source_file ?? '').toLowerCase();
    return terms.some((term) => file.includes(term));
  });
}

/** TDD §3.4 rule 4 — average chunk length > 200 chars (+0.1). */
function longEnough(segments: readonly RetrievedContextSegment[]): boolean {
  if (segments.length === 0) return false;
  const avg = segments.reduce((sum, s) => sum + s.content.length, 0) / segments.length;
  return avg > 200;
}

/** The heuristic sufficiency score (TDD §3.4 — bounded 0..1, PBT-checked). */
export function heuristicScore(query: string, segments: readonly RetrievedContextSegment[]): number {
  const terms = extractKeyTerms(query);
  let score = 0;
  if (keyTermOverlap(terms, segments)) score += 0.4;
  if (multiEntryCoverage(segments)) score += 0.3;
  if (sourceFileMatch(terms, segments)) score += 0.2;
  if (longEnough(segments)) score += 0.1;
  return Math.min(1, Math.max(0, score));
}

export class EnoughContextEvaluator {
  constructor(
    private readonly llm: LLMClient | null,
    private readonly threshold = 0.65,
  ) {}

  /**
   * The sufficiency verdict for one context state. The heuristic score is
   * always attached; the LLM verdict (when available) decides sufficiency.
   */
  async evaluate(
    query: string, segments: readonly RetrievedContextSegment[], budgetTokens: number,
  ): Promise<SufficiencyEvaluation> {
    const score = heuristicScore(query, segments);
    if (!this.llm) {
      return {
        sufficient: score >= this.threshold, reason: 'heuristic_threshold',
        missing_info: '', score, tokens_used: 0,
      };
    }
    return this.evaluateWithLlm(query, segments, budgetTokens, score);
  }

  /** LLM verdict path with the §6.2 retry contract (1 strict retry). */
  private async evaluateWithLlm(
    query: string, segments: readonly RetrievedContextSegment[],
    budgetTokens: number, score: number,
  ): Promise<SufficiencyEvaluation> {
    let promptTokens = 0;
    for (let attempt = 0; attempt <= LLM_BUDGETS.sufficiency.maxRetries; attempt++) {
      const messages = buildSufficiencyMessages(query, segments, budgetTokens);
      promptTokens = estimateTokens(messages.map((m) => m.content).join(''));
      const outcome = await this.askVerdict(messages);
      if (outcome === 'llm_failed') break; // LLM failure → fail-safe below (TC-206)
      if (outcome) {
        return {
          sufficient: outcome.verdict.sufficient, reason: outcome.verdict.reason || 'llm_verdict',
          missing_info: outcome.verdict.missing_info, score,
          tokens_used: promptTokens + estimateTokens(outcome.content),
        };
      }
    }
    return {
      sufficient: false, reason: 'evaluation_failed',
      missing_info: 'verdict unavailable', score, tokens_used: promptTokens,
      evaluation_failed: true,
    };
  }
  /** One LLM call: the parsed verdict, null when the reply is malformed (retry), 'llm_failed' when the call threw (logged). */
  private async askVerdict(messages: LLMMessage[]): Promise<{
    verdict: NonNullable<ReturnType<typeof parseSufficiencyJson>>; content: string;
  } | null | 'llm_failed'> {
    try {
      const reply = await this.llm!.complete(messages, LLM_BUDGETS.sufficiency);
      const verdict = parseSufficiencyJson(reply.content);
      return verdict ? { verdict, content: reply.content } : null;
    } catch (err) {
      logger.warn({ err }, 'sufficiency LLM call failed — fail-safe evaluation_failed (TC-206)');
      return 'llm_failed';
    }
  }
}
