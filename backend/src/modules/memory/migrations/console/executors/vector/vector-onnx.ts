/**
 * SA4E-467 / SA4E-479 — the REAL ONNX embedding backend loader (TDD §4.6.5, §9.3), moved from
 * scripts/kb-vector-store/lib/kb-vector-onnx.mjs. Cache-first; refuses the hash fallback when asked.
 */
import pino from 'pino';
import { RefusalError } from './vector-errors.js';

/** Options of the loader. */
export interface OnnxLoaderOptions {
  readonly modelId: string;
  readonly cacheDir: string;
  readonly loggerName: string;
  /** Refuse when the backend degraded to the hash fallback. */
  readonly assertOnnx?: boolean;
}

/** Load the ONNX backend and return `embed(text) => Promise<number[]>`. */
export async function loadOnnxEmbedder(o: OnnxLoaderOptions): Promise<(text: string) => Promise<number[]>> {
  const { OnnxEmbeddingBackend } = await import('../../../../../../engine/parsers/embedding/OnnxEmbeddingBackend.js');
  const backend: any = new OnnxEmbeddingBackend({
    modelId: o.modelId, cacheDir: o.cacheDir, quantized: true, logger: pino({ name: o.loggerName }),
  } as never);
  if (o.assertOnnx && backend.kind !== 'onnx') {
    throw new RefusalError('KB_VECTOR_BACKEND_NOT_ONNX', `the active embedding backend is ${backend.kind} — refusing to write`);
  }
  return (text: string) => backend.generate(text);
}
