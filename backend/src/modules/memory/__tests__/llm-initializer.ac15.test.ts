/**
 * SA4E-460 AC1.5 — the LLM probe NEVER gates the embedding backend.
 *
 * BEFORE the fix (`LLMInitializer`): the embedding service was wired INSIDE
 * the successful branch of the LLM probe — with the LLM server down the KB
 * produced NO vector at all. These tests pin the fixed behaviour down:
 * the embedding backend is wired FIRST and unconditionally.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import pino from 'pino/pino.js';

vi.mock('../llm/llm-config.js', () => ({
  buildLLMConfig: async () => ({
    provider: 'openai-compatible',
    model: 'test-model',
    baseUrl: 'http://127.0.0.1:1/v1',
    temperature: 0,
    maxTokens: 256,
  }),
  modelsProbeUrl: (baseUrl: string) => `${baseUrl}/models`,
  LLM_PROBE_TIMEOUT_MS: 50,
}));

const { initLLMInBackground } = await import('../llm/LLMInitializer.js');
const { EmbeddingService } = await import('../../../engine/parsers/embedding/EmbeddingService.js');

/** The dispatcher double — only the embedding flag matters here. */
function createDispatcher() {
  return {
    setEmbeddingAvailable: vi.fn(),
    isEmbeddingAvailable: vi.fn(() => true),
    setTagAnalyzer: vi.fn(),
    setClassifyService: vi.fn(),
  };
}

/** The task worker double — the embedding service is injected into it. */
function createTaskWorker() {
  return {
    setEmbeddingService: vi.fn(),
    setLlmService: vi.fn(),
    setTagAnalyzer: vi.fn(),
  };
}

/** Wait for the fire-and-forget LLM probe to settle. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 120));
}

describe('SA4E-460 AC1.5 — the LLM down never blocks the embedding backend', () => {
  let fetchSpy: ReturnType<typeof vi.fn>;
  let intervalSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    EmbeddingService.resetForTests();
    fetchSpy = vi.fn().mockRejectedValue(new Error('ECONNREFUSED — the LLM server is down'));
    vi.stubGlobal('fetch', fetchSpy);
    // The retry loop must not keep the test process alive.
    intervalSpy = vi.spyOn(globalThis, 'setInterval').mockImplementation((() => 0) as never);
  });

  afterEach(() => {
    intervalSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it('AC1.5-UT-06: the embedding backend is wired even when the LLM server is down', () => {
    const dispatcher = createDispatcher();
    const taskWorker = createTaskWorker();
    initLLMInBackground(dispatcher as never, taskWorker as never, pino({ name: 'ac15-test' }));
    expect(taskWorker.setEmbeddingService).toHaveBeenCalledTimes(1);
    expect(taskWorker.setEmbeddingService).toHaveBeenCalledWith(EmbeddingService.getInstance());
    expect(dispatcher.setEmbeddingAvailable).toHaveBeenCalledWith(true);
  });

  it('AC1.5-UT-07: the LLM services stay unwired while the LLM server is down', async () => {
    const dispatcher = createDispatcher();
    const taskWorker = createTaskWorker();
    initLLMInBackground(dispatcher as never, taskWorker as never, pino({ name: 'ac15-test' }));
    await settle();
    expect(fetchSpy).toHaveBeenCalled();
    expect(dispatcher.setTagAnalyzer).not.toHaveBeenCalled();
    expect(dispatcher.setClassifyService).not.toHaveBeenCalled();
    expect(taskWorker.setLlmService).not.toHaveBeenCalled();
  });

  it('AC1.5-UT-08: the embedding wiring is idempotent — a retry never un-wires it', () => {
    const dispatcher = createDispatcher();
    const taskWorker = createTaskWorker();
    const logger = pino({ name: 'ac15-test' });
    initLLMInBackground(dispatcher as never, taskWorker as never, logger);
    initLLMInBackground(dispatcher as never, taskWorker as never, logger);
    expect(dispatcher.setEmbeddingAvailable).toHaveBeenCalledTimes(2);
    expect(dispatcher.setEmbeddingAvailable).toHaveBeenLastCalledWith(true);
  });
});
