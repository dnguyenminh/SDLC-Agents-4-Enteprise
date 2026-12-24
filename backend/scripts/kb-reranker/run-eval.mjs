/**
 * run-eval.mjs — SA4E-469 `npm run kb:reranker:eval`: offline NDCG@10 / recall@10 / latency of the
 * cross-encoder against the RRF order, on the Vietnamese paraphrase fixture. Needs the cached models
 * (npm run kb:reranker:fetch). Writes documents/SA4E-469/evidence/rerank-eval.report.json.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
// Same cache dir as the embedding model (the workspace .code-intel/models-cache) unless overridden.
process.env.TRANSFORMERS_CACHE ??= resolve('../.code-intel/models-cache');
const { EmbeddingService } = await import('../../src/engine/parsers/embedding/EmbeddingService.js');
const { CrossEncoderScorer, isRerankerModelPresent } = await import('../../src/modules/memory/rerank/CrossEncoderScorer.js');
const { runRerankEval } = await import('../../src/modules/memory/rerank/eval/run-rerank-eval.js');

const modelId = process.env.KB_RERANKER_MODEL || 'onnx-community/bge-reranker-v2-m3-ONNX';
if (!isRerankerModelPresent(modelId)) {
  console.error(`[rerank-eval] model ${modelId} is not in the cache — run: npm run kb:reranker:fetch`);
  process.exit(2);
}
const report = await runRerankEval({ scorer: new CrossEncoderScorer(modelId), embedder: EmbeddingService.getInstance(), modelId });
const out = resolve('../documents/SA4E-469/evidence/rerank-eval.report.json');
mkdirSync(resolve(out, '..'), { recursive: true });
// Per-model copy keeps the comparison evidence; the plain name holds the last run.
writeFileSync(out, JSON.stringify(report, null, 2));
writeFileSync(out.replace('.report.json', `.${modelId.replaceAll('/', '__')}.report.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ndcg10: report.ndcg10, recall10: report.recall10, latency: report.rerankLatencyMs, met: report.met }, null, 2));
console.log(`[rerank-eval] report -> ${out}`);
