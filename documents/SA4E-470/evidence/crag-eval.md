# SA4E-470 — CRAG measurements (Wave B1)

Harness: `npm run kb:crag:eval`, report `crag-eval.report.json`. Corpus: the 40-document Vietnamese KB of SA4E-469 (+1 document of another project); 32 non-Pega paraphrase questions + 4 out-of-scope questions. KB retrieval = hybrid search with the cached ONNX embedder. LLM = **fake** (returns the fixture rewrite); a real-LLM run is a user action.
Settings: threshold 0.35, max rounds 2, token budget 1200.

| Metric | Result |
|---|---|
| M-470.1 evaluation coverage | 100 % of runs log a score per step |
| M-470.2 correct rate before -> after | 88.9 % -> 94.4 % (in-scope 32/32 both; out-of-scope 0/4 -> 2/4 correctly labelled "không đủ dữ liệu") |
| M-470.3 silent empty | 0 |
| M-470.4 loop bound | max rewrites 1 (configured 2), 0 budget violations |
| M-470.5 added latency p95 | 12 ms (fake LLM; real LLM adds its call time, bounded by `LLM_BUDGETS.rewrite` 20 s) |
| M-470.6 fallback observability | 100 % of fallback steps carry the source |
| M-470.7 cross-project results | 0 |

Known limit: 2 of 4 out-of-scope questions ("phở bò", "giá vàng") are still accepted, because a single Vietnamese syllable ("giá", "công") of the question matches an unrelated KB word. The evaluator is lexical (SA4E-462 heuristic + content-word coverage >= 40 %). Proposal: an LLM relevance verdict or a cross-encoder score (SA4E-469) as evaluator input when available.
Legacy (non-hybrid) mem_search cannot match Vietnamese words with diacritics (FTS tokenizer); CRAG is effective with `kbRag.hybridSearchEnabled` on.