/**
 * The cheap-model runner the judge uses (SA4E-445 B1).
 *
 * TokenEconomizer reaches its judge through a `runner` callable; this is the
 * TypeScript equivalent. It is deliberately a ONE-SHOT, non-streaming-to-the-
 * user call: the guard asks a small question, gets a small JSON answer, and
 * the cost is charged to the ledger. The judge NEVER runs inside the agent's
 * own turn — it is a side call made by the extension.
 *
 * The runner is built on the same `MutableModels` the session already uses, so
 * it inherits the session's provider, credentials and price table. When no
 * model can be resolved the runner is simply not created and the guard falls
 * back to its FREE heuristic path.
 */
import type { Api, Model } from '@earendil-works/pi-ai';
import { logger } from '../../logger.js';
import { effectiveTokens, resolvePricing } from './pricing.js';
import type { JudgeRunner } from './models.js';

/** The part of the pi-ai models collection the judge needs. */
export interface JudgeModels {
  streamSimple(
    model: Model<Api>,
    context: unknown,
    options?: unknown,
  ): { result(): Promise<unknown> };
}

/** Options of the judge runner. */
export interface JudgeRunnerOptions {
  /** Ceiling for the judge's answer (a JSON verdict is a few dozen tokens). */
  maxTokens?: number;
  /** Wall-clock ceiling for the side call. */
  timeoutMs?: number;
}

/** Default answer ceiling of the judge. */
export const JUDGE_MAX_TOKENS = 256;

/** Default wall-clock ceiling of the judge side call. */
export const JUDGE_TIMEOUT_MS = 20_000;

/** Reads the text of an assistant message. */
function textOf(message: { content?: Array<{ type: string; text?: string }> }): string {
  if (!Array.isArray(message?.content)) return '';
  return message.content.filter((c) => c?.type === 'text').map((c) => c.text ?? '').join('');
}

/** The effective-token cost of the judge's own call. */
function costOf(message: { usage?: unknown; model?: string } | undefined, model: Model<Api>): number {
  const usage = message?.usage as {
    input?: number; output?: number; cacheRead?: number; cacheWrite?: number; totalTokens?: number;
  } | undefined;
  if (!usage) return 0;
  const pricing = resolvePricing(message?.model || model.id, model.cost);
  return effectiveTokens(
    {
      input: usage.input || 0,
      output: usage.output || 0,
      cacheRead: usage.cacheRead || 0,
      cacheWrite: usage.cacheWrite || 0,
      totalTokens: usage.totalTokens || 0,
    },
    pricing.weights,
  );
}

/** Builds a one-shot judge runner on the session's own model runtime. */
export function createJudgeRunner(
  models: JudgeModels | undefined,
  model: Model<Api> | undefined,
  options: JudgeRunnerOptions = {},
): JudgeRunner | undefined {
  if (!models || !model) return undefined;
  const maxTokens = options.maxTokens ?? JUDGE_MAX_TOKENS;
  const timeoutMs = options.timeoutMs ?? JUDGE_TIMEOUT_MS;
  return async (prompt: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const stream = models.streamSimple(
        model as never,
        { messages: [{ role: 'user', content: prompt }] } as never,
        { maxTokens, temperature: 0, signal: controller.signal } as never,
      );
      const final = await stream.result();
      return { raw: textOf(final as never), tokens: costOf(final as never, model) };
    } finally {
      clearTimeout(timer);
    }
  };
}

/** Wraps a runner so every failure is swallowed and reported as an empty answer. */
export function safeJudgeRunner(runner: JudgeRunner | undefined): JudgeRunner | undefined {
  if (!runner) return undefined;
  return async (prompt: string) => {
    try {
      return await runner(prompt);
    } catch (err) {
      logger.warn('ECONOMIZER_JUDGE_CALL_FAILED', { error: err instanceof Error ? err.message : String(err) });
      return { raw: '', tokens: 0 };
    }
  };
}
