/**
 * GenerationService — the pipeline orchestrator (SA4E-462, TDD §3.3, §6.2).
 * Flow: isolation → cache → assembly → sufficiency gate (TC-303) → bounded
 * loop → generation LLM (60s) → citations → masking (B-19) → audit+metrics.
 */
import type { Logger } from 'pino';
import pino from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { ScopeContext } from '../models.js';
import type { LLMService } from '../llm/LLMService.js';
import { scanForInjection } from '../security/IngressScanner.js';
import { RateLimiter, GENERATE_RATE_LIMIT } from '../security/RateLimiter.js';
import { QUERY_MAX_LENGTH } from '../security/models/AntiHack.js';
import type { EmbeddingSeam } from '../engine/hybrid/HybridSearchService.js';
import { EnoughContextEvaluator } from './EnoughContextEvaluator.js';
import { EnoughContextLoop, type LoopOutcome } from './EnoughContextLoop.js';
import { ContextAssembler } from './ContextAssembler.js';
import { buildRetrievalSeam, buildMemoryFn, rerankByTerms, filterByTerms, type RetrievalSources } from './GenerationSeams.js';
import { CitationExtractor } from './CitationExtractor.js';
import { RefusalHandler } from './RefusalHandler.js';
import { GenerationCache } from './GenerationCache.js';
import { GenerationJobs } from './GenerationJobs.js';
import { GenerationMetricsCollector } from './GenerationMetrics.js';
import { GenerationHealthProbe, type GenerationHealth } from './GenerationHealth.js';
import { LLMClient } from './LLMClient.js'; // thin facade adapter
import { SelfLearningService } from '../self-learning/SelfLearningService.js';
import { GenerationAnswerStage, type AnswerCall } from './GenerationAnswerStage.js';
import {
  clampLoopOptions, DEFAULT_GENERATION_CONFIG, GenerationError,
  type GenerateRequest, type GenerateResponse, type GenerationConfig,
} from './types.js';

export interface GenerationServiceDeps {
  db: DatabaseAdapter;
  llm?: LLMService | null;
  engine?: RetrievalSources['engine']; // engine or lazy provider
  embedder?: EmbeddingSeam | null;
  config?: Partial<GenerationConfig>;
  logger?: Logger;
  /** AC4.9: per project+actor limiter (default 10 burst, 1 per 6 s). */
  rateLimiter?: RateLimiter;
}

export class GenerationService {
  readonly config: GenerationConfig;
  private readonly llm: LLMClient | null;
  private readonly assembler: ContextAssembler;
  private readonly evaluator: EnoughContextEvaluator;
  private readonly loop: EnoughContextLoop;
  private readonly citations = new CitationExtractor();
  private readonly refusals = new RefusalHandler();
  private readonly metrics = new GenerationMetricsCollector();
  private readonly cache: GenerationCache;
  private readonly jobs: GenerationJobs;
  private readonly healthProbe: GenerationHealthProbe;
  private readonly answerStage: GenerationAnswerStage;
  private readonly limiter: RateLimiter;
  private readonly logger: Logger;

  constructor(private readonly deps: GenerationServiceDeps) {
    this.config = { ...DEFAULT_GENERATION_CONFIG, ...deps.config };
    this.logger = deps.logger ?? pino({ level: 'silent' });
    this.llm = deps.llm ? new LLMClient(deps.llm) : null;
    const seam = buildRetrievalSeam(deps, this.config.loopTokenBudget, this.logger);
    this.assembler = new ContextAssembler(seam, this.logger);
    this.evaluator = new EnoughContextEvaluator(this.llm, this.config.evaluatorThreshold);
    this.loop = new EnoughContextLoop({
      evaluator: this.evaluator, assembler: this.assembler, llm: this.llm,
      memoryFn: buildMemoryFn(seam), rerankFn: rerankByTerms, filterFn: filterByTerms,
    });
    this.cache = new GenerationCache(this.config.cacheTtlSeconds);
    this.jobs = new GenerationJobs(deps.db);
    this.healthProbe = new GenerationHealthProbe(deps.db, this.llm, this.config, this.logger);
    this.limiter = deps.rateLimiter ?? new RateLimiter(GENERATE_RATE_LIMIT);
    this.answerStage = new GenerationAnswerStage({ db: deps.db, llm: this.llm, citations: this.citations, metrics: this.metrics, logger: this.logger, selfLearning: new SelfLearningService(deps.db, this.logger) });
  }

  async generate(req: GenerateRequest): Promise<GenerateResponse> {
    const t0 = Date.now();
    const projectId = this.requireProject(req.projectId);
    this.admit(req, projectId);
    const cacheKey = GenerationCache.key(req.query, projectId);
    const cached = this.cache.get(cacheKey);
    if (cached) return { ...(cached as unknown as GenerateResponse), cache_hit: true, latencyMs: Date.now() - t0 };
    // AC4.1: the question is DATA — injection spans are marked, never obeyed.
    const scan = scanForInjection(req.query);
    const safeReq: GenerateRequest = { ...req, query: scan.sanitized };
    const { outcome, tokenBudget } = await this.runLoop(safeReq, projectId);
    const call: AnswerCall = { req: safeReq, outcome, answerId: crypto.randomUUID(), projectId, tokenBudget, t0 };
    await this.answerStage.auditContextBuild(call, scan.flagged);
    if (outcome.terminated !== 'sufficient') return this.refuse(call);
    const response = await this.answerStage.run(call);
    if (response.success) this.cache.set(cacheKey, { ...response });
    return response;
  }

  /** AC4.9 — query-length cap (413) and per project+actor rate limit (429). */
  private admit(req: GenerateRequest, projectId: string): void {
    if (req.query.length > QUERY_MAX_LENGTH) {
      throw new GenerationError('QUERY_TOO_LONG', `query is ${req.query.length} chars, the maximum is ${QUERY_MAX_LENGTH}`);
    }
    const decision = this.limiter.consume(`${projectId}:${req.actor}`);
    if (!decision.allowed) {
      throw new GenerationError('RATE_LIMITED', `too many generation requests, retry in ${Math.ceil(decision.retryAfterMs / 1000)}s`);
    }
  }

  /** Assemble the context and run the bounded enough-context loop. */
  private async runLoop(req: GenerateRequest, projectId: string): Promise<{ outcome: LoopOutcome; tokenBudget: number }> {
    const scopeCtx: ScopeContext = { projectId, userId: req.actor };
    const context = await this.assembler.assemble(req.query, scopeCtx, req.segments);
    const { maxRounds, tokenBudget } = clampLoopOptions(req.options?.loopRounds, undefined);
    const outcome = await this.loop.run(req.query, context, scopeCtx, {
      maxRounds, tokenBudget, enabledActions: ['memory', 'rerank', 'filter', 'rewrite'],
      sessionId: req.sessionId,
    });
    return { outcome, tokenBudget };
  }

  /** The REFUSE path — structured refusal + audit (FR-05). */
  private async refuse(call: AnswerCall): Promise<GenerateResponse> {
    const { outcome, req, t0 } = call;
    const evaluation = outcome.finalEvaluation;
    const body = this.refusals.build({
      terminated: outcome.terminated,
      evaluatorScore: evaluation.score,
      missingInfo: evaluation.missing_info,
      attemptedActions: outcome.attemptedActions,
      roundsExecuted: Math.max(0, outcome.rounds.length - 1),
      loopLog: outcome.log, loopTrace: outcome.rounds, query: req.query,
    }) as unknown as Omit<GenerateResponse, 'latencyMs'>;
    await this.answerStage.auditAnswer(call, true, 0);
    const latencyMs = Date.now() - t0;
    this.metrics.record(latencyMs, outcome.rounds.length - 1, 0, true);
    return { ...body, answer_id: call.answerId, latencyMs };
  }
  /** AC4.6 fail-closed isolation — no project context, no generation. */
  private requireProject(projectId: string | undefined): string {
    if (!projectId || !projectId.trim()) throw new GenerationError('PROJECT_CONTEXT_REQUIRED', 'Thiếu project context');
    return projectId;
  }

  /** OI-07 async job path — 202 payload + in-process background execution. */
  async generateAsync(req: GenerateRequest, ownerSub: string): Promise<{ job_id: string; status_url: string }> {
    this.requireProject(req.projectId);
    return this.jobs.submitAndRun((run) => this.generate(run), req, ownerSub);
  }

  /** Owner-bound job status read (§6.4: 404 unknown, 410 purged). */
  async getJob(id: string, ownerSub: string): Promise<{ status: number; body: Record<string, unknown> }> {
    return this.jobs.readStatus(id, ownerSub);
  }

  /** §8.1 metrics snapshot. */
  getMetrics() {
    return this.metrics.snapshot(this.cache.stats());
  }

  /** §8.2 health — ready|degraded (LLM unreachable / v022 missing / flag off). */
  getHealth(): Promise<GenerationHealth> {
    return this.healthProbe.probe();
  }
}
