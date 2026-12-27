/**
 * SA4E-472 — RetrievalGraderNode: the Self-RAG gate that runs BEFORE the tool loop (location per
 * F7 TDD:106). Decides RETRIEVE / SKIP_RETRIEVE / RETRIEVE_THEN_RETRY from a computed necessity
 * score, drops irrelevant segments, retries with a rewritten query (bounded) and logs every decision.
 * Fail-open (BR-472-10): a grader error or timeout retrieves normally. Flag off = plain retrieval.
 * The existing verification loop, loop guards and budget gate are not touched (BR-472-07).
 */
import { logger } from '../../logger';
import { withTimeout } from '../../pi-agent/async-timeout';
import type { RetrievalResult } from '../../pi-agent/context-retrieval/types';
import type {
  RetrievalDecision, RetrievalDecisionRecord, RetrievalGateConfig, RetryStopReason, SegmentScore,
} from '../../pi-agent/models/RetrievalGate';
import { hashQuery, logDecision, RetrievalGateMetrics } from './rag-grader/decision-log';
import type { IGateSettingsSource } from './rag-grader/gate-settings-source';
import { scoreRetrievalNecessity } from './rag-grader/necessity-scorer';
import { retryWithRewrite, type IRetrievalSource, type QueryRewriteFn } from './rag-grader/retry';
import { averageScore, filterSegments, scoreSegments } from './rag-grader/segment-scorer';

export type { IRetrievalSource, QueryRewriteFn } from './rag-grader/retry';

/** One gate request. */
export interface GateRequest { query: string; topK?: number; sessionId?: string }

/** Gate result: `result` is undefined when retrieval was skipped. */
export interface GatedRetrieval {
  decision: RetrievalDecision;
  result?: RetrievalResult;
  record?: RetrievalDecisionRecord;
}

export interface RetrievalGraderDeps {
  retriever: IRetrievalSource;
  settings: IGateSettingsSource;
  rewrite?: QueryRewriteFn;
  metrics?: RetrievalGateMetrics;
}

export class RetrievalGraderNode {
  readonly metrics: RetrievalGateMetrics;

  constructor(private readonly deps: RetrievalGraderDeps) {
    this.metrics = deps.metrics ?? new RetrievalGateMetrics();
  }

  /** Run the gate for one question. */
  async run(req: GateRequest): Promise<GatedRetrieval> {
    const cfg = await this.deps.settings.get();
    if (!cfg.enabled) return { decision: 'RETRIEVE', result: await this.deps.retriever.retrieve(req.query, req.topK) };
    try {
      return await this.grade(req, cfg);
    } catch (err) {
      return this.failOpen(req, err as Error);
    }
  }

  private async grade(req: GateRequest, cfg: RetrievalGateConfig): Promise<GatedRetrieval> {
    const gateScore = await withTimeout(
      Promise.resolve(scoreRetrievalNecessity(req.query)), cfg.graderTimeoutMs, 'GRADE_TIMEOUT');
    if (gateScore < cfg.retrieveThreshold) {
      return this.finish(req, { decision: 'SKIP_RETRIEVE', gateScore, scores: [], retryCount: 0, stopReason: 'skipped' });
    }
    const first = await this.deps.retriever.retrieve(req.query, req.topK);
    if (isUngradable(first)) { // summary / map-reduce answers carry no per-file segments to score
      return this.finish(req, { decision: 'RETRIEVE', gateScore, scores: [], retryCount: 0, stopReason: 'no_retry', result: first });
    }
    const scores = scoreSegments(req.query, first, cfg.segmentRelevanceThreshold);
    const filtered = filterSegments(first, scores);
    if (averageScore(scores) >= cfg.retrieveThreshold || cfg.maxRetryRounds === 0) {
      return this.finish(req, { decision: 'RETRIEVE', gateScore, scores, retryCount: 0, stopReason: 'no_retry', result: filtered });
    }
    const retry = await retryWithRewrite({
      source: this.deps.retriever, query: req.query, topK: req.topK, cfg, rewrite: this.deps.rewrite,
      best: { result: filtered, scores },
    });
    return this.finish(req, { decision: 'RETRIEVE_THEN_RETRY', gateScore, ...retry });
  }

  /** Grader error/timeout: retrieve normally, unfiltered, and log it (never block). */
  private async failOpen(req: GateRequest, err: Error): Promise<GatedRetrieval> {
    logger.warn('GRADE_ERROR: fail-open to RETRIEVE', { error: err.message, queryHash: hashQuery(req.query) });
    const result = await this.deps.retriever.retrieve(req.query, req.topK);
    const record = this.record(req, {
      decision: 'RETRIEVE', gateScore: 0, scores: [], retryCount: 0, stopReason: 'no_retry', failOpen: true,
      reason: `grader error: ${err.message.slice(0, 80)}`,
    });
    logDecision(record, this.metrics);
    return { decision: 'RETRIEVE', result, record };
  }

  private finish(req: GateRequest, d: Draft): GatedRetrieval {
    const record = this.record(req, { ...d, failOpen: false, reason: describe(d) });
    logDecision(record, this.metrics);
    return { decision: d.decision, result: d.result, record };
  }

  private record(req: GateRequest, d: Omit<Draft, 'result'> & { failOpen: boolean; reason: string }): RetrievalDecisionRecord {
    return {
      decision: d.decision, queryHash: hashQuery(req.query), sessionId: req.sessionId, gateScore: d.gateScore,
      segmentScores: d.scores, retryCount: d.retryCount, stopReason: d.stopReason, failOpen: d.failOpen,
      reason: d.reason, timestamp: new Date().toISOString(),
    };
  }
}

interface Draft {
  decision: RetrievalDecision;
  gateScore: number;
  scores: SegmentScore[];
  retryCount: number;
  stopReason: RetryStopReason;
  result?: RetrievalResult;
}

/** A result without per-file segments (summary tree, map-reduce) cannot be scored: pass it through. */
function isUngradable(r: RetrievalResult): boolean {
  return r.summary !== undefined || r.tier === 'map-reduce';
}

function describe(d: Draft): string {
  const kept = d.scores.filter((s) => s.included).length;
  return `gate=${d.gateScore} segments=${kept}/${d.scores.length} retries=${d.retryCount} stop=${d.stopReason}`;
}
