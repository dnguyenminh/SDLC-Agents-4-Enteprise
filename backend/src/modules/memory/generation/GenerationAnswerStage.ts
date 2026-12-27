/**
 * GenerationAnswerStage — the ACCEPT path of the pipeline (SA4E-462 +
 * SA4E-463): generation LLM → output guard (AC4.2) → citations → masking
 * (B-19) → audit (ANSWER, CITATION, BLOCK). Audit rows hold counts and codes
 * only; a failed audit write is logged at error level, never swallowed.
 */
import type { Logger } from 'pino';
import type { DatabaseAdapter } from '../../../database/adapters/DatabaseAdapter.js';
import type { GovernedAuditEvent } from '../security/GovernedAuditWriter.js';
import { GovernedAuditWriter } from '../security/GovernedAuditWriter.js';
import { OutputGuard } from '../security/OutputGuard.js';
import type { OutputVerdict } from '../security/models/AntiHack.js';
import { ContentMasker } from '../masking/maskers/ContentMasker.js';
import { PiiDetector } from '../masking/detectors/PiiDetector.js';
import { CredentialDetector } from '../masking/detectors/CredentialDetector.js';
import type { LLMClient } from './LLMClient.js';
import type { LoopOutcome } from './EnoughContextLoop.js';
import type { CitationExtractor } from './CitationExtractor.js';
import type { SelfLearningService } from '../self-learning/SelfLearningService.js';
import type { GenerationMetricsCollector } from './GenerationMetrics.js';
import { buildGenerationMessages } from './PromptBuilder.js';
import { LLM_BUDGETS, GenerationError, type GenerateRequest, type GenerateResponse } from './types.js';

/** B-19 output masking — PII + credentials masked before the answer leaves. */
function maskAnswer(answer: string): string {
  const detections = [...new PiiDetector().detect(answer), ...new CredentialDetector().detect(answer)];
  return new ContentMasker().applyMasking(answer, detections, 'USER', 'INTERNAL', false);
}

function msg(err: unknown): string {
  return err instanceof Error ? err.message.slice(0, 200) : String(err);
}

/** The per-call identity of one answer. */
export interface AnswerCall {
  req: GenerateRequest;
  outcome: LoopOutcome;
  answerId: string;
  projectId: string;
  tokenBudget: number;
  t0: number;
}

export interface AnswerStageDeps {
  db: DatabaseAdapter;
  llm: LLMClient | null;
  citations: CitationExtractor;
  metrics: GenerationMetricsCollector;
  logger: Logger;
  /** SA4E-474: scores cited entries + queues promotion candidates (no-op while the flag is off). */
  selfLearning?: SelfLearningService;
}

export class GenerationAnswerStage {
  private readonly audit: GovernedAuditWriter;
  private readonly guard = new OutputGuard();

  constructor(private readonly deps: AnswerStageDeps) {
    this.audit = new GovernedAuditWriter(deps.db);
  }

  /** Generate, guard, cite, mask and audit one answer. */
  async run(call: AnswerCall): Promise<GenerateResponse> {
    const raw = await this.complete(call);
    const verdict = this.guard.evaluate(raw);
    if (!verdict.allowed) return this.block(call, verdict);
    const validation = this.deps.citations.extractAndValidate(raw, call.outcome.context);
    const persisted = await this.deps.citations.persistCitations(this.deps.db, call.answerId, call.projectId, validation.valid);
    const learnWarnings = await this.learn(validation.valid.map((c) => c.entryId));
    const answer = maskAnswer(validation.cleanedAnswer.trim());
    await this.auditAnswer(call, false, persisted.persisted);
    for (const c of validation.valid) await this.auditCitation(call, c.entryId, c.chunkId ?? null);
    const latencyMs = Date.now() - call.t0;
    this.deps.metrics.record(latencyMs, call.outcome.rounds.length - 1, validation.valid.length, false);
    return {
      success: true, answer, refusal: false, citations: validation.valid,
      warnings: [...validation.warnings, ...persisted.warnings, ...learnWarnings],
      loop_log: call.outcome.log, loopTrace: call.outcome.rounds, answer_id: call.answerId, latencyMs,
    };
  }

  /**
   * SA4E-474: feed the cited entries to the self-learning loop. A failure never fails the answer;
   * it is logged at error level and surfaced as a response warning (not swallowed).
   */
  private async learn(entryIds: number[]): Promise<string[]> {
    if (!this.deps.selfLearning || entryIds.length === 0) return [];
    try {
      await this.deps.selfLearning.run(entryIds);
      return [];
    } catch (err) {
      this.deps.logger.error({ err: msg(err) }, 'self-learning pass failed');
      return [`self-learning skipped: ${msg(err).slice(0, 64)}`];
    }
  }

  /** The generation LLM call — a failure is a loud RAG_GENERATION_FAILED. */
  private async complete(call: AnswerCall): Promise<string> {
    if (!this.deps.llm) throw new GenerationError('LLM_UNAVAILABLE', 'no LLM provider configured');
    const messages = buildGenerationMessages(call.req.query, call.outcome.context, call.tokenBudget);
    try {
      return (await this.deps.llm.complete(messages, LLM_BUDGETS.generation)).content;
    } catch (err) {
      this.deps.metrics.recordLlmError();
      throw new GenerationError('RAG_GENERATION_FAILED', `generation llm failed: ${msg(err)}`);
    }
  }

  /** AC4.2 — an unsafe answer is replaced by a refusal and a BLOCK audit row. */
  private async block(call: AnswerCall, verdict: OutputVerdict): Promise<GenerateResponse> {
    await this.write(call, 'BLOCK', null, null, { VIOLATIONS: verdict.violations.length, VIOLATION_CODES: verdict.violations.join('/') });
    const latencyMs = Date.now() - call.t0;
    this.deps.metrics.record(latencyMs, call.outcome.rounds.length - 1, 0, true);
    return {
      success: false, refusal: true, answer: 'Không đủ dữ liệu',
      refusal_detail: {
        code: 'OUTPUT_BLOCKED', evaluatorScore: call.outcome.finalEvaluation.score,
        message: 'Câu trả lời bị chặn bởi kiểm soát đầu ra (output guard).',
      },
      citations: [], loop_log: call.outcome.log, loopTrace: call.outcome.rounds,
      answer_id: call.answerId, latencyMs,
    };
  }

  /** B-22 audit of the ANSWER — counts/codes only, never raw content (TDD §8.3). */
  async auditAnswer(call: AnswerCall, refused: boolean, citationCount: number): Promise<void> {
    await this.write(call, 'ANSWER', null, null, {
      ANSWER_ID: call.answerId.toUpperCase(), REFUSED: refused, ROUNDS: call.outcome.rounds.length,
      CITATIONS: citationCount, SCORE: call.outcome.finalEvaluation.score,
    });
  }

  /** AC4.8 — one CITATION row per validated citation (entry + chunk + actor). */
  private async auditCitation(call: AnswerCall, entryId: number, chunkId: number | null): Promise<void> {
    await this.write(call, 'CITATION', entryId, chunkId, { ANSWER_ID: call.answerId.toUpperCase() });
  }

  /** AC4.8 — the CONTEXT_BUILD row: how many segments, how many marked untrusted. */
  async auditContextBuild(call: AnswerCall, queryFlagged: boolean): Promise<void> {
    const segments = call.outcome.context;
    await this.write(call, 'CONTEXT_BUILD', null, null, {
      SEGMENTS: segments.length, INJECTION_FLAGGED: segments.filter((s) => s.injection_flagged).length,
      ROUNDS: call.outcome.rounds.length, QUERY_INJECTION_FLAGGED: queryFlagged,
    });
  }

  private async write(
    call: AnswerCall, operation: GovernedAuditEvent['operation'],
    entryId: number | null, chunkId: number | null, details: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.audit.write({
        operation, projectId: call.projectId, scope: 'PROJECT', entryId, chunkId,
        actor: { actor: call.req.actor, actorSource: 'session' },
        sessionId: call.req.sessionId ?? null, details,
      });
    } catch (err) {
      this.deps.logger.error({ err: msg(err), operation }, 'generation audit write failed');
    }
  }
}
