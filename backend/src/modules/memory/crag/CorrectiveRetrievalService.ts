/**
 * SA4E-470 — corrective retrieval: evaluate the KB semantic result, rewrite the query (bounded by rounds
 * and token budget), then walk the fallback chain. Below the threshold after everything: the label
 * "không đủ dữ liệu" with the sources tried and a concrete reason, never a guess (AC-D.6).
 * KB hits keep the CompositeScorer order (their score is the composite-scored RRF score = tie-breaker, AC-D.7);
 * fallback hits follow the KB hits. Logs carry step/origin/score/tokens only (no query text).
 */
import pino from 'pino';
import { TokenBudgetManager } from '../../../engine/context/token-budget-manager.js';
import { evaluateRetrieval } from './RetrievalEvaluator.js';
import type { QueryRewriter } from './QueryRewriter.js';
import {
  CRAG_INSUFFICIENT_LABEL,
  type CragItem, type CragOrigin, type CragOutcome, type CragSettings, type CragTraceEntry, type FallbackLink,
} from './models/CragTypes.js';
const logger = pino({ name: 'kb-crag' });
/** Collaborators of one run. */
export interface CragDeps {
  /** KB semantic retrieval (already masked + scope-filtered). */
  readonly retrieve: (query: string) => Promise<CragItem[]>;
  readonly rewriter: QueryRewriter;
  readonly fallbacks: readonly FallbackLink[];
}
/** Merge by id keeping the best score; KB hits first, then others, each by score desc. */
export function mergeItems(a: readonly CragItem[], b: readonly CragItem[]): CragItem[] {
  const best = new Map<string, CragItem>();
  for (const i of [...a, ...b]) if ((best.get(i.id)?.score ?? -Infinity) < i.score) best.set(i.id, i);
  const rank = (i: CragItem) => (i.origin === 'kb_semantic' ? 0 : 1);
  return [...best.values()].sort((x, y) => rank(x) - rank(y) || y.score - x.score);
}
/** Mutable state of one run. */
interface Run { items: CragItem[]; trace: CragTraceEntry[]; tried: CragOrigin[]; tokens: number; rewrites: number; best: number }
function record(run: Run, e: Omit<CragTraceEntry, 'step'>): void {
  run.trace.push({ step: run.trace.length + 1, ...e });
  if (!run.tried.includes(e.origin)) run.tried.push(e.origin);
  run.best = Math.max(run.best, e.score);
  logger.info({ ...e, step: run.trace.length }, '[kb-crag] step');
}
function done(run: Run, status: 'ok' | 'insufficient', score: number, reason?: string): CragOutcome {
  const base = { trace: run.trace, sourcesTried: run.tried, tokensUsed: run.tokens, rewrites: run.rewrites };
  if (status === 'ok') return { status, items: run.items, score, ...base };
  return { status, items: [], score: run.best, ...base, reason, label: CRAG_INSUFFICIENT_LABEL };
}
/** Concrete reason (AC-D.3): what was tried and the best score against the threshold. */
function explain(run: Run, s: CragSettings): string {
  const steps = run.trace.map((t) => `${t.stage}:${t.origin}=${t.hits} hit(s) score ${t.score.toFixed(2)}`).join('; ');
  return `best score ${run.best.toFixed(2)} < threshold ${s.threshold}; ${steps}`;
}
export class CorrectiveRetrievalService {
  constructor(private readonly deps: CragDeps, private readonly settings: CragSettings) {}
  /** Run the corrective pipeline for one query. */
  async run(query: string): Promise<CragOutcome> {
    const run: Run = { items: [], trace: [], tried: [], tokens: 0, rewrites: 0, best: 0 };
    const first = await this.primary(query, run);
    if (first) return first;
    const rewritten = await this.rewriteRounds(query, run);
    if (rewritten) return rewritten;
    const fallback = await this.fallbackChain(query, run);
    return fallback ?? done(run, 'insufficient', run.best, explain(run, this.settings));
  }
  private async primary(query: string, run: Run): Promise<CragOutcome | null> {
    run.items = await this.deps.retrieve(query);
    const ev = evaluateRetrieval(query, run.items, this.settings.threshold);
    record(run, { stage: 'primary', origin: 'kb_semantic', hits: run.items.length, score: ev.score, accepted: ev.sufficient, tokens: 0 });
    return ev.sufficient ? done(run, 'ok', ev.score) : null;
  }
  private async rewriteRounds(query: string, run: Run): Promise<CragOutcome | null> {
    const budget = new TokenBudgetManager(this.settings.tokenBudget);
    let current = evaluateRetrieval(query, run.items, this.settings.threshold);
    for (let round = 1; round <= this.settings.maxRounds; round++) {
      const rw = await this.rewriteOnce(query, current.missingTerms, budget, run);
      if (!rw) return null;
      const more = await this.deps.retrieve(rw.query);
      run.items = mergeItems(run.items, more);
      // The rewrite states the same intent in KB wording: judge the merged result against it.
      current = evaluateRetrieval(rw.query, run.items, this.settings.threshold);
      record(run, { stage: 'rewrite', origin: 'kb_semantic', hits: more.length, score: current.score, accepted: current.sufficient, tokens: rw.tokens });
      if (current.sufficient) return done(run, 'ok', current.score);
    }
    if (this.settings.maxRounds > 0) logger.warn({ maxRounds: this.settings.maxRounds }, '[kb-crag] rewrite stopped: max rounds reached');
    return null;
  }
  /** One bounded rewrite; null = stop rewriting (no LLM / budget / nothing new / LLM error, logged). */
  private async rewriteOnce(query: string, missing: readonly string[], budget: TokenBudgetManager, run: Run) {
    try {
      const rw = await this.deps.rewriter.rewrite(query, missing, budget);
      if (rw) run.tokens += rw.tokens;
      run.rewrites += rw ? 1 : 0;
      return rw && rw.query ? rw : null;
    } catch (err) {
      logger.error({ err: err instanceof Error ? err.message : String(err) }, '[kb-crag] rewrite failed, moving to the fallback chain');
      return null;
    }
  }
  private async fallbackChain(query: string, run: Run): Promise<CragOutcome | null> {
    for (const link of this.deps.fallbacks) {
      const found = await this.tryLink(link, query, run);
      if (!found) continue;
      run.items = mergeItems(run.items, found);
      const ev = evaluateRetrieval(query, run.items, this.settings.threshold);
      record(run, { stage: 'fallback', origin: link.name, hits: found.length, score: ev.score, accepted: ev.sufficient, tokens: 0 });
      if (ev.sufficient) return done(run, 'ok', ev.score);
    }
    return null;
  }
  /** A failing link is logged, traced as 0 hits and skipped (the chain continues). */
  private async tryLink(link: FallbackLink, query: string, run: Run): Promise<CragItem[] | null> {
    try {
      const found = await link.run(query);
      if (found.length > 0) return found;
      record(run, { stage: 'fallback', origin: link.name, hits: 0, score: 0, accepted: false, tokens: 0 });
    } catch (err) {
      logger.error({ origin: link.name, err: err instanceof Error ? err.message : String(err) }, '[kb-crag] fallback link failed');
      record(run, { stage: 'fallback', origin: link.name, hits: 0, score: 0, accepted: false, tokens: 0 });
    }
    return null;
  }
}
