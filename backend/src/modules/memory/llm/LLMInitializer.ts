/**
 * LLMInitializer — fire-and-forget LLM service setup for MemoryModule.
 * SRP: config resolution lives in llm-config.ts; this file owns the wiring
 * of the created LLMService into dispatcher/TaskWorker + the retry loop.
 *
 * SA4E-460 AC1.5: the EMBEDDING backend is NOT part of this file any more —
 * it is wired before the LLM probe and never gated by the LLM health
 * (`wireEmbeddingBackend`).
 */
import type { Logger } from 'pino';
import { LLMService } from './LLMService.js';
import { describeError, isConnectivityFailure } from './llm-error.js';
import { TagAnalyzerService } from './analyzer.js';
import { ClassifyService } from './classify-service.js';
import type { MemoryToolDispatcher } from '../dispatchers/index.js';
import type { TaskWorker } from '../task-queue/TaskWorker.js';
import { buildLLMConfig, modelsProbeUrl, LLM_PROBE_TIMEOUT_MS } from './llm-config.js';
import { bus, Events } from '../../../shared/EventBus.js';
import { wireEmbeddingBackend } from '../embedding/embedding-wiring.js';

/** Retry interval in ms (60s). */
const RETRY_INTERVAL_MS = 60_000;

/**
 * Attempt LLM health check and wire TagAnalyzer + ClassifyService.
 * Fire-and-forget — never blocks module startup. Errors are silently logged.
 * If init fails, retries every 60s until LLM becomes available.
 *
 * @param dispatcher - MemoryToolDispatcher to wire services into
 * @param taskWorker - TaskWorker to wire TagAnalyzer into
 * @param logger - Module logger
 */
export function initLLMInBackground(
  dispatcher: MemoryToolDispatcher,
  taskWorker: TaskWorker | null,
  logger: Logger,
): void {
  // AC1.5: the embedding backend is wired FIRST and unconditionally — the
  // KB produces vectors even when the LLM server is down.
  wireEmbeddingBackend(dispatcher, taskWorker, logger);
  startLlmProbe(dispatcher, taskWorker, logger);
}

/** The first LLM probe + the periodic retry until the server answers. */
function startLlmProbe(
  dispatcher: MemoryToolDispatcher, taskWorker: TaskWorker | null, logger: Logger,
): void {
  const doInit = () => runLlmInit(dispatcher, taskWorker, logger);
  doInit().then(success => {
    if (success) return;
    logger.info('[LLMInitializer] Scheduling periodic LLM health check (every 60s)');
    scheduleRetry(doInit, logger);
  });
}

/** One LLM initialization attempt — a failure is a retry, never a crash. */
async function runLlmInit(
  dispatcher: MemoryToolDispatcher, taskWorker: TaskWorker | null, logger: Logger,
): Promise<boolean> {
  try {
    const llmConfig = await buildLLMConfig();
    logger.info({ provider: llmConfig.provider, model: llmConfig.model }, '[LLMInitializer] Resolved LLM config');
    if (!await probeLlm(llmConfig, logger)) return false;
    const llmService = wireLlmServices(dispatcher, taskWorker, logger, llmConfig);
    await wireCodeEnrichment(taskWorker, llmService, logger);
    bus.emit<{ llmService: LLMService }>(Events.LLM_SERVICE_READY, { llmService });
    return true;
  } catch (err) {
    logInitFailure(err, logger);
    return false;
  }
}

/** Probe the LLM server — a failure is a retry, never a crash. */
async function probeLlm(
  llmConfig: Awaited<ReturnType<typeof buildLLMConfig>>, logger: Logger,
): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LLM_PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(modelsProbeUrl(llmConfig.baseUrl), { signal: controller.signal });
    if (response.ok) return true;
    logger.info({ provider: llmConfig.provider }, '[LLMInitializer] TagAnalyzer LLM not reachable — will retry in 60s');
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

/** Wire the LLM-backed services into the dispatcher and the task worker. */
function wireLlmServices(
  dispatcher: MemoryToolDispatcher, taskWorker: TaskWorker | null, logger: Logger,
  llmConfig: Awaited<ReturnType<typeof buildLLMConfig>>,
): LLMService {
  const llmService = new LLMService(llmConfig);
  taskWorker?.setLlmService(llmService);
  dispatcher.setLlmService(llmService);
  const tagAnalyzer = new TagAnalyzerService(llmService, logger);
  dispatcher.setTagAnalyzer(tagAnalyzer);
  taskWorker?.setTagAnalyzer(tagAnalyzer);
  logger.info({ provider: llmConfig.provider, model: llmConfig.model }, 'TagAnalyzerService initialized');
  const classifyService = new ClassifyService(llmService);
  dispatcher.setClassifyService(classifyService);
  logger.info('ClassifyService initialized — Smart KB Ingest enabled');
  return llmService;
}

/** SA4E-107: wire the code enrichment handler (non-fatal when it fails). */
async function wireCodeEnrichment(
  taskWorker: TaskWorker | null, llmService: LLMService, logger: Logger,
): Promise<void> {
  try {
    const { CodeEnrichmentHandler } = await import('../../../engine/enrichment/CodeEnrichmentHandler.js');
    const { getDbAdapter } = await import('../../../admin/db/core.js');
    const handler = new CodeEnrichmentHandler(getDbAdapter(), llmService, logger);
    taskWorker?.setCodeEnrichmentHandler(handler);
    logger.info('CodeEnrichmentHandler initialized — LLM code enrichment enabled');
  } catch (err) {
    logger.warn({ err }, '[LLMInitializer] CodeEnrichmentHandler init failed (non-fatal)');
  }
}

/** The periodic retry — it stops as soon as the LLM server answers. */
function scheduleRetry(doInit: () => Promise<boolean>, logger: Logger): void {
  const timer = setInterval(async () => {
    logger.debug('[LLMInitializer] Retrying LLM connection...');
    const ok = await doInit();
    if (ok) {
      clearInterval(timer);
      logger.info('[LLMInitializer] LLM connected after retry — periodic check stopped');
    }
  }, RETRY_INTERVAL_MS);
}

/** An unreachable LLM server is EXPECTED — it is a warn, not an error. */
function logInitFailure(err: unknown, logger: Logger): void {
  const detail = describeError(err);
  if (isConnectivityFailure(err)) {
    logger.warn({ detail }, '[LLMInitializer] LLM server unreachable — will retry in 60s');
  } else {
    logger.error({ detail, err }, '[LLMInitializer] LLM initialization FAILED — will retry in 60s');
  }
}
