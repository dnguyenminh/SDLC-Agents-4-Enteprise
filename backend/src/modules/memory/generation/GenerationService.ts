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
import { GovernedAuditWriter } from '../security/GovernedAuditWriter.js';
import { ContentMasker } from '../masking/maskers/ContentMasker.js';
import { PiiDetector } from '../masking/detectors/PiiDetector.js';
import { CredentialDetector } from '../masking/detectors/CredentialDetector.js';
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
import { buildGenerationMessages } from './PromptBuilder.js';
import {
  clampLoopOptions, DEFAULT_GENERATION_CONFIG, LLM_BUDGETS, GenerationError,
  type GenerateRequest, type GenerateResponse, type GenerationConfig,
} from './types.js';

export interface GenerationServiceDeps {
  db: DatabaseAdapter;
  llm?: LLMService | null;
  engine?: RetrievalSources['engine']; // engine or lazy provider
  embedder?: EmbeddingSeam | null;
  config?: Partial<GenerationConfig>;
  logger?: Logger;
}

/** B-19 output masking — PII + credentials masked before the answer leaves. */
function maskAnswer(answer: string): string {
  const masker = new ContentMasker();
  const detections = [...new PiiDetector().detect(answer), ...new CredentialDetector().detect(answer)];
  return masker.applyMasking(answer, detections, 'USER', 'INTERNAL', false);
}

function msg(err: unknown): string {
  return err instanceof Error ? err.message.slice(0, 200) : String(err);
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
  private readonly audit: GovernedAuditWriter;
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
    this.audit = new GovernedAuditWriter(deps.db);
  }

  async generate(req: GenerateRequest): Promise<GenerateResponse> {
    const t0 = Date.now();
    const projectId = this.requireProject(req.projectId);
    const scopeCtx: ScopeContext = { projectId, userId: req.actor };
    const cacheKey = GenerationCache.key(req.query, projectId);
    const cached = this.cache.get(cacheKey);
    if (cached) return { ...(cached as unknown as GenerateResponse), cache_hit: true, latencyMs: Date.now() - t0 };
    const answerId = crypto.randomUUID();
    const context = await this.assembler.assemble(req.query, scopeCtx, req.segments);
    const { maxRounds, tokenBudget } = clampLoopOptions(req.options?.loopRounds, undefined);
    const outcome = await this.loop.run(req.query, context, scopeCtx, {
      maxRounds, tokenBudget, enabledActions: ['memory', 'rerank', 'filter', 'rewrite'],
      sessionId: req.sessionId,
    });
    if (outcome.terminated !== 'sufficient') {
      return this.refuse(req, outcome, answerId, projectId, t0);
    }
    const response = await this.answer(req, outcome, answerId, projectId, tokenBudget, t0);
    this.cache.set(cacheKey, { ...response });
    return response;
  }

  /** The ACCEPT path — generation LLM → citations → masking → audit. */
  private async answer(
    req: GenerateRequest, outcome: LoopOutcome,
    answerId: string, projectId: string, tokenBudget: number, t0: number,
  ): Promise<GenerateResponse> {
    if (!this.llm) throw new GenerationError('LLM_UNAVAILABLE', 'no LLM provider configured');
    const messages = buildGenerationMessages(req.query, outcome.context, tokenBudget);
    let raw: string;
    try {
      raw = (await this.llm.complete(messages, LLM_BUDGETS.generation)).content;
    } catch (err) {
      this.metrics.recordLlmError();
      throw new GenerationError('RAG_GENERATION_FAILED', `generation llm failed: ${msg(err)}`);
    }
    const validation = this.citations.extractAndValidate(raw, outcome.context);
    const persisted = await this.citations.persistCitations(this.deps.db, answerId, projectId, validation.valid);
    const answer = maskAnswer(validation.cleanedAnswer.trim());
    await this.auditAnswer(req, answerId, projectId, false, outcome, persisted.persisted);
    const latencyMs = Date.now() - t0;
    this.metrics.record(latencyMs, outcome.rounds.length - 1, validation.valid.length, false);
    return {
      success: true, answer, refusal: false, citations: validation.valid,
      warnings: [...validation.warnings, ...persisted.warnings],
      loop_log: outcome.log, loopTrace: outcome.rounds, answer_id: answerId, latencyMs,
    };
  }

  /** The REFUSE path — structured refusal + audit (FR-05). */
  private refuse(
    req: GenerateRequest, outcome: LoopOutcome,
    answerId: string, projectId: string, t0: number,
  ): GenerateResponse {
    const evaluation = outcome.finalEvaluation;
    const body = this.refusals.build({
      terminated: outcome.terminated,
      evaluatorScore: evaluation.score,
      missingInfo: evaluation.missing_info,
      attemptedActions: outcome.attemptedActions,
      roundsExecuted: Math.max(0, outcome.rounds.length - 1),
      loopLog: outcome.log, loopTrace: outcome.rounds, query: req.query,
    }) as unknown as Omit<GenerateResponse, 'latencyMs'>;
    void this.auditAnswer(req, answerId, projectId, true, outcome, 0);
    const latencyMs = Date.now() - t0;
    this.metrics.record(latencyMs, outcome.rounds.length - 1, 0, true);
    return { ...body, answer_id: answerId, latencyMs };
  }

  /** B-22 audit — counts/codes only, never raw content (TDD §8.3). */
  private async auditAnswer(
    req: GenerateRequest, answerId: string, projectId: string,
    refused: boolean, outcome: LoopOutcome, citationCount: number,
  ): Promise<void> {
    try {
      await this.audit.write({
        operation: 'ANSWER', projectId, scope: 'PROJECT',
        actor: { actor: req.actor, actorSource: 'session' },
        sessionId: req.sessionId ?? null,
        details: {
          ANSWER_ID: answerId.toUpperCase(), REFUSED: refused, ROUNDS: outcome.rounds.length,
          CITATIONS: citationCount, SCORE: outcome.finalEvaluation.score,
        },
      });
    } catch (err) {
      this.logger.warn({ err: msg(err) }, 'generation audit write failed (non-fatal)');
    }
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
