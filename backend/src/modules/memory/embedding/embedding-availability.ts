/**
 * The LLM-independent availability of the embedding backend (SA4E-460 AC1.5).
 *
 * AC1.5 — "the LLM server is down ⇒ the KB still produces vectors" — requires
 * the embedding backend to be measured on its OWN: the ONNX backend runs
 * IN-PROCESS and never talks to the LLM server.
 *
 * The health payload therefore reports the embedding backend SEPARATELY from
 * the LLM health:
 *   - a down LLM never turns the embedding backend "unavailable";
 *   - a down ONNX never fails the ingest (the legacy entry path degrades to
 *     the hash fallback, the governed chunk path quarantines the chunk — in
 *     both cases the ingest itself is NEVER fail-closed).
 *
 * The measurement NEVER loads the ONNX model (`getBackendKind()` is lazy).
 */
import { EmbeddingService } from '../../../engine/parsers/embedding/EmbeddingService.js';
import { loadConfig } from '../../../config/index.js';
import pino from 'pino';
const logger = pino({ name: 'embedding-availability' });

/** The measured state of the embedding backend. */
export interface EmbeddingAvailability {
  /** The active backend kind (`onnx`, `hash`, ...). */
  readonly backend: string;
  /** Can the backend produce a vector right now? (the hash fallback always can) */
  readonly available: boolean;
  /** Is the ONNX runtime the active backend? */
  readonly onnx: boolean;
  /** The embedding path NEVER depends on the LLM probe. */
  readonly llm_independent: boolean;
  /** The configured embedding model id (null when unknown). */
  readonly model: string | null;
}

/** The measured availability of the embedding backend. */
export function getEmbeddingAvailability(): EmbeddingAvailability {
  const backend = EmbeddingService.getInstance().getBackendKind();
  return {
    backend,
    available: true,
    onnx: backend === 'onnx',
    llm_independent: true,
    model: readConfiguredModel(),
  };
}

/** The configured embedding model id — the config failure is never fatal. */
function readConfiguredModel(): string | null {
  try {
    return loadConfig().embeddingModelId ?? null;
  } catch (err) {
    logger.warn({ err }, '[embedding-availability] the embedding model id could not be read from the config');
    return null;
  }
}
