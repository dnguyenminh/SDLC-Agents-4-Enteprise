/**
 * SA4E-459 C2 — the ONE ONNX model cache every vitest worker shares.
 *
 * Root cause of the route/ONNX hook timeouts: `vitest.setup.ts` gives every
 * test file a fresh temp `CODE_INTEL_WORKSPACE`, and `config/index.ts` derives
 * `embeddingCacheDir` from it ⇒ each ONNX-using file found an EMPTY cache and
 * re-downloaded the 129 MB model from Hugging Face (1,344 copies measured in
 * %TEMP%). Under 20+ parallel workers that download blew the 60 s hook budget.
 *
 * The fix pins `TRANSFORMERS_CACHE` to the workspace cache (`.code-intel/models-cache`,
 * the same directory the backend uses), so the model is read, not fetched.
 */
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** The embedding model the backend loads by default (config/index.ts). */
export const TEST_EMBEDDING_MODEL = process.env.CODE_INTEL_EMBEDDING_MODEL
  || 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

/**
 * Resolve the shared cache dir. An explicit `TRANSFORMERS_CACHE` always wins
 * (CI images bake the model elsewhere); otherwise the repo workspace cache.
 * @returns absolute path of the model cache directory
 */
export function resolveSharedModelCache(env: NodeJS.ProcessEnv = process.env): string {
  return env.TRANSFORMERS_CACHE || path.resolve(HERE, '..', '..', '.code-intel', 'models-cache');
}

/**
 * Is the quantized ONNX file of `modelId` already in `cacheDir`?
 * @param cacheDir - the transformers.js cache dir
 * @param modelId - Hugging Face model id (e.g. `Xenova/...`)
 * @returns true when the q8 model file exists
 */
export function isModelCached(cacheDir: string, modelId = TEST_EMBEDDING_MODEL): boolean {
  return fs.existsSync(path.join(cacheDir, modelId, 'onnx', 'model_quantized.onnx'));
}
