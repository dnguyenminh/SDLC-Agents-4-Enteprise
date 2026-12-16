/**
 * kb-vector-onnx.mjs — the REAL ONNX embedding backend loader.
 *
 * SA4E-467 (TDD §4.6.5, §9.3). The benchmark, the verifier and the drain all
 * need the SAME backend, and all of them MUST refuse to work with the hash
 * fallback (a hash vector lives in another vector space — gate G-4).
 *
 * The model is loaded CACHE-FIRST from `backend/.code-intel/models-cache`.
 */
import { RefusalError } from './kb-vector-errors.mjs';

/**
 * Load the ONNX backend and return an `embed(text) => Promise<number[]>`.
 *
 * `assertOnnx` — refuse when the backend degraded to the hash fallback.
 */
export async function loadOnnxEmbedder({
  modelId,
  cacheDir,
  loggerName,
  assertOnnx = false,
}) {
  const { OnnxEmbeddingBackend } = await import(
    '../../../src/engine/parsers/embedding/OnnxEmbeddingBackend.ts'
  );
  const pino = (await import('pino')).default;
  const backend = new OnnxEmbeddingBackend({
    modelId,
    cacheDir,
    quantized: true,
    logger: pino({ name: loggerName }),
  });
  if (assertOnnx && backend.kind !== 'onnx') {
    throw new RefusalError('KB_VECTOR_BACKEND_NOT_ONNX',
      `the active embedding backend is ${backend.kind} — refusing to write`);
  }
  return (text) => backend.generate(text);
}
