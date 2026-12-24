/**
 * SA4E-469 — ONNX cross-encoder scorer (transformers.js, quantized, CPU), same cache dir and
 * loading pattern as OnnxEmbeddingBackend. Never downloads at runtime (offline, AC-C.8): the model
 * must have been fetched by `npm run kb:reranker:fetch`. Absence is reported, not hidden.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import pino from 'pino';
import { loadConfig } from '../../../config/index.js';
import type { RerankScorer } from './models/RerankTypes.js';
const logger = pino({ name: 'kb-reranker' });
/** Structural view of the transformers.js surface used here (library imported lazily). */
interface Tf {
  env: { cacheDir: string; localModelPath: string; allowLocalModels: boolean; allowRemoteModels: boolean };
  AutoTokenizer: { from_pretrained(id: string): Promise<(a: string[], o: object) => object> };
  AutoModelForSequenceClassification: {
    from_pretrained(id: string, o: object): Promise<(i: object) => Promise<{ logits: { data: Float32Array } }>>;
  };
}
/** Weights file the fetch script leaves in the cache (quantized q8). */
const MODEL_FILE = join('onnx', 'model_quantized.onnx');
/** Is the quantized cross-encoder present in the models cache? */
export function isRerankerModelPresent(modelId: string, cacheDir = loadConfig().embeddingCacheDir): boolean {
  return existsSync(join(cacheDir, ...modelId.split('/'), MODEL_FILE));
}
/** Cross-encoder over (query, document) pairs; logits are the relevance scores. */
export class CrossEncoderScorer implements RerankScorer {
  private loading?: Promise<{ tok: (a: string[], o: object) => object; model: (i: object) => Promise<{ logits: { data: Float32Array } }> }>;
  constructor(private readonly modelId: string, private readonly cacheDir = loadConfig().embeddingCacheDir) {}
  /** Score every document against the query (one batched forward pass). */
  async score(query: string, documents: readonly string[]): Promise<number[]> {
    if (documents.length === 0) return [];
    const { tok, model } = await this.load();
    const inputs = tok(documents.map(() => query), { text_pair: [...documents], padding: true, truncation: true });
    const out = await model(inputs);
    return Array.from(out.logits.data);
  }
  private load() {
    this.loading ??= this.init();
    return this.loading;
  }
  private async init() {
    const tf = (await import('@huggingface/transformers')) as unknown as Tf;
    // Offline (AC-C.8): read the files the fetch script cached; never download at runtime.
    tf.env.cacheDir = this.cacheDir;
    tf.env.localModelPath = this.cacheDir;
    tf.env.allowLocalModels = true;
    tf.env.allowRemoteModels = false;
    logger.info({ modelId: this.modelId }, 'Loading ONNX cross-encoder');
    const tok = await tf.AutoTokenizer.from_pretrained(this.modelId);
    const model = await tf.AutoModelForSequenceClassification.from_pretrained(this.modelId, { dtype: 'q8', device: 'cpu' });
    return { tok, model };
  }
}
