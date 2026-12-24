# SA4E-469 — Reranker evaluation evidence (Wave B1)

Harness: `npm run kb:reranker:eval` (backend). Fixture: `backend/src/modules/memory/rerank/eval/fixtures/vi-paraphrase-30.json` (32 Vietnamese paraphrase questions, 40-document corpus, one labelled relevant document each). Baseline = hybrid RRF order (reranker off); after = RRF top-50 -> cross-encoder -> top-10. Embeddings: cached `Xenova/paraphrase-multilingual-MiniLM-L12-v2`. CPU, q8, offline (models in `.code-intel/models-cache`, hashes in `model-manifest.json`).

| Model | NDCG@10 before -> after | Relative | recall@10 before -> after | p95 rerank | Targets |
|---|---|---|---|---|---|
| Xenova/ms-marco-MiniLM-L-6-v2 (English) | 0.8430 -> 0.8158 | -3.2 % | 1.000 -> 0.906 | 611 ms | NDCG fail, recall fail |
| Xenova/bge-reranker-base (en/zh) | 0.8430 -> 0.6542 | -22.4 % | 1.000 -> 0.875 | 1267 ms | NDCG fail, recall fail |
| onnx-community/bge-reranker-v2-m3-ONNX (multilingual) | 0.8430 -> 0.9671 | +14.7 % | 1.000 -> 1.000 | 1295-1861 ms (isolated runs) | all met |

Decision:
- Default model `kbRag.rerankerModelId = onnx-community/bge-reranker-v2-m3-ONNX` (the MiniLM named in the ticket is English-only and lowers NDCG on Vietnamese; AC-C.2 forbids lowering the assertion, so the model was changed instead). Size: 544 MB quantized weights.
- AC-C.4 latency threshold: **p95 <= 2500 ms per rerank of <= 50 candidates on CPU (q8)**, measured by the harness (`RERANK_P95_THRESHOLD_MS`). Under heavy parallel load a run reached 4145 ms; the deadline `kbRag.rerankerTimeoutMs` (default 3000 ms) then returns the plain RRF order with a warning (AC-C.5).
- Shipped default `kbRag.rerankerEnabled = false` (new retrieval behaviour is opt-in; turn it on in the admin config screen). The flag needs no restart; the model id does.

Reports: `rerank-eval.report.json` (last run), `rerank-eval.<model>.report.json` (per model).