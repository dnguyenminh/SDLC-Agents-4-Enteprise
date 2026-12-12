/**
 * Shared deterministic test embedder — zero network, zero model, zero cache.
 *
 * WHY this helper exists: buildSnapshotFromIndex() falls back to
 * createEngineEmbedder() when no embedder is injected, which loads the real ONNX
 * MiniLM model (Xenova/paraphrase-multilingual-MiniLM-L12-v2). A cold load takes
 * ~30 s under vitest and blows the default 10 s hookTimeout, so integration
 * suites inject this embedder instead: same EngineEmbedder contract, identical
 * deterministic output, no heavyweight external dependency.
 *
 * The 4-dim float32 heuristic is copied verbatim from the PostgreSQL runtime
 * harness so both suites share ONE implementation and ONE source of truth.
 */

import type { EngineEmbedder } from '../async-embedder.js';
import type { EmbedModelConfig } from '../embedding-pipeline.js';

/** Model key reported by the deterministic embedder (never the real ONNX model id). */
export const TEST_EMBED_MODEL_KEY = 'test-embed';

const MODEL_VERSION = '1.0';
const DIMENSIONS = 4;

/** Deterministic 4-dim float32 vector for the given text (no model, no I/O). */
function embedText(text: string): Buffer {
  const vec = new Float32Array(DIMENSIONS);
  const lower = text.toLowerCase();
  vec[0] = lower.includes('tax') ? 0.9 : 0.1;
  vec[1] = lower.includes('invoice') ? 0.9 : 0.1;
  vec[2] = lower.includes('config') ? 0.9 : 0.1;
  vec[3] = 0.2;
  return Buffer.from(vec.buffer);
}

/** The model config the deterministic embedder reports (matches its 4 dims). */
function testModelConfig(): EmbedModelConfig {
  return {
    modelKey: TEST_EMBED_MODEL_KEY,
    modelVersion: MODEL_VERSION,
    dimensions: DIMENSIONS,
    preprocessingVersion: '1',
    tokenizerVersion: '1',
    chunkerVersion: '1',
  };
}

/** Deterministic 4-dim float32 embedder (zero external network/model dependency). */
export function makeTestEmbedder(): EngineEmbedder {
  return {
    embedFn: async (text: string) => embedText(text),
    resolveModelConfig: () => testModelConfig(),
    probeModelConfig: async () => testModelConfig(),
    toEmbedModel: () => ({ key: TEST_EMBED_MODEL_KEY, version: MODEL_VERSION }),
  };
}
