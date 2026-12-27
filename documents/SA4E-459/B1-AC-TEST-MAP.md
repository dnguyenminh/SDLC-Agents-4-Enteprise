# SA4E-459 Wave B1 — AC -> test map (SA4E-469 / 470 / 471)

Paths relative to `backend/src/`. PG = UAT database, isolated schema `sa4e_459_gate_<uuid>` per run.

## SA4E-469 reranker
| AC | Test / evidence |
|---|---|
| C.1 harness + >=30 vi fixture | `modules/memory/rerank/eval/fixtures/vi-paraphrase-30.json` (32 q); `rerank/__tests__/rerank-hybrid.it.test.ts` "C.1-C.4"; `npm run kb:reranker:eval` |
| C.2 NDCG@10 +>=10 % | same test asserts `met.ndcg`; `documents/SA4E-469/evidence/rerank-eval.md` (+14.7 %) |
| C.3 recall@10 drop <=2 % | same test asserts `met.recall` (0 % change) |
| C.4 p95 threshold documented | `RERANK_P95_THRESHOLD_MS` = 2500 ms; evidence md; latency measured in the test |
| C.5 model missing/error -> RRF + warning | `rerank/__tests__/rerank-stage.test.ts` (MODEL_ABSENT/SCORER_ERROR/TIMEOUT/BAD_SCORES); `rerank-hybrid.it.test.ts` "C.5 model absent" |
| C.6 code-path regression | `engine/agent-tools` (search_symbols), `engine/context`, `engine/retrieval` suites in the verify run |
| C.7 cache by query hash, no PII in logs | `rerank-stage.test.ts` "C.7" (TTL, hash key, log spy) |
| C.8 offline | `rerank-hybrid.it.test.ts` "C.8" + real cached model (allowRemoteModels=false) |
| SQLite/PG parity | `rerank/__tests__/rerank-pg.test.ts` (stage DB-free; same order on both engines) |
| Config screen | `server/routes/__tests__/admin.config-kbrag-b1.test.ts` |

## SA4E-470 CRAG
| AC | Test / evidence |
|---|---|
| D.1 threshold + score log | `crag/__tests__/crag-branches.test.ts` "D.1"; threshold = `kbRag.cragThreshold` |
| D.2 non-Pega paraphrase before/after | `crag-search.it.test.ts` "rewrite"; `crag-eval.test.ts`; `documents/SA4E-470/evidence/crag-eval.md` |
| D.3 out-of-scope reason + sources | `crag-branches.test.ts` "D.3/D.6"; `crag-search.it.test.ts` "D.3/D.6" |
| D.4 fallback order + source log | `crag-branches.test.ts` "D.4", "failing link"; `crag-search.it.test.ts` "D.4 code fallback" |
| D.5 rounds + budget, logged | `crag-branches.test.ts` "D.5" x2 (warn on stop) |
| D.6 "không đủ dữ liệu", no guessing | `crag-branches.test.ts` "D.3/D.6" (items empty) |
| D.7 composite tie-breaker | `crag-branches.test.ts` "D.7" |
| D.8 unit + integration per branch | the two files above + `crag-pg.test.ts` (PG parity) |
| D.9 measurements by harness | `crag-eval.test.ts`; `npm run kb:crag:eval` -> `crag-eval.report.json` |

## SA4E-471 doc-graph
| AC | Test / evidence |
|---|---|
| E.1 backfill non-empty + per-strategy log | `doc-graph/__tests__/doc-graph-backfill.test.ts` "E.1" x2; UAT `backfill-apply-1.report.json` |
| E.2 idempotent | `doc-graph-backfill.test.ts` "E.2"; `011-kb-graph-unique-index.test.ts`; UAT `backfill-apply-2.report.json` |
| E.3 ingest / update / delete, 0 orphans | `doc-graph-lifecycle.test.ts` "E.3" x4 |
| E.4 depth default 2, ceiling 3, tests depth 1/2 | `doc-graph-multi-hop.test.ts` "E.4" x3 |
| E.5 ground truth "related to decision Y" | `doc-graph-multi-hop.test.ts` "E.4/E.5" + `fixtures/doc-graph-ground-truth.json` |
| E.6 entry_id + chunk_id | `doc-graph-lifecycle.test.ts` "E.6" |
| E.7 node cap + warning | `doc-graph-multi-hop.test.ts` "E.7" |
| E.8 SQLite/PG parity | `doc-graph-pg.test.ts` (migration 011 twice, backfill, update, delete, multi-hop) |
| E.9 unit + integration + real evidence | all above + `documents/SA4E-471/evidence/doc-graph-evidence.md` || D.6 error path (B1-1): hybrid failure surfaces its code, never 'không đủ dữ liệu' | `crag-branches.test.ts` 'B1-1' (propagation); `crag-search.it.test.ts` 'B1-1' (HYBRID_ALL_LEGS_FAILED, INVALID_FILTER envelopes) |
