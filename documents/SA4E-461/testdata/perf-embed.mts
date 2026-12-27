// SA4E-461 perf probe: query-embed latency with the default (ONNX) backend. Read-only, no DB.
import { EmbeddingService } from '../../../backend/src/engine/parsers/embedding/EmbeddingService.js';
const svc = EmbeddingService.getInstance();
const t0 = performance.now();
const first = await svc.generateEmbeddingDetailed('hybrid retrieval pipeline segment');
const cold = performance.now() - t0;
const lat: number[] = [];
for (let i = 0; i < 40; i++) { const s = performance.now(); await svc.generateEmbedding(`query variant ${i} knowledge base search`); lat.push(performance.now() - s); }
lat.sort((a, b) => a - b);
const q = (p: number) => lat[Math.min(lat.length - 1, Math.floor(p * lat.length))];
console.log(JSON.stringify({ backend: svc.getBackendKind(), modelId: first.modelId, dim: first.vector.length, cold_ms: +cold.toFixed(0), warm_p50_ms: +q(0.5).toFixed(1), warm_p95_ms: +q(0.95).toFixed(1), warm_max_ms: +lat[lat.length - 1].toFixed(1) }));
