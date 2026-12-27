# Implementation divergences vs Jira — SA4E-469 (DEV, SA4E-459 Wave B1)

Jira re-fetched 2026-12-24 through the code-intelligence MCP (`jira_get_issue`).

| # | Jira says | Implementation | Reason |
|---|---|---|---|
| 1 | Cross-encoder "MiniLM (multilingual if cached)" | Default `onnx-community/bge-reranker-v2-m3-ONNX`; MiniLM (`Xenova/ms-marco-MiniLM-L-6-v2`) still selectable in `kbRag.rerankerModelId` | MiniLM is English-only: NDCG@10 -3.2 % and recall -9.4 % on the Vietnamese fixture; bge-v2-m3: +14.7 %, recall unchanged (`evidence/rerank-eval.md`) |
| 2 | Model "cached in repo or CI artifact" | Cached in `.code-intel/models-cache` (not committed, 544 MB), fetched by `npm run kb:reranker:fetch`, hashes in `evidence/model-manifest.json` | User-approved download; repo size |
| 3 | Evidence in `documents/KB-RAG-PIPELINE/evidence/phase-1-reranker/` | Evidence in `documents/SA4E-469/evidence/`; the KB-RAG-PIPELINE folder holds a pointer | One evidence folder per story |
| 4 | Latency threshold agreed by SM + QA | Proposed threshold p95 <= 2500 ms (CPU, q8, <= 50 candidates), deadline 3000 ms -> RRF fallback | SM/QA agreement pending |
| 5 | Reranker on by default implied | Shipped default `rerankerEnabled = false` (admin screen toggle, no restart) | Plan: new retrieval behaviour is opt-in |