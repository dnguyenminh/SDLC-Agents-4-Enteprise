/**
 * LLMClient — THIN adapter over the shipped LLMService facade (SA4E-462,
 * TDD §2.2 "LLMClient = Reuse pattern từ enrichment" + §6.2 "all calls via
 * LLMService"). NO new provider client is implemented here: the adapter adds
 * only the per-call timeout/retry budget (TDD §6.4) and the error-code mapping
 * (TDD §3.7). Streaming emits the completed answer in SSE-sized chunks — the
 * LLMService facade has no native token stream (documented deviation).
 */
import pino from 'pino';
import type { LLMService } from '../llm/LLMService.js';
import type { LLMMessage, LLMResponse } from '../llm/types.js';
import { ErrorClassifier } from '../llm/error-classifier.js';
import { GenerationError } from './types.js';

const logger = pino({ name: 'llm-client' });
/** Per-call budget (TDD §6.4). */
export interface LlmCallBudget {
  timeoutMs: number;
  maxRetries: number;
}

export type LlmComplete = (messages: LLMMessage[], budget: LlmCallBudget) => Promise<LLMResponse>;

/** Race one promise against the call timeout → GENERATION_TIMEOUT (504). */
async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, op: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(
      new GenerationError('GENERATION_TIMEOUT', `${op} exceeded ${timeoutMs}ms`),
    ), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export class LLMClient {
  constructor(private readonly service: LLMService) {}

  /**
   * One completion with the §6.4 budget: timeout races every attempt; only
   * transient/connectivity failures retry (TDD §6.4); exhaustion maps onto
   * LLM_UNAVAILABLE (503, TC-205) and auth/context errors surface immediately.
   */
  async complete(messages: LLMMessage[], budget: LlmCallBudget): Promise<LLMResponse> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= budget.maxRetries; attempt++) {
      try {
        return await withTimeout(this.service.complete(messages), budget.timeoutMs, 'llm_call');
      } catch (err) {
        lastError = err;
        if (err instanceof GenerationError) throw err;
        const kind = ErrorClassifier.classify(err);
        if (kind !== 'transient' && kind !== 'connectivity') throw this.mapError(err);
      }
    }
    throw this.mapError(lastError);
  }

  /**
   * FR-07 SSE streaming: complete via LLMService, then emit the answer in
   * chunks through `onChunk`. (Deviation note: LLMService has no native token
   * stream — the SSE framing contract is preserved, chunking is synthetic.)
   */
  async streamChunks(
    messages: LLMMessage[], budget: LlmCallBudget, onChunk: (text: string) => void,
    chunkChars = 64,
  ): Promise<string> {
    const response = await this.complete(messages, budget);
    for (let i = 0; i < response.content.length; i += chunkChars) {
      onChunk(response.content.slice(i, i + chunkChars));
    }
    return response.content;
  }

  async isAvailable(): Promise<boolean> {
    try {
      return await this.service.isAvailable();
    } catch (err) {
      logger.warn({ err }, 'LLMClient.isAvailable: availability probe failed — reporting unavailable');
      return false;
    }
  }

  /** Map a provider failure onto the §3.7 error codes. */
  private mapError(err: unknown): GenerationError {
    if (err instanceof GenerationError) return err;
    const kind = ErrorClassifier.classify(err);
    if (kind === 'context_length' || kind === 'auth' || kind === 'not_found') {
      return new GenerationError('LLM_UNAVAILABLE', `LLM rejected the call (${kind})`);
    }
    return new GenerationError('LLM_UNAVAILABLE', 'LLM provider unavailable after retries');
  }
}
