/**
 * run-eval.mjs — SA4E-470 `npm run kb:crag:eval`: offline CRAG measurements M-470.1..7 (before/after)
 * on the Vietnamese non-Pega fixture. Writes documents/SA4E-470/evidence/crag-eval.report.json.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
// Same models cache as the server (the workspace .code-intel/models-cache) unless overridden.
process.env.TRANSFORMERS_CACHE ??= resolve('../.code-intel/models-cache');
const { runCragEval } = await import('../../src/modules/memory/crag/eval/run-crag-eval.ts');
const { EmbeddingService } = await import('../../src/engine/parsers/embedding/EmbeddingService.ts');

const report = await runCragEval(EmbeddingService.getInstance());
const out = resolve('../documents/SA4E-470/evidence/crag-eval.report.json');
mkdirSync(resolve(out, '..'), { recursive: true });
writeFileSync(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.metrics, null, 2));
console.log(`[crag-eval] report -> ${out}`);
