import { logger } from '../logger';
import { BudgetCalculator } from '../mcp/context-budget';
import { formatSummaryMessage, Summarizer, buildSummarizationPrompt, type CompactionSummary } from './summarizer';
import { chunkTranscript, ingestContextHistory, logIngestOutcome, type ContextChunk } from '../chat/compact/context-recall.js';
import { writeContextHistoryIndex } from '../pi-workflow/session-host/context-history-index.js';

export {
  formatSummaryMessage,
  Summarizer,
  buildSummarizationPrompt,
  sanitizeSummaryField,
  type CompactionSummary,
} from './summarizer';

/** SA4E-445 — LLM provider for high-quality structured compaction (DIP). */
export interface LlmCompactionProvider {
  chat(messages: Array<{ role: string; content: string }>, options?: { maxTokens?: number }): Promise<string>;
}

/** SA4E-445 — LLM summarization tuning. */
const LLM_SUMMARY_MAX_TOKENS = 900;

export const COMPACT_USAGE_THRESHOLD = 0.95;
export const WARN_USAGE_THRESHOLD = 0.85;
export const COMPACT_TARGET_USAGE = 0.70;
export const COMPACTION_TIME_BUDGET_MS = 300;
export const QUALITY_RETENTION_FLOOR = 0.9;
export const RECENT_MESSAGES_KEPT = 2;

export interface SessionMessage {
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  toolName?: string;
}

/**
 * SEC-330-02 — usage unit contract is a FRACTION in [0, 1]
 * (compact ≥ 0.95 / warn ≥ 0.85), NOT the percent scale (95/85) used by
 * `context-budget.ts` / ContextUsageTracker. A percent-scale caller used to
 * hit `compact` on every turn — compaction-trigger abuse / context DoS.
 * Use {@link normalizeUsageToFraction} in the wiring adapter when the only
 * signal available is a percentage.
 */

export type CompactionAction = 'compact' | 'warn' | 'none';

export interface CompactableSession {
  modelId: string;
  contextWindow: number;
  usage: number;
  messages: SessionMessage[];
  summary?: CompactionSummary;
}

export interface CompactionResult {
  session: CompactableSession;
  action: CompactionAction;
  summary?: CompactionSummary;
  tokensSaved: number;
  usageAfter: number;
  latencyMs: number;
  qualityScore: number;
  truncated: boolean;
}

/**
 * SEC-330-02 — percent→fraction normalizer for the wiring adapter.
 * Percent-scale signals (0-100) are divided by 100; anything outside both
 * scales (negative, non-finite) returns 0 so the caller never triggers
 * compaction on garbage input.
 */
export function normalizeUsageToFraction(percent: number | undefined | null): number {
  if (typeof percent !== 'number' || !Number.isFinite(percent) || percent < 0) {
    return 0;
  }
  return percent > 100 ? 1 : percent / 100;
}

import { deriveBudgetSnapshot, type BudgetPolicy } from './parametric-budget';

export class SessionMonitor {
  static shouldCompact(usage: number, compactThreshold: number = COMPACT_USAGE_THRESHOLD): CompactionAction {
    if (typeof usage !== 'number' || !Number.isFinite(usage) || usage < 0) {
      return 'none';
    }
    if (usage > 1) {
      // SEC-330-02: percent-scale misuse — reject compaction (trigger abuse guard)
      logger.warn('shouldCompact: usage > 1 — percent-scale misuse? (contract: fraction in [0,1])', { usage });
      return 'warn';
    }
    if (usage >= compactThreshold) {
      return 'compact';
    }
    const warnThreshold = Math.min(WARN_USAGE_THRESHOLD, compactThreshold * 0.9);
    return usage >= warnThreshold ? 'warn' : 'none';
  }

  /** Resolve parametric compaction trigger ratio from window geometry. */
  static resolveCompactRatio(
    contextWindow: number,
    opts?: { maxTokens?: number; p95DeltaT?: number; policy?: Partial<BudgetPolicy> },
  ): number {
    if (!Number.isFinite(contextWindow) || contextWindow <= 0) return COMPACT_USAGE_THRESHOLD;
    return deriveBudgetSnapshot({
      nCtx: contextWindow,
      maxTokens: opts?.maxTokens,
      p95DeltaT: opts?.p95DeltaT,
      policy: opts?.policy,
    }).compactRatio;
  }
}

export interface SessionCompactorOptions {
  /** SA4E-445 — workspace root for the per-session index file. */
  workspaceRoot?: string;
}

export class SessionCompactor {
  private readonly summarizer = new Summarizer();

  constructor(
    private readonly llm?: LlmCompactionProvider,
    private readonly opts: SessionCompactorOptions = {},
  ) {}

  /** SA4E-445 — set the session id for the next compact call (per-tab). */
  setSessionId(sessionId: string): void {
    this.currentSessionId = sessionId;
  }

  private currentSessionId?: string;

  async compact(session: CompactableSession): Promise<CompactionResult> {
    const started = performance.now();
    const action = SessionMonitor.shouldCompact(session.usage);
    if (action !== 'compact') {
      if (action === 'warn') {
        logger.warn('Session usage warning - approaching compaction threshold', {
          modelId: session.modelId,
          usage: session.usage,
        });
      }
      return SessionCompactor.noopResult(session, action, started);
    }
    try {
      const result = await this.compactNow(session, started);
      await this.ingestCompactedHistory(session, result);
      return result;
    } catch (err) {
      logger.warn('COMPACT_FAIL - truncating session', {
        modelId: session.modelId,
        error: (err as Error).message,
      });
      return SessionCompactor.truncateResult(session, started);
    }
  }

  /**
   * SA4E-445 — ingest the DISCARDED messages into the KB so the model can
   * recall them on demand (context_recall tool). Best-effort: KB failure is
   * logged, never blocks compaction.
   */
  private async ingestCompactedHistory(session: CompactableSession, result: CompactionResult): Promise<void> {
    const sessionId = this.currentSessionId;
    if (!sessionId || !this.opts.workspaceRoot) return;
    // The compacted result keeps only [summary, last N]; everything else is discarded.
    // Ingest the ORIGINAL messages (pre-compact) so recall can pull any of them back.
    const chunks = chunkTranscript(session.messages, 8);
    if (chunks.length === 0) return;
    const results = await ingestContextHistory(sessionId, chunks);
    writeContextHistoryIndex(
      sessionId,
      this.opts.workspaceRoot,
      results.map((r) => ({
        kbId: r.kbId,
        chunkIndex: r.chunkIndex,
        messageCount: chunks[r.chunkIndex]?.messageCount ?? 0,
        chars: chunks[r.chunkIndex]?.text.length ?? 0,
        createdAt: new Date().toISOString(),
        ...(r.error ? { error: r.error } : {}),
      })),
    );
    logIngestOutcome(sessionId, results);
  }

  private async compactNow(session: CompactableSession, started: number): Promise<CompactionResult> {
    const summary = await this.buildSummary(session);
    const originalTokens = SessionCompactor.countTokens(session.messages);
    const kept: SessionMessage[] = [
      formatSummaryMessage(summary),
      ...session.messages.slice(-RECENT_MESSAGES_KEPT),
    ];
    const keptTokens = SessionCompactor.countTokens(kept);
    const usageAfter = SessionCompactor.estimateUsageAfter(session, keptTokens, originalTokens);
    return {
      session: { ...session, messages: kept, summary, usage: usageAfter },
      action: 'compact',
      summary,
      tokensSaved: Math.max(0, originalTokens - keptTokens),
      usageAfter,
      latencyMs: performance.now() - started,
      qualityScore: SessionCompactor.qualityScore(summary, session),
      truncated: false,
    };
  }

  /**
   * SA4E-445 — prefer an LLM-generated structured handoff; fall back to the
   * heuristic summarizer when no LLM is wired or the call fails.
   */
  private async buildSummary(session: CompactableSession): Promise<CompactionSummary> {
    const base = this.summarizer.summarize(session.messages, session.summary);
    if (!this.llm) return base;
    try {
      const prompt = buildSummarizationPrompt(session.messages);
      const raw = await this.llm.chat([{ role: 'user', content: prompt }], { maxTokens: LLM_SUMMARY_MAX_TOKENS });
      const trimmed = (raw ?? '').trim();
      if (trimmed.length > 0) return { ...base, llmSummary: trimmed };
    } catch (err) {
      logger.warn('COMPACT_LLM_FAILED - falling back to heuristic summary', { error: (err as Error).message });
    }
    return base;
  }

  static countTokens(messages: SessionMessage[]): number {
    return messages.reduce((sum, m) => sum + BudgetCalculator.estimateTokens(m.content.length), 0);
  }

  private static estimateUsageAfter(session: CompactableSession, keptTokens: number, originalTokens: number): number {
    if (originalTokens <= 0) {
      return Math.min(session.usage, 1);
    }
    return Math.min(1, Math.max(0, session.usage * (keptTokens / originalTokens)));
  }

  private static qualityScore(summary: CompactionSummary, session: CompactableSession): number {
    const checks: boolean[] = [];
    const hasUser = session.messages.some((m) => m.role === 'user') || !!session.summary?.intent;
    if (hasUser) {
      checks.push(summary.intent.length > 0);
    }
    if (session.messages.some((m) => m.toolName) || (session.summary?.toolsUsed.length ?? 0) > 0) {
      checks.push(summary.toolsUsed.length > 0);
    }
    const hasAssistant = session.messages.some((m) => m.role === 'assistant') || !!session.summary?.lastResponse;
    if (hasAssistant) {
      checks.push(summary.lastResponse.length > 0);
    }
    if (checks.length === 0) {
      return 1;
    }
    return checks.filter(Boolean).length / checks.length;
  }

  private static noopResult(session: CompactableSession, action: CompactionAction, started: number): CompactionResult {
    return {
      session,
      action,
      tokensSaved: 0,
      usageAfter: session.usage,
      latencyMs: performance.now() - started,
      qualityScore: 1,
      truncated: false,
    };
  }

  private static truncateResult(session: CompactableSession, started: number): CompactionResult {
    const kept = session.messages.slice(-RECENT_MESSAGES_KEPT);
    return {
      session: { ...session, messages: kept },
      action: 'compact',
      tokensSaved: 0,
      usageAfter: Math.min(session.usage, 1),
      latencyMs: performance.now() - started,
      qualityScore: 0,
      truncated: true,
    };
  }
}
