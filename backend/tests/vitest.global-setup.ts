/**
 * SA4E-459 C2 — vitest globalSetup: warm the shared ONNX model cache ONCE.
 *
 * Runs in the main process before any worker starts. When the model is already
 * cached (the normal dev/CI case) this is a file-exists check. When it is not,
 * the model is downloaded here exactly once, so parallel workers never race to
 * download (and partially write) the same files.
 */
import { isModelCached, resolveSharedModelCache, TEST_EMBEDDING_MODEL } from './shared-model-cache.js';

/** The transformers.js surface used here (library boundary). */
interface TransformersModule {
  env: { cacheDir: string; allowLocalModels: boolean };
  pipeline(task: string, model: string, options: Record<string, unknown>): Promise<unknown>;
}

/**
 * Ensure the default embedding model is present in the shared cache.
 * A download failure is reported and rethrown: a suite that needs the model
 * must not run against a half-written cache.
 */
export default async function setup(): Promise<void> {
  const cacheDir = resolveSharedModelCache();
  if (isModelCached(cacheDir)) return;
  console.warn(`[vitest.global-setup] ${TEST_EMBEDDING_MODEL} missing in ${cacheDir} — downloading once`);
  const mod = (await import('@huggingface/transformers')) as unknown as TransformersModule;
  mod.env.cacheDir = cacheDir;
  mod.env.allowLocalModels = false;
  try {
    await mod.pipeline('feature-extraction', TEST_EMBEDDING_MODEL, { dtype: 'q8', device: 'cpu' });
  } catch (err) {
    console.error(`[vitest.global-setup] model warm-up failed: ${(err as Error).message}`);
    throw err;
  }
}
