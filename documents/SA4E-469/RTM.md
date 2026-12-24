# Requirements Traceability Matrix (RTM)
## SDLC-Agents-4-Enterprise — SA4E-469: [P1] KB Reranker

---

## Document Information

| Field | Value |
|-------|-------|
| Jira Ticket | `SA4E-469` |
| Title | [P1] KB Reranker: Cross-Encoder MiniLM (RRF top-50 → top-10) + Offline Eval Harness |
| Author | QA Agent |
| Version | 1.0 |
| Date | 2026-12-22 |
| Status | Draft |
| Source BRD | BRD-v1.0-SA4E-469.md |
| Source FSD | FSD-v1.0-SA4E-469.md |
| Source TDD | TDD-v1.0-SA4E-469.md |
| Source STP | STP-v1.0-SA4E-469.md |
| Source STC | STC-v1.0-SA4E-469.md |

---

## 1. BRD Acceptance Criteria → Test Cases

| AC ID | Description | Source | Test Cases | Status |
|-------|-------------|--------|------------|--------|
| AC-C.1 | Benchmark harness runs automatically, ≥30 VI paraphrase questions with ground truth, fixture in repo | BRD §4.1, Jira verbatim | TC-015, TC-016, TC-017, TC-307, TC-515, TC-608, TC-609, TC-610 | ✅ Covered |
| AC-C.2 | NDCG@10 after rerank > before; target ≥ +10% relative; if not met: document reason + proposal, no assertion lowering | BRD §4.1, Jira verbatim | TC-015, TC-308, TC-500, TC-515 | ✅ Covered |
| AC-C.3 | recall@10 degradation ≤ 2% vs RRF baseline | BRD §4.1, Jira verbatim | TC-016, TC-500, TC-515 | ✅ Covered |
| AC-C.4 | p95 rerank latency ≤ SM+QA agreed threshold; threshold documented | BRD §4.1, Jira verbatim | TC-018, TC-313, TC-500, TC-501, TC-515 | ✅ Covered |
| AC-C.5 | Model error/missing → fallback RRF order + warn log; no 500, no lost results | BRD §4.1, Jira verbatim | TC-100, TC-101, TC-102, TC-103, TC-200, TC-201, TC-202, TC-302 | ✅ Covered |
| AC-C.6 | Regression: `search_symbols` / `get_curated_context` test suites green | BRD §4.1, Jira verbatim | TC-605, TC-606, TC-615, TC-700, TC-701, TC-702 | ✅ Covered |
| AC-C.7 | Rerank logs store scores and time; no sensitive content in logs | BRD §4.1, Jira verbatim | TC-010, TC-305, TC-306, TC-507, TC-508, TC-509, TC-510 | ✅ Covered |
| AC-C.8 | Unit + integration tests run offline, no network | BRD §4.1, Jira verbatim | TC-019, TC-306, TC-510 | ✅ Covered |

---

## 2. BRD Business Objectives → Test Cases

| Obj ID | Objective | Quantified Target | Test Cases | Status |
|--------|-----------|-------------------|------------|--------|
| O1 | Better top-10 ordering | NDCG@10 ≥ +10% relative | TC-015, TC-308, TC-500 | ✅ |
| O2 | Recall protection | recall@10 degradation ≤ 2% | TC-016, TC-500 | ✅ |
| O3 | Latency safety | p95 ≤ documented threshold (500ms) | TC-018, TC-313, TC-500, TC-501 | ✅ |
| O4 | Availability under model failure | Fallback to RRF + warn; 0 HTTP 500; 0 lost results | TC-100..TC-103, TC-200..TC-202, TC-302 | ✅ |
| O5 | Measurable ranking quality | Harness: ≥30 VI Qs, recall@10, NDCG@10, MRR auto | TC-015..TC-017, TC-307, TC-515, TC-608..TC-610 | ✅ |
| O6 | Zero code-path regression | `search_symbols` / `get_curated_context` suites green | TC-605, TC-606, TC-615, TC-700..TC-702 | ✅ |
| O7 | Auditable, privacy-safe | Logs: scores + time; no sensitive content | TC-010, TC-305, TC-507, TC-508 | ✅ |
| O8 | Offline operability | Tests run without network; model pre-cached | TC-019, TC-306, TC-510 | ✅ |
| O9 | No new infrastructure | Reuses ONNX loader pattern; no new DB/inference | TC-309, TC-004, TC-005, TC-607 | ✅ |

---

## 3. BRD Business Rules → Test Cases

| Rule ID | Rule | Test Cases | Status |
|---------|------|------------|--------|
| BR-W3-01 | Rerank after RRF, KB path only | TC-300, TC-314, TC-615 | ✅ |
| BR-W3-02 | Rerank never modifies scope/filters/isolation | TC-301, TC-315 | ✅ |
| BR-W3-03 | Model failure → RRF order + warn, no 500, no lost results | TC-302, TC-100..TC-103 | ✅ |
| BR-W3-04 | Window bounded: top-50 in → top-10 out | TC-303, TC-400..TC-406 | ✅ |
| BR-W3-05 | Cache by query hash (SHA-256), short TTL, no raw query/text in key | TC-304, TC-006..TC-009, TC-508 | ✅ |
| BR-W3-06 | Logs: query hash, latency, score delta, cache hit — NO PII | TC-305, TC-010, TC-507 | ✅ |
| BR-W3-07 | All tests offline; model pre-cached; network = test failure | TC-306, TC-019, TC-510 | ✅ |
| BR-W3-08 | Benchmark fixture ≥30 VI Qs + ground truth, versioned, reviewed | TC-307, TC-609 | ✅ |
| BR-W3-09 | NDCG target not met → reason + proposal; never lower assertion | TC-308 | ✅ |
| BR-W3-10 | Reuses ONNX loader pattern; no new infra, no persisted state | TC-309, TC-004, TC-005, TC-607 | ✅ |

---

## 4. FSD Functional Requirements → Test Cases

| FR ID | Description | Test Cases | Status |
|-------|-------------|------------|--------|
| FR-01 | Rerank stage after RRF in HybridSearchService, KB path only | TC-001, TC-002, TC-600, TC-612, TC-613, TC-614 | ✅ |
| FR-02 | ONNX cross-encoder MiniLM via OnnxEmbeddingBackend pattern | TC-004, TC-005, TC-309, TC-607 | ✅ |
| FR-03 | Window: top-50 in → top-10 out | TC-002, TC-003, TC-303, TC-400..TC-406 | ✅ |
| FR-04 | Degrade-with-warning fallback: model missing/load error/timeout → RRF order + warn | TC-100..TC-103, TC-200..TC-203, TC-302 | ✅ |
| FR-05 | Query-hash cache with short TTL (default 5 min) | TC-006..TC-009, TC-105..TC-109, TC-304, TC-409..TC-410 | ✅ |
| FR-06 | Audit logging: query hash, latency, score before/after, cache hit/miss — NO sensitive content | TC-010, TC-011, TC-012, TC-305, TC-507, TC-511, TC-611 | ✅ |
| FR-07 | Latency budget: p95 ≤ documented threshold (500ms) | TC-018, TC-313, TC-500..TC-506 | ✅ |
| FR-08 | Offline benchmark: ≥30 VI Qs, ground truth in repo, recall@10/NDCG@10/MRR + p95 | TC-015..TC-018, TC-307, TC-515, TC-608..TC-610 | ✅ |
| FR-09 | All unit/integration tests offline, model pre-cached | TC-019, TC-306, TC-510 | ✅ |
| FR-10 | Code path regression: `search_symbols` / `get_curated_context` suites green | TC-605, TC-606, TC-615, TC-700..TC-702 | ✅ |
| FR-11 | Rerank stage adds `rerankScore`, `rerankLatencyMs`, `degraded`, `degradeReason` to results | TC-011, TC-012, TC-305, TC-511, TC-614 | ✅ |
| FR-12 | Rerank stage disableable via config flag | TC-013, TC-110, TC-310 | ✅ |
| FR-13 | Cross-encoder scoring uses batch processing (configurable batch size) | TC-003, TC-311, TC-411, TC-412 | ✅ |
| FR-14 | Quantization (q8/fp32) configurable | TC-004, TC-005, TC-312 | ✅ |

---

## 5. FSD Business Rules → Test Cases

| Rule ID | Rule | Test Cases | Status |
|---------|------|------------|--------|
| FR-BR-01 | Rerank after RRF, KB path only | TC-300, TC-314, TC-615 | ✅ |
| FR-BR-02 | Rerank never modifies scope/filters/isolation | TC-301, TC-315 | ✅ |
| FR-BR-03 | Model failure → RRF order + warn, no 500, no lost results | TC-302, TC-100..TC-103 | ✅ |
| FR-BR-04 | Window bounded: top-50 in → top-10 out | TC-303, TC-400..TC-406 | ✅ |
| FR-BR-05 | Cache by query hash (SHA-256), short TTL, no raw query/text | TC-304, TC-006..TC-009, TC-508 | ✅ |
| FR-BR-06 | Logs: query hash, latency, scores, cache hit — NO PII | TC-305, TC-010, TC-507 | ✅ |
| FR-BR-07 | All tests offline; model pre-cached | TC-306, TC-019, TC-510 | ✅ |
| FR-BR-08 | Benchmark fixture ≥30 VI Qs + ground truth, versioned, reviewed | TC-307, TC-609 | ✅ |
| FR-BR-09 | NDCG target not met → reason + proposal; no assertion lowering | TC-308 | ✅ |
| FR-BR-10 | Reuses ONNX loader pattern; no new infra, no persisted state | TC-309, TC-004, TC-005, TC-607 | ✅ |
| FR-BR-11 | Rerank disableable via config flag | TC-310, TC-013, TC-110 | ✅ |
| FR-BR-12 | Batch processing configurable | TC-311, TC-003, TC-411, TC-412 | ✅ |
| FR-BR-13 | Quantization q8/fp32 configurable | TC-312, TC-004, TC-005 | ✅ |
| FR-BR-14 | p95 latency threshold documented, agreed by SM+QA | TC-313, TC-018, TC-500 | ✅ |

---

## 6. FSD Use Cases → Test Cases

| UC ID | Use Case | Test Cases | Status |
|-------|----------|------------|--------|
| UC-RERANK-001 Main | KB Document Reranking — Main Flow | TC-001..TC-020 | ✅ |
| UC-RERANK-001 ALT-01 | Model not in cache / load fails | TC-100, TC-101 | ✅ |
| UC-RERANK-001 ALT-02 | Rerank timeout | TC-102, TC-103, TC-020 | ✅ |
| UC-RERANK-001 ALT-03 | Candidate list < 2 | TC-104, TC-400, TC-401 | ✅ |
| UC-RERANK-001 ALT-04 | Cache hit | TC-105, TC-006, TC-007 | ✅ |
| UC-RERANK-002 Main | Offline Benchmark Harness Execution | TC-015..TC-018, TC-515, TC-608..TC-610 | ✅ |
| UC-RERANK-002 ALT-01 | Network access detected | TC-220, TC-510 | ✅ |
| UC-RERANK-002 ALT-02 | Fixture < 30 questions | TC-219, TC-307 | ✅ |
| UC-RERANK-002 ALT-03 | Model not available offline | TC-307, TC-510 | ✅ |

---

## 7. Error Codes → Test Cases

| Error Code | Description | Test Cases | Status |
|------------|-------------|------------|--------|
| RERANK_MODEL_UNAVAILABLE | Model missing / load failed | TC-100, TC-101, TC-200 | ✅ |
| RERANK_TIMEOUT | Rerank timeout (load or scoring) | TC-102, TC-103, TC-020, TC-407 | ✅ |
| RERANK_INFERENCE_ERROR | ONNX runtime error / inference failure | TC-101, TC-201, TC-202, TC-218 | ✅ |
| RERANK_DISABLED | Rerank disabled via config or no-op (<2 candidates) | TC-104, TC-110, TC-013, TC-216, TC-217 | ✅ |

---

## 8. TDD Components → Test Cases

| Component | Location | Test Cases | Status |
|-----------|----------|------------|--------|
| RerankerService | `backend/src/modules/memory/engine/hybrid/reranker/RerankerService.ts` | TC-001..TC-005, TC-014, TC-100..TC-103, TC-200..TC-203, TC-309, TC-400..TC-420, TC-511..TC-513, TC-601, TC-602, TC-607 | ✅ |
| RerankCacheService | `backend/src/modules/memory/engine/hybrid/reranker/RerankCacheService.ts` | TC-006..TC-009, TC-105..TC-109, TC-304, TC-409..TC-410, TC-417, TC-420, TC-504, TC-508, TC-602 | ✅ |
| RerankStage | `backend/src/modules/memory/engine/hybrid/reranker/RerankStage.ts` | TC-001, TC-002, TC-011, TC-012, TC-013, TC-100..TC-110, TC-212..TC-218, TC-300..TC-303, TC-600, TC-601, TC-603, TC-612..TC-614 | ✅ |
| HybridSearchService (modified) | `backend/src/modules/memory/engine/hybrid/HybridSearchService.ts` | TC-001, TC-002, TC-011, TC-012, TC-013, TC-600, TC-603, TC-604, TC-605, TC-606, TC-612..TC-615 | ✅ |
| RerankerConfig | `backend/src/config/schema.ts` (extension) | TC-004, TC-005, TC-013, TC-303, TC-310..TC-313, TC-407..TC-414, TC-514, TC-604 | ✅ |
| Benchmark Harness | `benchmark/reranker/` | TC-015..TC-019, TC-219, TC-220, TC-306..TC-308, TC-500, TC-506, TC-515, TC-608..TC-610 | ✅ |

---

## 9. Coverage Summary

| Category | Total Requirements | Covered by Test Cases | Coverage % |
|----------|-------------------|----------------------|------------|
| BRD Acceptance Criteria | 8 | 8 | 100% |
| BRD Business Objectives | 9 | 9 | 100% |
| BRD Business Rules | 10 | 10 | 100% |
| FSD Functional Requirements | 14 | 14 | 100% |
| FSD Business Rules | 14 | 14 | 100% |
| FSD Use Cases (Main + ALTs) | 8 | 8 | 100% |
| Error Codes | 4 | 4 | 100% |
| TDD Components | 6 | 6 | 100% |
| **Overall** | **73** | **73** | **100%** |

---

## 10. Test Case → Requirement Back-Traceability

| Test Case | Primary Requirement(s) |
|-----------|------------------------|
| TC-001 | FR-01, UC-RERANK-001 Main, AC-C.6 |
| TC-002 | FR-03, FR-BR-04, UC-RERANK-001 Main |
| TC-003 | FR-13, FR-BR-12 |
| TC-004 | FR-02, FR-14, FR-BR-10, FR-BR-13 |
| TC-005 | FR-02, FR-14, FR-BR-13 |
| TC-006 | FR-05, FR-BR-05, UC-RERANK-001 ALT-04 |
| TC-007 | FR-05, FR-BR-05 |
| TC-008 | FR-05, FR-BR-05 |
| TC-009 | FR-05, FR-BR-05 |
| TC-010 | FR-06, FR-BR-06, AC-C.7 |
| TC-011 | FR-11, FR-BR-06 |
| TC-012 | FR-11, FR-BR-06 |
| TC-013 | FR-12, FR-BR-11 |
| TC-014 | FR-BR-10 |
| TC-015 | FR-08, AC-C.1, AC-C.2, US-W3-01, US-W3-03 |
| TC-016 | FR-08, AC-C.3 |
| TC-017 | FR-08, BRD M3 |
| TC-018 | FR-07, FR-BR-14, AC-C.4 |
| TC-019 | FR-09, FR-BR-07, AC-C.8 |
| TC-020 | FR-04, FR-BR-03, UC-RERANK-001 ALT-02 |
| TC-100 | UC-RERANK-001 ALT-01, FR-04, FR-BR-03, AC-C.5 |
| TC-101 | UC-RERANK-001 ALT-01, FR-04, AC-C.5 |
| TC-102 | UC-RERANK-001 ALT-02, FR-04, FR-BR-03, AC-C.5 |
| TC-103 | UC-RERANK-001 ALT-02, FR-04 |
| TC-104 | UC-RERANK-001 ALT-03, FR-03, FR-BR-04 |
| TC-105 | UC-RERANK-001 ALT-04, FR-05, FR-BR-05 |
| TC-106 | FR-05, FR-BR-05 |
| TC-107 | FR-05, FR-BR-05 |
| TC-108 | FR-05 |
| TC-109 | FR-05, FR-BR-05 |
| TC-110 | FR-12, FR-BR-11, AC-C.6 |
| TC-200 | UC-RERANK-001 Error, FR-04, AC-C.5 |
| TC-201 | UC-RERANK-001 Error, FR-04 |
| TC-202 | UC-RERANK-001 Error, FR-04 |
| TC-203 | UC-RERANK-001 Error, FR-05 |
| TC-204 | FR-06, FR-BR-06 |
| TC-205 | FR-01, FR-03 |
| TC-206 | FR-02 |
| TC-207 | FR-02 |
| TC-208 | FR-06, FR-BR-06 |
| TC-209 | FR-01 |
| TC-210 | FR-05 |
| TC-211 | FR-05 |
| TC-212 | FR-01, FR-02 |
| TC-213 | FR-03, FR-BR-04 |
| TC-214 | FR-11 |
| TC-215 | FR-11, FR-BR-03 |
| TC-216 | FR-12, FR-BR-11 |
| TC-217 | UC-RERANK-001 ALT-03 |
| TC-218 | UC-RERANK-001 Error, FR-04 |
| TC-219 | UC-RERANK-002 ALT-02, AC-C.1 |
| TC-220 | UC-RERANK-002 ALT-01, AC-C.8 |
| TC-300 | FR-BR-01, BR-W3-01 |
| TC-301 | FR-BR-02, BR-W3-02, K7 |
| TC-302 | FR-BR-03, BR-W3-03, AC-C.5 |
| TC-303 | FR-BR-04, BR-W3-04 |
| TC-304 | FR-BR-05, BR-W3-05 |
| TC-305 | FR-BR-06, BR-W3-06, AC-C.7 |
| TC-306 | FR-BR-07, BR-W3-07, AC-C.8 |
| TC-307 | FR-BR-08, BR-W3-08 |
| TC-308 | FR-BR-09, BR-W3-09, AC-C.2 |
| TC-309 | FR-BR-10, BR-W3-10, X6 |
| TC-310 | FR-BR-11, FR-12, K8 |
| TC-311 | FR-BR-12, FR-13 |
| TC-312 | FR-BR-13, FR-14 |
| TC-313 | FR-BR-14, AC-C.4, Q1 |
| TC-314 | BR-W3-01, AC-C.6 |
| TC-315 | BR-W3-07, K7 |
| TC-400..TC-420 | FR-03, FR-BR-04, FR-05, FR-07, FR-13, FR-14, config validation |
| TC-500 | FR-07, FR-BR-14, AC-C.4, Q1 |
| TC-501 | FR-07 |
| TC-502 | CON-02 |
| TC-503 | FR-07 |
| TC-504 | FR-05, FR-BR-05 |
| TC-505 | FR-BR-10 |
| TC-506 | FR-08 |
| TC-507 | FR-06, FR-BR-06, AC-C.7 |
| TC-508 | FR-BR-05, FR-BR-06 |
| TC-509 | FR-BR-10, K3 |
| TC-510 | FR-09, FR-BR-07, AC-C.8, K3 |
| TC-511 | FR-11 |
| TC-512 | FR-08 |
| TC-513 | FR-08 |
| TC-514 | Config schema |
| TC-515 | FR-08, BRD §4.4 |
| TC-600..TC-615 | Integration points |
| TC-700..TC-710 | AC-C.6, FR-10, BR-W3-01 |

---

*End of RTM — SA4E-469 v1.0 (2026-12-22) — QA Agent.*

## Addendum 2026-12-24 — ma trận truy vết AC → test → kết quả (SA4E-459 Wave D, HEAD `d4ea1cef`)
| AC | Verdict | Code | Test | Ghi chú |
|---|---|---|---|---|
| C.1 Harness + ≥30 câu tiếng Việt | PASS | `M/rerank/eval/fixtures/vi-paraphrase-30.json` (32 câu) | `rerank-hybrid.it.test.ts` "C.1-C.4" | |
| C.2 NDCG@10 +≥10 % | PASS | `M/rerank/*`, `engine/hybrid/HybridPostStages.ts` | +14,7 % (`evidence/rerank-eval.md`) | Đổi mô hình sang `bge-reranker-v2-m3` (MiniLM tiếng Anh −3,2 %) |
| C.3 recall@10 giảm ≤2 % | PASS | | 0 % | |
| C.4 Ngưỡng p95 có tài liệu | PASS | `RERANK_P95_THRESHOLD_MS` 2500 | evidence | |
| C.5 Thiếu/lỗi mô hình ⇒ RRF + cảnh báo | PASS | rerank stage | `rerank-stage.test.ts` (MODEL_ABSENT/SCORER_ERROR/TIMEOUT/BAD_SCORES) | |
| C.6 Không hồi quy code path | PASS | | `engine/retrieval`, `engine/context` trong lần chạy 7.1 | |
| C.7 Cache theo hash, log không PII | PASS | | `rerank-stage.test.ts` "C.7" | |
| C.8 Offline | PASS | `allowRemoteModels=false`, mô hình trong `.code-intel/models-cache` | `rerank-hybrid.it.test.ts` "C.8" | Máy production cần tải mô hình một lần (`npm run kb:reranker:fetch`) |
| Parity / màn hình cấu hình | PASS | `kbRag.reranker*`, `kbRagStatus.rerankerModelPresent` | `rerank-pg.test.ts` (PG), `admin.config-kbrag-b1.test.ts` | |

