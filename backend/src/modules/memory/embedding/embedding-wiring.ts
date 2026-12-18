/**
 * The LLM-independent wiring of the embedding backend (SA4E-460 AC1.5).
 *
 * BEFORE this module the embedding service was wired INSIDE the successful
 * branch of the LLM probe (`LLMInitializer`): with the LLM server down the
 * dispatcher never learned that an embedding backend existed, so the KB
 * produced NO vector at all. That was the AC1.5 defect.
 *
 * The wiring is now a separate, idempotent step that NEVER consults the LLM
 * health: the dispatcher and the task worker know the embedding backend from
 * the first ingest, whatever the LLM server does.
 */
import type { Logger } from 'pino';
import type { MemoryToolDispatcher } from '../dispatchers/index.js';
import type { TaskWorker } from '../task-queue/TaskWorker.js';
import { EmbeddingService } from '../../../engine/parsers/embedding/EmbeddingService.js';
import { getEmbeddingAvailability, type EmbeddingAvailability } from './embedding-availability.js';

/**
 * Wire the embedding backend into the dispatcher and the task worker.
 *
 * Idempotent: the retry loop may call it again — the outcome is the same.
 */
export function wireEmbeddingBackend(
  dispatcher: MemoryToolDispatcher, taskWorker: TaskWorker | null, logger: Logger,
): EmbeddingAvailability {
  try {
    const service = EmbeddingService.getInstance();
    taskWorker?.setEmbeddingService(service);
    dispatcher.setEmbeddingAvailable(true);
    const availability = getEmbeddingAvailability();
    logger.info(
      { backend: availability.backend, onnx: availability.onnx },
      '[Embedding] The embedding backend is wired — the LLM probe never gates it (AC1.5)',
    );
    return availability;
  } catch (err) {
    logger.error({ err }, '[Embedding] The embedding backend could not be wired');
    return getEmbeddingAvailability();
  }
}
