/**
 * fetch-reranker-model.mjs — SA4E-469 downloads the ONNX cross-encoder into the
 * models cache (same dir as the embedding model: loadConfig().embeddingCacheDir,
 * override with TRANSFORMERS_CACHE) and writes the file manifest (sha256) used as evidence.
 * Usage: npm run kb:reranker:fetch
 */
import { env, AutoTokenizer, AutoModelForSequenceClassification } from '@huggingface/transformers';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const modelId = process.env.KB_RERANKER_MODEL || 'onnx-community/bge-reranker-v2-m3-ONNX';
const cacheDir = resolve(process.env.TRANSFORMERS_CACHE || '../.code-intel/models-cache');
env.cacheDir = cacheDir;
env.allowLocalModels = false;
console.log(`[reranker-fetch] model=${modelId} cache=${cacheDir} (q8, cpu)`);
const tokenizer = await AutoTokenizer.from_pretrained(modelId);
const model = await AutoModelForSequenceClassification.from_pretrained(modelId, { dtype: 'q8', device: 'cpu' });
const inputs = tokenizer(['smoke query'], { text_pair: ['smoke document'], padding: true, truncation: true });
const out = await model(inputs);
console.log(`[reranker-fetch] OK — logits dims=${out.logits.dims.join('x')}`);

/** Recursively list files with size + sha256. */
function listFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return listFiles(p);
    return [{ file: relative(cacheDir, p).replaceAll('\\', '/'), bytes: statSync(p).size, sha256: createHash('sha256').update(readFileSync(p)).digest('hex') }];
  });
}
// One manifest for every fetched model (sha256 of each file) — evidence of exactly what is in the cache.
const manifestPath = resolve('../documents/SA4E-469/evidence/model-manifest.json');
mkdirSync(resolve(manifestPath, '..'), { recursive: true });
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : { models: {} };
manifest.models = { ...(manifest.models ?? {}), [modelId]: { fetchedAt: new Date().toISOString(), files: listFiles(join(cacheDir, ...modelId.split('/'))) } };
delete manifest.modelId; delete manifest.files; delete manifest.fetchedAt;
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log(`[reranker-fetch] manifest -> ${manifestPath}`);