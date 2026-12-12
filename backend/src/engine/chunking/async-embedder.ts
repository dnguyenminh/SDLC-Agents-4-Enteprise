/**
 * SA4E-419 / SA4E-415 — Async query & chunk embedder backed by EmbeddingService.
 *
 * Wraps EmbeddingService.getInstance() (real ONNX MiniLM 384-dim with automatic
 * loud HashEmbeddingBackend fallback) and produces Float32 LE Buffers + an
 * EmbedModelConfig that always matches the backend that actually produced the vectors.
 */

import { loadConfig } from '../../config/index.js';
import { EMBEDDING_DIMENSIONS } from '../parsers/embedding/EmbeddingBackend.js';
import { EmbeddingService } from '../parsers/embedding/EmbeddingService.js';
import type { EmbedModelConfig } from './embedding-pipeline.js';

export type AsyncEmbedFn = (text: string) => Buffer | Promise<Buffer>;

export interface EngineEmbedder {
  embedFn: (text: string) => Promise<Buffer>;
  resolveModelConfig: () => EmbedModelConfig;
  probeModelConfig: () => Promise<EmbedModelConfig>;
  toEmbedModel: () => { key: string; version: string };
}

const HASH_MODEL_ID = 'sin-hash-fallback';
const MODEL_VERSION = '1.0';
const PREPROCESSING_VERSION = 'zero-fat-v1';
const TOKENIZER_VERSION = 'unicode61';
const CHUNKER_VERSION = 'ast-v1';

/** Pack a numeric vector into an IEEE 754 Float32 little-endian Buffer. */
export function vectorToFloat32Buffer(vector: readonly number[]): Buffer {
  const buf = Buffer.allocUnsafe(vector.length * 4);
  for (let i = 0; i < vector.length; i++) {
    buf.writeFloatLE(vector[i], i * 4);
  }
  return buf;
}

/** Resolve the active EmbedModelConfig matching EmbeddingService's current backend. */
export function resolveEmbedModelConfig(
  service: EmbeddingService = EmbeddingService.getInstance(),
  modelIdOverride?: string,
): EmbedModelConfig {
  const modelKey = modelIdOverride
    ?? (service.getBackendKind() === 'hash' ? HASH_MODEL_ID : loadConfig().embeddingModelId);
  return {
    modelKey,
    modelVersion: MODEL_VERSION,
    dimensions: EMBEDDING_DIMENSIONS,
    preprocessingVersion: PREPROCESSING_VERSION,
    tokenizerVersion: TOKENIZER_VERSION,
    chunkerVersion: CHUNKER_VERSION,
  };
}

/**
 * Create an async embedder backed by EmbeddingService.
 * Tracks the modelId actually returned by generateEmbeddingDetailed() so index-time
 * embedding_set rows and query-time vectorSearch always agree even after ONNX failover.
 */
export function createEngineEmbedder(
  service: EmbeddingService = EmbeddingService.getInstance(),
): EngineEmbedder {
  let activeModelId: string | undefined;

  const embedFn = async (text: string): Promise<Buffer> => {
    const { vector, modelId } = await service.generateEmbeddingDetailed(text);
    activeModelId = modelId;
    return vectorToFloat32Buffer(vector);
  };

  const resolveModelConfig = (): EmbedModelConfig =>
    resolveEmbedModelConfig(service, activeModelId);

  const probeModelConfig = async (): Promise<EmbedModelConfig> => {
    if (!activeModelId) await embedFn('');
    return resolveModelConfig();
  };

  const toEmbedModel = (): { key: string; version: string } => {
    const cfg = resolveModelConfig();
    return { key: cfg.modelKey, version: cfg.modelVersion };
  };

  return { embedFn, resolveModelConfig, probeModelConfig, toEmbedModel };
}

